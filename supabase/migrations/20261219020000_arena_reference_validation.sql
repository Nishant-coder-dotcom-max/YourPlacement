-- Run as one transaction after 20261219010000_arena.sql.
-- Keep the installed RPC implementations private for unchanged operations.
alter function public.arena_api(text,jsonb) set schema arena;
alter function public.arena_worker(text,jsonb) set schema arena;
revoke all on function arena.arena_api(text,jsonb), arena.arena_worker(text,jsonb)
 from public, anon, authenticated, service_role, placement_judge;

-- Only store IDs until there is a free execution slot. No source/test copies in this list.
create table arena.validation_requests(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 problem uuid not null references arena.problems on delete cascade,
 revision uuid not null, image text not null, lang text not null,
 requested timestamptz not null default clock_timestamp(),
 unique(problem,revision,image,lang)
);
revoke all on arena.validation_requests from public,anon,authenticated,service_role,placement_judge;
create index arena_validation_history on arena.jobs(problem,revision,image,lang,created desc)
 where mode='validate';

-- The latest result for each saved reference is shared across authorized admins.
create view arena.reference_status as
select p.id problem,p.revision,r.key lang,
 case when not (s.registry ? r.key) then 'unavailable'
      when octet_length(r.value)>32768 then 'source_too_large'
      when q.id is not null then 'waiting'
      else coalesce(j.status,'unvalidated') end status,
 case when q.id is null and j.status='compilation_error'
      then left(j.result->'rows'->0->>'stderr',1200) end compiler,
 case when q.id is null then j.result->'passed' end hidden_passed,
 case when q.id is null then j.result->'total' end hidden_total
from arena.problems p cross join arena.settings s
cross join lateral jsonb_each_text(p.doc->'references') r
left join arena.validation_requests q on q.problem=p.id and q.revision=p.revision
 and q.lang=r.key and q.image=s.image
left join lateral (
 select a.status,a.result from arena.jobs a where a.mode='validate' and a.problem=p.id
  and a.revision=p.revision and a.image=s.image and a.lang=r.key
 order by a.created desc,a.id desc limit 1
) j on true
where length(trim(r.value))>0;
revoke all on arena.reference_status from public,anon,authenticated,service_role,placement_judge;

