-- After 20261219020000_arena_reference_validation.sql.
-- The public Arena API delegates settings to this private function.
-- CREATE OR REPLACE preserves its ownership and grants.
-- Scope the settings update to the boolean primary key required by the table's check constraint.
create or replace function arena.arena_api(action text, data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); admin boolean:=public.has_content_role('admin');
 s arena.settings; p arena.problems; d jsonb; t jsonb; n int:=0;
 pid uuid:=(data->>'id')::uuid; lang text:=data->>'lang'; src text:=data->>'source';
 req uuid:=(data->>'request')::uuid; jid uuid; online boolean; tests jsonb; visible int;
begin
 if not public.active_student() then raise exception 'Active account required'; end if;
 if action not in ('library','history','run','custom','submit') and not coalesce(admin,false) then raise exception 'Administrator required'; end if;
 if action in ('library','history','manage') then select * into s from arena.settings;
 else select * into s from arena.settings for update; end if;
 online:=coalesce(s.enabled and s.seen>now()-interval '40 seconds',false);
 if action='history' then
  return (select coalesce(jsonb_agg(h),'[]') from (select id,problem,created,mode,jobs.lang,case when status in ('queued','running','compiling') and created<now()-interval '20 minutes' then 'judge_unavailable' else status end status,result,
   case when status='accepted' then payload->'marks' end marks from arena.jobs
   where owner_id=uid and (mode<>'validate' or admin) and (pid is null or problem=pid)
   order by created desc limit 50) h);
 end if;
 if action in ('library','manage') then
  return jsonb_build_object('online',online,'languages',(select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(s.registry) where key=any(s.languages)),
   'settings',case when action='manage' then to_jsonb(s)||jsonb_build_object('pending',(select count(*) from arena.jobs where status in ('queued','compiling','running'))) end,
   'problems',(select coalesce(jsonb_agg(x),'[]') from (
    select a.id,a.revision,a.state,case when action='manage' then a.doc else (select jsonb_object_agg(key,value) from jsonb_each(a.doc)
      where key in ('title','topic','tags','statement','difficulty','input','output','constraints','samples','links','marks','seconds','memory','starters','verified')) end doc,
     (select count(*) from arena.jobs where problem=a.id and mode='submit' and (owner_id=uid or action='manage') and status not in ('system_error','judge_unavailable')) attempts,
     (select count(*) from public.coding_submissions where arena_id=a.id and (student_id=uid or action='manage')) solved
    from arena.problems a where action='manage' or a.state='published' order by a.doc->>'title') x));
 end if;
 if action in ('run','custom','submit','validate') then
  select id into jid from arena.jobs where owner_id=uid and request=req;
  if found then return to_jsonb(jid); end if;
  if jsonb_typeof(data->'input') not in ('string','null') then raise exception 'Invalid input'; end if;
  if not online or not (s.registry ? lang and lang=any(s.languages)) then raise exception 'Judge offline or language unavailable'; end if;
  select * into p from arena.problems where id=pid and revision=(data->>'revision')::uuid and (state='published' or action='validate');
  if not found then raise exception 'Reload the current problem'; end if;
  if action='validate' then src:=p.doc->'references'->>lang; end if;
  if coalesce(length(trim(src)),0)=0 or octet_length(src)>32768 or octet_length(data->>'input')>65536 then raise exception 'Check source or input size'; end if;
  if (select count(*) from arena.jobs where owner_id=uid and created>now()-interval '1 hour')>=s.hourly or
   (select count(*) from arena.jobs where status in ('queued','compiling','running'))>=s.capacity or
   exists(select from arena.jobs where owner_id=uid and status in ('queued','compiling','running')) then raise exception 'Queue busy or hourly quota reached'; end if;
  tests:=p.doc->'samples';
  if action='custom' then tests:=jsonb_build_array(jsonb_build_object('input',coalesce(data->>'input',''))); end if;
  visible:=jsonb_array_length(tests);
  if action in ('submit','validate') then tests:=tests||(p.doc->'hidden'); end if;
  insert into arena.jobs(owner_id,problem,revision,request,mode,lang,image,payload)
   values(uid,pid,p.revision,req,action,lang,s.image,jsonb_build_object('source',src,'tests',tests,'visible',visible,
    'title',p.doc->>'title','marks',p.doc->'marks','seconds',p.doc->'seconds','memory',p.doc->'memory')) returning id into jid;
  return to_jsonb(jid);
 end if;
 insert into public.admin_audit_log(actor_id,operation,resource,record_key) values(uid,action,'arena',jsonb_build_object('id',pid));
 if action='settings' then
  update arena.settings set enabled=(data->>'enabled')::boolean,languages=array(select jsonb_array_elements_text(data->'languages')),
   capacity=(data->>'capacity')::int,hourly=(data->>'hourly')::int,concurrency=(data->>'concurrency')::int
   where singleton = true;
 elsif action='save' then
  if jsonb_array_length(data->'docs') not between 1 and 100 or (pid is not null and jsonb_array_length(data->'docs')<>1) then raise exception 'Invalid batch size'; end if;
  for d in select jsonb_array_elements(data->'docs') loop
   n:=n+1;
   begin
    if octet_length(d::text)>1200000 or jsonb_typeof(d->'seconds') is distinct from 'number'
     or jsonb_typeof(d->'memory') is distinct from 'number' or jsonb_typeof(d->'marks') is distinct from 'number'
     or exists(select from jsonb_each(d->'starters') where jsonb_typeof(value)<>'string' or key not in ('c','cpp','java','python','javascript'))
     or exists(select from jsonb_each(d->'references') where jsonb_typeof(value)<>'string' or key not in ('c','cpp','java','python','javascript'))
     or exists(select from jsonb_array_elements(d->'tags') where jsonb_typeof(value)<>'string')
     or not coalesce(d->>'difficulty' in ('Easy','Medium','Hard') and d->>'seconds' in ('1','2','3','4') and d->>'memory' in ('256','384','512')
     and (d->>'marks')::int between 1 and 1000 and jsonb_typeof(d->'references')='object'
     and jsonb_typeof(d->'starters')='object' and jsonb_typeof(d->'tags')='array'
     and jsonb_typeof(d->'links')='array' and jsonb_array_length(d->'samples')>0 and jsonb_array_length(d->'hidden')>0
     and jsonb_array_length(d->'samples')+jsonb_array_length(d->'hidden')<=10,false)
     or exists(select from unnest(array['title','statement','topic','input','output','constraints']) k where jsonb_typeof(d->k) is distinct from 'string' or coalesce(length(trim(d->>k)),0)=0)
     then raise exception 'Invalid fields, limits or case count'; end if;
    for t in select jsonb_array_elements((d->'samples')||(d->'hidden')) loop
     if (t ? 'explanation' and jsonb_typeof(t->'explanation')<>'string') or jsonb_typeof(t->'input') is distinct from 'string' or jsonb_typeof(t->'expected') is distinct from 'string'
      or octet_length(t->>'input')>65536 or octet_length(t->>'expected')>16384 then raise exception 'Invalid test'; end if;
    end loop;
    for t in select jsonb_array_elements(d->'links') loop
     if not exists(select from public.companies c left join public.company_roles r on r.company_id=c.id
      left join public.recruitment_stages g on g.company_role_id=r.id where c.id=(t->>'company')::uuid
      and (nullif(t->>'role','') is null or r.id=(t->>'role')::uuid)
      and (nullif(t->>'round','') is null or g.id=(t->>'round')::uuid)) then raise exception 'Invalid company path'; end if;
    end loop;
    if pid is null then insert into arena.problems(doc) values(d);
    else update arena.problems set doc=d,state='draft',revision=gen_random_uuid() where id=pid and revision=(data->>'revision')::uuid;
     if not found then raise exception 'Stale revision'; end if;
    end if;
   exception when others then raise exception 'Row % - %',n,sqlerrm; end;
  end loop;
 elsif action in ('published','archived','draft','delete') then
  if action='published' and not exists(select from arena.jobs j join arena.problems a on a.id=j.problem and a.revision=j.revision
    where a.id=pid and j.mode='validate' and j.status='accepted' and j.image=s.image and j.lang=any(s.languages)) then raise exception 'Validate a reference for this revision first'; end if;
  if action='delete' then delete from arena.problems where id=pid and revision=(data->>'revision')::uuid;
  else update arena.problems set state=action where id=pid and revision=(data->>'revision')::uuid; end if;
  if not found then raise exception 'Stale revision'; end if;
 else raise exception 'Unknown action'; end if;
 return to_jsonb(n);
end $$;
