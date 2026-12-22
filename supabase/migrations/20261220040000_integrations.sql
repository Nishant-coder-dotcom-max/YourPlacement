create function pilot.arena_api(action text, data jsonb default '{}')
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
revoke all on function pilot.arena_api(text,jsonb) from public,anon,authenticated;
create or replace function public.arena_api(action text,data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if action in ('run','custom','submit') and not public.has_access('arena',(data->>'id')::uuid) then raise exception 'Coding Pro required or Arena paused'; end if;
 if action='library' and not public.has_access('arena') then
  return (select jsonb_set(doc,'{problems}',coalesce((select jsonb_agg(x) from jsonb_array_elements(doc->'problems') x where public.has_access('arena',(x->>'id')::uuid)),'[]'))||'{"limited":true}'::jsonb from (select pilot.arena_api(action,data) doc) a);
 end if;
 return pilot.arena_api(action,data);
end $$;
revoke all on function public.arena_api(text,jsonb) from public,anon;
grant execute on function public.arena_api(text,jsonb) to authenticated;
alter function public.queue_coding_submission(uuid,uuid,uuid,uuid,text) set schema pilot;
revoke all on function pilot.queue_coding_submission(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
create function public.queue_coding_submission(batch uuid,topic uuid,question uuid,request uuid,program text) returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not public.has_access('arena') or pilot.track(batch)='programming' then raise exception 'Use Coding Arena for execution. Check Plans.'; end if;
 return pilot.queue_coding_submission($1,$2,$3,$4,$5);
end $$;
revoke all on function public.queue_coding_submission(uuid,uuid,uuid,uuid,text) from public,anon;
grant execute on function public.queue_coding_submission(uuid,uuid,uuid,uuid,text) to authenticated;
create function pilot.admit_interview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pilot.consume(new.student_id,'interview');
 return new;
end $$;
revoke all on function pilot.admit_interview from public,anon,authenticated;
create trigger interview_access before insert on public.interview_sessions for each row execute function pilot.admit_interview();
notify pgrst,'reload schema';