create function public.arena_api(action text, data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s arena.settings; p arena.problems; item jsonb; targets jsonb; base jsonb;
 n int:=0; added int; req uuid; single_id uuid; online boolean;
begin
 if action not in ('manage','validate','validate_many','published','publish_many') then
   return arena.arena_api(action,data);
 end if;
 if action is null or not coalesce(public.active_student() and public.has_content_role('admin'),false)
 then raise exception 'Administrator required'; end if;
 if action='manage' then
   select * into s from arena.settings;
   base:=arena.arena_api('manage',data);
   return base || jsonb_build_object(
     'workerOnline',coalesce(s.seen>clock_timestamp()-interval '40 seconds',false),
     'waiting',(select count(*) from arena.validation_requests),
     'validations',(select coalesce(jsonb_agg(to_jsonb(v)),'[]') from arena.reference_status v));
 end if;
 select * into s from arena.settings for update;
 online:=coalesce(s.seen>clock_timestamp()-interval '40 seconds',false);
 if action in ('validate','validate_many') and not online then raise exception 'Worker offline. Check the heartbeat.'; end if;
 targets:=case when action in ('published','validate') then jsonb_build_array(data) else data->'targets' end;
 if jsonb_typeof(targets) is distinct from 'array' or jsonb_array_length(targets) not between 1 and 100
 then raise exception 'Choose between 1 and 100 saved revisions'; end if;
 for item in select jsonb_array_elements(targets) loop
   select * into p from arena.problems where id=(item->>'id')::uuid and revision=(item->>'revision')::uuid;
   if not found then raise exception 'Stale revision. Validate the current revision after refreshing.'; end if;
   if p.state='archived' then raise exception 'Restore archived problems first'; end if;
   if action in ('published','publish_many') then
     if p.state<>'draft' then raise exception 'Refresh the draft list'; end if;
     if not exists(select from arena.reference_status v where v.problem=p.id and v.status='accepted')
        or exists(select from arena.reference_status v where v.problem=p.id and v.status in
          ('waiting','queued','compiling','running'))
     then raise exception 'Validate a reference for this revision first and wait for pending checks'; end if;
     update arena.problems set state='published' where id=p.id;
     added:=1;
   else
     req:=case when action='validate' then (data->>'request')::uuid end;
     if req is not null then
       select id into single_id from arena.jobs where owner_id=auth.uid() and (request=req or id=req)
         and mode='validate' and problem=p.id and revision=p.revision and lang=item->>'lang';
       if found then return to_jsonb(single_id); end if;
     end if;
     if req is not null and (exists(select from arena.jobs where id=req or (owner_id=auth.uid() and request=req))
       or exists(select from arena.validation_requests where id=req and (owner_id<>auth.uid() or problem<>p.id or revision<>p.revision or lang<>item->>'lang')))
     then raise exception 'Use a new validation request ID'; end if;
     insert into arena.validation_requests(id,owner_id,problem,revision,image,lang)
     select coalesce(req,gen_random_uuid()),auth.uid(),p.id,p.revision,s.image,v.lang
     from arena.reference_status v where v.problem=p.id
       and (action='validate_many' or v.lang=item->>'lang')
       and v.status not in ('accepted','waiting','queued','running','compiling','unavailable','source_too_large')
     on conflict (problem,revision,image,lang) do nothing;
     get diagnostics added = row_count;
     if action='validate' then
       select id into single_id from arena.validation_requests where problem=p.id and revision=p.revision
         and image=s.image and lang=item->>'lang';
       if single_id is null then
         select id into single_id from arena.jobs where problem=p.id and revision=p.revision
           and image=s.image and lang=item->>'lang' and mode='validate'
           and status in ('queued','running','compiling','accepted') order by created desc limit 1;
       end if;
       if single_id is null then raise exception 'No usable reference for this worker language'; end if;
     end if;
   end if;
   if added>0 then
     insert into public.admin_audit_log(actor_id,operation,resource,record_key)
       values(auth.uid(),action,'arena',jsonb_build_object('id',p.id,'revision',p.revision,'count',added));
   end if;
   n:=n+added;
 end loop;
 if action in ('validate','validate_many') and (
    (select count(*) from arena.validation_requests)>500 or
    (select count(*) from arena.validation_requests where owner_id=auth.uid())+
    (select count(*) from arena.jobs where mode='validate' and owner_id=auth.uid() and created>now()-interval '1 hour')>500)
 then raise exception 'Reference batch limit reached. Retry later.'; end if;
 if action='validate' then return to_jsonb(single_id); end if;
 return to_jsonb(n);
end $$;

create function public.arena_worker(action text, data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j arena.jobs; s arena.settings; target arena.validation_requests; d jsonb;
begin
 if action is distinct from 'claim' then return arena.arena_worker(action,data); end if;
 select * into s from arena.settings for update;
 if s.image is null or data->>'image' is distinct from s.image then raise exception 'Image mismatch'; end if;
 update arena.jobs set status='judge_unavailable',lease=null where status in ('queued','running','compiling')
   and (created<now()-interval '20 minutes' or (expires<now() and attempts>=2) or image<>s.image);
 delete from arena.validation_requests q where q.image<>s.image or not (s.registry ? q.lang)
   or not exists(select from arena.problems p where p.id=q.problem and p.revision=q.revision and p.state<>'archived')
   or not exists(select from auth.users u join public.user_roles ur on ur.user_id=u.id
      where u.id=q.owner_id and ur.role='admin' and coalesce(u.banned_until,now())<=now());
 if (select count(*) from arena.jobs where expires>now() and lease is not null)>=s.concurrency then return null; end if;
 -- Honor old queued work and expired leases, including pre-migration validations.
 select a.id into j.id from arena.jobs a join auth.users u on u.id=a.owner_id
 where (a.status='queued' or (a.lease is not null and a.expires<now()))
   and coalesce(u.banned_until,now())<=now() and s.registry ? a.lang
   and ((a.mode in ('submit','run','custom') and s.enabled and a.lang=any(s.languages))
     or (a.mode='validate' and exists(select from public.user_roles where user_id=u.id and role='admin')
        and exists(select from arena.problems p where p.id=a.problem and p.revision=a.revision and p.state<>'archived')))
 order by a.created,a.id limit 1 for update of a skip locked;
 if not found then
   if (select count(*) from arena.jobs where status in ('queued','running','compiling'))>=s.capacity then return null; end if;
   delete from arena.validation_requests where id=(select id from arena.validation_requests order by requested,id limit 1)
     returning * into target;
   if not found then return null; end if;
   select doc into strict d from arena.problems where id=target.problem and revision=target.revision;
   insert into arena.jobs(id,owner_id,problem,revision,request,mode,lang,image,payload)
     values(target.id,target.owner_id,target.problem,target.revision,gen_random_uuid(),'validate',target.lang,target.image,
      jsonb_build_object('source',d->'references'->>target.lang,'tests',(d->'samples')||(d->'hidden'),
       'visible',jsonb_array_length(d->'samples'),'title',d->>'title','marks',d->'marks',
       'seconds',d->'seconds','memory',d->'memory')) returning id into j.id;
 end if;
 update arena.jobs a set status='compiling',lease=gen_random_uuid(),
   expires=clock_timestamp()+interval '6 minutes',attempts=a.attempts+1
   where a.id=j.id returning * into j;
 return j.payload || jsonb_build_object('id',j.id,'lease',j.lease,'mode',j.mode,'lang',j.lang);
end $$;
revoke all on function public.arena_api(text,jsonb),public.arena_worker(text,jsonb)
 from public,anon,authenticated,service_role,placement_judge;
grant execute on function public.arena_api(text,jsonb) to authenticated;
grant execute on function public.arena_worker(text,jsonb) to placement_judge;
