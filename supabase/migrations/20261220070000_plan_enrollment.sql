-- Extend the pilot in place. Existing passes continue to reference their original terms.
begin;
alter table public.packages
 drop constraint packages_paise_check, drop constraint packages_features_check,
 add column description text default '',
 add column display_order int not null default 50,
 add column recommended boolean not null default false,
 add column enrollment_open boolean not null default true,
 add column upgrades boolean not null default true,
 add column renewable boolean not null default true,
 add column launch_days int not null default 30 check(launch_days between 1 and 3650),
 add column launch_paise int not null default 0 check(launch_paise between 0 and 100000000),
 add column limited jsonb not null default '[]' check(jsonb_typeof(limited)='array'),
 add column quotas jsonb not null default '{}' check(jsonb_typeof(quotas)='object'),
 alter column features set default '[]',
 add constraint valid_features check(jsonb_typeof(features)='array'),
 add constraint valid_price check(case when code='starter' then paise=0 and launch_paise=0 and is_published and enrollment_open and renewable else paise between 1 and 100000000 end);
revoke delete on public.packages from authenticated;
alter table public.memberships drop constraint memberships_source_check,
 add constraint memberships_source_check check(source in ('test','promotion','complimentary','launch','starter')),
 add column is_upgrade boolean not null default false;
grant update(expires) on public.memberships to authenticated;
alter table public.access_samples drop constraint access_samples_feature_check,
 add constraint sample_type check(feature in ('aptitude','programming','technical','communication','arena','company','mock'));
update public.feature_limits set free_limit=case feature when 'interview' then 1 when 'communication' then 2
 when 'company' then 1 when 'mock' then 1 else 5 end
 where (feature='technical' and free_limit=3) or (feature='communication' and free_limit=3)
 or (feature in ('interview','arena','company','mock') and free_limit=0);

-- The existing audit trigger records every write. Link price edits to both immutable revisions.
create function pilot.audit_prices() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null and (old.paise,old.launch_paise) is distinct from (new.paise,new.launch_paise) then
   insert into public.admin_audit_log(actor_id,operation,resource,record_key)
    values(auth.uid(),'price_change','packages',jsonb_build_object('id',new.id,'before',old.revision,'after',new.revision,
     'previous_regular',old.paise,'regular',new.paise,'previous_launch',old.launch_paise,'launch',new.launch_paise));
 end if;
 return null;
end $$;
create trigger price_audit after update on public.packages for each row execute function pilot.audit_prices();

create function pilot.validate_plan() returns trigger language plpgsql set search_path='' as $$
declare rule record; entry record;
begin
 if tg_op='UPDATE' and new.code<>old.code then raise exception 'Plan codes are permanent'; end if;
 if exists(select from jsonb_array_elements_text(new.limited) f where new.features ? f or not exists(select from public.feature_limits where feature=f)) then
   raise exception 'Select one level per feature'; end if;
 for rule in select * from jsonb_each(new.quotas) loop
   if not exists(select from public.feature_limits where feature=rule.key) then raise exception 'Unknown quota feature'; end if;
   for entry in select * from jsonb_each_text(rule.value) loop
     if entry.key not in ('hour','day','week','month','attempts','minutes') or entry.value is null or entry.value !~ '^[0-9]{1,6}$'
       or (entry.key='minutes' and (rule.key<>'interview' or entry.value::int not in (5,10,15,20,30,45,60)))
     then raise exception 'Invalid quota for %', rule.key; end if;
   end loop;
 end loop;
 return new;
end $$;
create trigger check_plan before insert or update on public.packages for each row execute function pilot.validate_plan();
update public.packages p set
 limited=(select coalesce(jsonb_agg(feature order by feature),'[]') from public.feature_limits where not p.features ? feature),
 display_order=case code when 'essentials' then 10 when 'pro' then 20 else 30 end,
 recommended=code='elite',launch_days=days,
 description=case code when 'essentials' then 'Build your foundations and communication skills.'
 when 'pro' then 'Solve coding challenges in all verified languages.'
 else 'Prepare across every module with premium interview practice.' end
where code in ('essentials','pro','elite');
insert into public.packages(code,title,paise,features,days,is_published,description,display_order,limited)
values('starter','Free Starter',0,'[]',30,true,'Try each module at your own pace.',0,
 '["aptitude","programming","technical","communication","arena","interview","company","mock","analytics"]');

-- One lock per student also serializes coupons and test settlement with self enrollment.
create function pilot.current_terms(u uuid) returns table(plan_id uuid,terms jsonb)
language sql stable set search_path='' as $$
 select m.package_id,v.terms from public.memberships m join pilot.package_versions v on v.id=m.version
 where m.student_id=u and m.revoked is null and m.created_at<=now() and m.expires>now()
$$;
create function pilot.eligibility(u uuid,p public.packages) returns text language sql stable set search_path='' as $$
 select case
 when exists(select from pilot.current_terms(u) where plan_id=p.id) then 'already_enrolled'
 when not p.is_published or not p.enrollment_open then 'enrollment_closed'
 when not p.renewable and exists(select from public.memberships where student_id=u and package_id=p.id) then 'renewal_disabled'
 when p.code<>'starter' and not p.upgrades and exists(select from pilot.current_terms(u)) then 'upgrade_disabled'
 when p.code<>'starter' and jsonb_array_length(p.features)>0 and p.limited <@
 coalesce((select jsonb_agg(f) from pilot.current_terms(u) cross join lateral jsonb_array_elements_text((terms->'features')||coalesce(terms->'limited','[]')) f),'[]')
 and p.features <@
 coalesce((select jsonb_agg(f) from pilot.current_terms(u) cross join lateral jsonb_array_elements_text(terms->'features') f),'[]')
 then 'already_covered' end
$$;
create or replace function pilot.grant_terms() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.packages; reason text;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.student_id::text,31));
 if new.source='test' then
  select * into strict p from jsonb_populate_record(null::public.packages,(select terms from pilot.package_versions where id=new.version and package_id=new.package_id));
 else
  select * into strict p from public.packages where id=new.package_id and is_published for share;
 end if;
 if p.id is null then raise exception 'Unknown plan'; end if;
 if new.source in ('launch','starter') and (new.paid<>0 or (new.source='starter')<>(p.code='starter')
   or (new.source='launch' and (p.launch_paise<>0 or not exists(select from public.platform_config where mode='free_launch'))))
 then raise exception 'payment_required'; end if;
 reason:=pilot.eligibility(new.student_id,p);
 if reason is not null and (reason in ('already_enrolled','already_covered') or new.source not in ('complimentary','test')) then
   raise exception 'Already covered or ineligible: %',reason; end if;
 new.is_upgrade:=p.code<>'starter' and exists(select from pilot.current_terms(new.student_id));
 new.version:=p.revision; new.created_at:=now();
 new.expires:=case when p.code='starter' then 'infinity'::timestamptz
 else now()+make_interval(days=>case when new.source='launch' then p.launch_days else p.days end) end;
 return new;
end $$;
-- Block direct student-style grants via the admin table endpoint.
revoke insert(student_id,package_id,source) on public.memberships from authenticated;
create function public.grant_membership(student uuid,plan uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.has_content_role('admin') and public.active_student(),false) then raise exception 'Administrator required'; end if;
 insert into public.memberships(student_id,package_id,source) values(student,plan,'complimentary');
end $$;
create function public.enroll_plan(plan uuid,expected_revision uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); p public.packages; m text; mid uuid;
begin
 if not public.active_student() or not exists(select from auth.users where id=u and is_anonymous is false) then raise exception 'account_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,31));
 select mode into strict m from public.platform_config where id=1 for share;
 if m='maintenance' then raise exception 'service_unavailable'; end if;
 select * into p from public.packages where id=plan and revision=expected_revision and is_published for share;
 if not found then raise exception 'plan_changed'; end if;
 if (case when m='free_launch' then p.launch_paise else p.paise end)<>0 then raise exception 'payment_required'; end if;
 insert into public.memberships(student_id,package_id,source) values(u,p.id,case when p.code='starter' then 'starter' else 'launch' end) returning id into mid;
 return mid;
end $$;

alter table public.feature_limits add column trial_minutes int not null default 5 check(trial_minutes in (5,10,15,20,30,45,60));
grant update(trial_minutes) on public.feature_limits to authenticated;
create table pilot.activity(
 student uuid references auth.users on delete cascade, feature text references public.feature_limits(feature),
 occurred timestamptz not null default now()
);
alter table pilot.activity enable row level security;
create index activity_usage on pilot.activity(student,feature,occurred);
revoke all on pilot.activity from public,anon,authenticated;

create function pilot.level_for(u uuid,f text) returns text language sql stable set search_path='' as $$
 select case when bool_or(terms->'features' ? f) then 'full'
 when bool_or(terms->'limited' ? f or not terms ? 'limited') then 'limited' else 'disabled' end from pilot.current_terms(u)
$$;
create function pilot.denial(u uuid,f text) returns text language sql stable set search_path='' as $$
 select case
 when not exists(select from auth.users where id=u and is_anonymous is false and (banned_until is null or banned_until<=now())) then 'account_required'
 when not exists(select from pilot.current_terms(u)) then case when exists(select from public.memberships where student_id=u and expires<=now() and revoked is null)
 then 'membership_expired' else 'enrollment_required' end
 when not exists(select from public.platform_config c,public.feature_limits l where c.mode<>'maintenance' and not l.maintenance and l.feature=f) then 'service_unavailable'
 when pilot.level_for(u,f)='disabled' then 'package_restricted' end
$$;
create function pilot.require_feature(u uuid,f text) returns void language plpgsql stable set search_path='' as $$
declare reason text:=pilot.denial(u,f);
begin
 if reason is not null then raise exception '%',reason using detail=f; end if;
end $$;

-- For overlapping passes use the least restrictive cap at the highest granted level.
create function pilot.limits_for(u uuid,f text) returns jsonb language sql stable set search_path='' as $$
 with rules as (
 select (case when pilot.level_for(u,f)='limited' then
 case f when 'communication' then jsonb_build_object('day',free_limit)
 when 'interview' then jsonb_build_object('week',free_limit,'minutes',trial_minutes) else '{}'::jsonb end
 else '{}'::jsonb end) || coalesce(terms->'quotas'->f,'{}') rule
 from pilot.current_terms(u),public.feature_limits where feature=f
 and (terms->(case pilot.level_for(u,f) when 'full' then 'features' else 'limited' end) ? f
 or (not terms ? 'limited' and pilot.level_for(u,f)='limited')))
 select coalesce(jsonb_object_agg(key,cap),'{}') from (
 select key,max(value::int) cap from rules,jsonb_each_text(rule) group by key having count(*)=(select count(*) from rules)
 ) x
$$;
create function pilot.remaining(u uuid,f text) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(key,greatest(0,value::int-(select count(*) from pilot.activity where student=u and feature=f
 and occurred>=case key when 'attempts' then '-infinity'::timestamptz else date_trunc(key,now(),'UTC') end))),'{}')
 from jsonb_each_text(pilot.limits_for(u,f)-'minutes')
$$;
create or replace function pilot.consume(u uuid,f text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(u::text,31));
 perform pilot.require_feature(u,f);
 if exists(select from jsonb_each_text(pilot.remaining(u,f)) where value='0') then raise exception 'quota_exhausted' using detail=f; end if;
 insert into pilot.activity(student,feature) values(u,f);
end $$;

create or replace function pilot.allowed(u uuid,f text,r uuid default null) returns boolean language plpgsql stable security definer set search_path='' as $$
declare n int;
begin
 if pilot.denial(u,f) is not null then return false; end if;
 if pilot.level_for(u,f)='full' then return true; end if;
 if r is null then return false; end if;
 if f in ('company','mock') and pilot.level_for(u,'arena')='full' and
   ((f='company' and exists(select from arena.problems where state='published' and doc->'links' @> jsonb_build_array(jsonb_build_object('company',r))))
    or (f='mock' and exists(select from public.mock_assessments where id=r and pilot.track(batch_id)='programming'))) then return true; end if;
 if exists(select from public.access_samples where feature=f) then
   return exists(select from public.access_samples where feature=f and resource=r);
 end if;
 select free_limit into n from public.feature_limits where feature=f;
 return case f
 when 'arena' then r in (select id from arena.problems where state='published' and doc->>'difficulty'='Easy' order by id limit n)
 when 'company' then r in (select id from public.companies where is_published and archived_at is null order by id limit n)
 when 'mock' then r in (select id from public.mock_assessments where is_published order by id limit n)
 else false end;
end $$;
create or replace function pilot.question_access(b uuid,t uuid,q uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.questions a where a.id=q and a.topic_id=t and a.is_published and a.verification_status='verified'
 and pilot.denial(auth.uid(),pilot.track(b)) is null
 and (a.company_id is null or pilot.allowed(auth.uid(),'company',a.company_id))
 and case when a.question_type='coding' then pilot.track(b)<>'programming' and pilot.allowed(auth.uid(),'arena')
 else pilot.allowed(auth.uid(),pilot.track(b)) or
 case when exists(select from public.access_samples where feature=pilot.track(b)) then
 exists(select from public.access_samples where feature=pilot.track(b) and resource=q)
 else q in (select x.id from public.questions x where x.topic_id=t and x.is_published and x.verification_status='verified'
 and x.question_type<>'coding' and (x.company_id is null or pilot.allowed(auth.uid(),'company',x.company_id))
 order by x.created_at,x.id limit (select free_limit from public.feature_limits where feature=pilot.track(b))) end end)
$$;
create or replace function public.get_practice_questions(target_batch_id uuid,target_topic_id uuid) returns table(id uuid,question_type text,difficulty text,statement text,instructions text,fill_blank_template text,estimated_minutes integer,options jsonb,sample_test_cases jsonb) language plpgsql security definer set search_path='' as $$
begin
 perform pilot.require_feature(auth.uid(),pilot.track($1));
 return query select a.* from pilot.get_practice_questions($1,$2) a where pilot.question_access($1,$2,a.id);
end $$;
create or replace function public.get_round_practice_questions(target_batch_id uuid,target_topic_id uuid,target_stage_id uuid) returns table(id uuid,question_type text,difficulty text,statement text,instructions text,fill_blank_template text,estimated_minutes integer,options jsonb,sample_test_cases jsonb) language plpgsql security definer set search_path='' as $$
begin
 perform pilot.require_feature(auth.uid(),'company');
 if not exists(select from public.recruitment_stages s join public.company_roles r on r.id=s.company_role_id where s.id=$3 and pilot.allowed(auth.uid(),'company',r.company_id)) then raise exception 'package_restricted'; end if;
 return query select a.* from pilot.get_round_practice_questions($1,$2,$3) a where pilot.question_access($1,$2,a.id);
end $$;
create or replace function public.submit_practice_answer(target_batch_id uuid,target_topic_id uuid,target_question_id uuid,submitted_response jsonb)
returns table(attempt_id uuid,status text,is_correct boolean,score numeric,submitted_at timestamptz) language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
 perform pilot.consume(auth.uid(),pilot.track($1));
 if not pilot.question_access($1,$2,$3) then raise exception 'package_restricted'; end if;
 select company_id into c from public.questions where id=$3;
 if c is not null then perform pilot.consume(auth.uid(),'company'); end if;
 return query select * from pilot.submit_practice_answer($1,$2,$3,$4);
end $$;
-- Provision the legacy batch progress row only when a student opens a permitted batch.
create function public.open_batch(batch uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pilot.require_feature(auth.uid(),pilot.track(batch));
 insert into public.enrollments(student_id,batch_id)
 select auth.uid(),id from public.batches where id=batch and is_published on conflict(student_id,batch_id) do nothing;
end $$;
create function public.batch_available(batch uuid) returns boolean language sql stable security definer set search_path='' as $$
 select pilot.denial(auth.uid(),pilot.track(batch)) is null
$$;
create policy plan_batch on public.enrollments as restrictive for insert to authenticated
 with check(public.has_content_role('admin') or public.batch_available(batch_id));
create policy plan_mock on public.mock_assessments as restrictive for select to authenticated
 using(public.has_content_role('admin') or public.has_access('mock',id));
create or replace function public.start_mock_assessment(target_assessment uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,31));
 if not exists(select from public.mock_attempt_sessions where student_id=auth.uid() and assessment_id=$1) then
   perform pilot.consume(auth.uid(),'mock');
   if not public.has_access('mock',$1) then raise exception 'package_restricted'; end if;
 end if;
 return pilot.start_mock_assessment($1);
end $$;

create or replace function pilot.admit_interview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pilot.consume(new.student_id,'interview');
 if new.expires_at>new.started_at+make_interval(mins=>(pilot.limits_for(new.student_id,'interview')->>'minutes')::int)
 then raise exception 'duration_restricted'; end if;
 return new;
end $$;
create function pilot.admit_run() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_schema='arena' then
   if new.mode in ('run','submit','custom') then perform pilot.consume(new.owner_id,'arena'); end if;
 else perform pilot.consume(new.student_id,'arena'); end if;
 return new;
end $$;
create trigger plan_run before insert on arena.jobs for each row execute function pilot.admit_run();
create trigger plan_legacy_run before insert on public.coding_jobs for each row execute function pilot.admit_run();
create or replace function public.queue_coding_submission(batch uuid,topic uuid,question uuid,request uuid,program text) returns uuid language plpgsql security definer set search_path='' as $$
begin
 perform pilot.require_feature(auth.uid(),'arena');
 if not public.has_access('arena') or not pilot.question_access(batch,topic,question) then raise exception 'package_restricted'; end if;
 return pilot.queue_coding_submission($1,$2,$3,$4,$5);
end $$;
create or replace function public.arena_api(action text,data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare doc jsonb;
begin
 if action in ('run','custom','submit') then
   perform pilot.require_feature(auth.uid(),'arena');
   if not public.has_access('arena',(data->>'id')::uuid) then raise exception 'package_restricted'; end if;
 end if;
 doc:=pilot.arena_api(action,data);
 if action='library' and not public.has_access('arena') then
   return jsonb_set(doc,'{problems}',coalesce((select jsonb_agg(x) from jsonb_array_elements(doc->'problems') x
     where public.has_access('arena',(x->>'id')::uuid)),'[]'))||'{"limited":true}'::jsonb;
 end if;
 return doc;
end $$;

-- A maintenance pause does not interrupt an admitted timed drill. Expiry and revocation do.
create function pilot.session_allowed(s pilot.sessions) returns boolean language sql stable set search_path='' as $$
 select s.completed is not null or case pilot.level_for(s.student,'communication')
   when 'full' then true when 'limited' then not s.exam else false end
$$;
create or replace function public.studio_asset(session_id uuid,step int) returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('mime',a.mime,'body',a.body,'alt',a.title)
 from pilot.sessions s join public.studio_assets a on a.id=(s.snapshot->s.pos->>'asset_id')::uuid
 where pilot.session_allowed(s) and public.active_student() and s.id=session_id and s.student=auth.uid() and s.pos=step and (a.mime='image/png' or s.played>0 and s.begins is null)
$$;
create or replace function public.studio(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare task jsonb; sid uuid; u uuid:=auth.uid();
begin
 if action='start' then
   perform pilot.consume(u,'communication');
   if not pilot.allowed(u,'communication') then
     if payload ? 'preset' then raise exception 'package_restricted'; end if;
     if exists(select from public.access_samples where feature='communication') then
       -- A curated single drill uses the same snapshot, hourly guard and timed engine as the pilot.
       insert into pilot.starts as h values(u,date_trunc('hour',now(),'UTC'),1)
       on conflict(student,bucket) do update set used=h.used+1 where h.used<60;
       if not found then raise exception 'quota_exhausted'; end if;
       select to_jsonb(q)||jsonb_build_object('passage',m.passage,'audio',coalesce(q.audio,m.audio))
       into task from public.studio_questions q left join public.studio_material m on m.id=q.material_id
       join public.access_samples a on a.feature='communication' and a.resource=q.id
       where q.is_published and q.kind=payload->>'kind' and (payload->>'level'='any' or q.difficulty=payload->>'level')
       order by random() limit 1;
       if task is null then raise exception 'package_restricted'; end if;
       insert into pilot.sessions(student,title,exam,snapshot,plays) values(u,task->>'kind',false,jsonb_build_array(task),0) returning id into sid;
       return pilot.studio('resume',jsonb_build_object('id',sid));
     end if;
   end if;
 end if;
 if action='home' then
   return pilot.studio(action,payload)||jsonb_build_object('full',pilot.allowed(u,'communication'),
     'remaining',pilot.remaining(u,'communication'),
     'kinds',case when not pilot.allowed(u,'communication') and exists(select from public.access_samples where feature='communication')
       then coalesce((select jsonb_agg(distinct q.kind) from public.studio_questions q join public.access_samples a on a.feature='communication' and a.resource=q.id where q.is_published),'[]') end);
 elsif action is distinct from 'delete' and action is distinct from 'start' and exists(
   select from pilot.sessions s where student=u and id=(payload->>'id')::uuid and not pilot.session_allowed(s)) then
   raise exception '%',coalesce(pilot.denial(u,'communication'),'package_restricted');
 end if;
 return pilot.studio(action,payload);
end $$;

-- Check before issuing an interview ticket, then reserve atomically in the existing insert trigger.
create function public.interview_access(candidate uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('reason',coalesce(pilot.denial(candidate,'interview'),case
  when exists(select from jsonb_each_text(pilot.remaining(candidate,'interview')) where value='0') then 'quota_exhausted' end),
  'minutes',least(l.minutes,(pilot.limits_for(candidate,'interview')->>'minutes')::int))
 from public.interview_limits l where l.id=1
$$;
revoke all on function public.interview_access from public,anon,authenticated;
grant execute on function public.interview_access to service_role;

-- A stale admin form cannot revive an old pass over an existing renewal.
create function pilot.guard_expiry() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.student_id::text,31));
 if new.expires>now() and new.revoked is null and exists(
   select from public.memberships where student_id=new.student_id and package_id=new.package_id
   and id<>new.id and expires>now() and revoked is null
 ) then raise exception 'already_enrolled'; end if;
 if new.expires is distinct from old.expires and
   (not isfinite(new.expires) or not isfinite(old.expires)) then raise exception 'Permanent validity cannot be changed'; end if;
 return new;
end $$;
create trigger guard_expiry before update of expires,revoked on public.memberships for each row execute function pilot.guard_expiry();

create function pilot.validate_sample() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not (case new.feature
 when 'communication' then exists(select from public.studio_questions where id=new.resource and is_published)
 when 'company' then exists(select from public.companies where id=new.resource and is_published and archived_at is null)
 when 'arena' then exists(select from arena.problems where id=new.resource and state='published')
 when 'mock' then exists(select from public.mock_assessments where id=new.resource and is_published)
 else exists(select from public.questions q join public.batch_topics t on t.topic_id=q.topic_id
    where q.id=new.resource and pilot.track(t.batch_id)=new.feature and q.question_type<>'coding'
    and q.is_published and q.verification_status='verified') end)
 then raise exception 'Choose a published resource for this feature'; end if;
 return new;
end $$;
create trigger check_sample before insert or update on public.access_samples for each row execute function pilot.validate_sample();

create function pilot.insights(u uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object(
 'coding',case when pilot.denial(u,'analytics') is null and pilot.allowed(u,'arena') then
   (select jsonb_agg(a order by a.submissions desc,a.lang) from (
     select lang,count(*) submissions,count(*) filter(where status='accepted') accepted
     from arena.jobs where owner_id=u and mode='submit' and status not in ('queued','running','compiling','system_error','judge_unavailable')
     group by lang) a) end,
 'tracks',case when pilot.allowed(u,'analytics') then
   (select jsonb_agg(a order by a.feature) from (
     select pilot.track(batch_id) feature,count(*) graded,count(*) filter(where is_correct) correct
     from public.practice_attempts where student_id=u and is_correct is not null group by pilot.track(batch_id)) a) end))
$$;

create function pilot.module_summary(u uuid,f text) returns jsonb language plpgsql stable set search_path='' as $$
declare reason text:=pilot.denial(u,f); available boolean:=true; online boolean:=true; done int; batches jsonb; left_now jsonb:=pilot.remaining(u,f); service jsonb;
begin
 if f in ('aptitude','programming','technical','communication') then
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'progress',e.progress_percent) order by b.title),'[]')
 into batches from public.batches b left join public.enrollments e on e.student_id=u and e.batch_id=b.id where b.is_published and pilot.track(b.id)=f;
 available:=jsonb_array_length(batches)>0;
 select count(distinct question_id) into done from public.practice_attempts where student_id=u and pilot.track(batch_id)=f and status not in ('pending_review','execution_pending');
 end if;
 case f
 when 'communication' then
   select count(*) into done from pilot.sessions where student=u and completed is not null;
   available:=exists(select from public.studio_questions where is_published);
 when 'arena' then
   select count(distinct arena_id) into done from public.coding_submissions where student_id=u;
   available:=exists(select from arena.problems where state='published' and pilot.allowed(u,f,id));
   select coalesce(enabled and seen>now()-interval '40 seconds',false),
     jsonb_build_object('rolling hour',greatest(0,hourly-(select count(*) from arena.jobs where owner_id=u
       and mode in ('run','submit','custom') and created>now()-interval '1 hour')))
   into online,service from arena.settings;
 when 'interview' then
   select count(*) into done from public.interview_sessions where student_id=u and status='completed';
   select enabled,jsonb_build_object('UTC day',greatest(0,daily-(select count(*) from public.interview_sessions
    where student_id=u and started_at>=date_trunc('day',now(),'UTC')))) into online,service from public.interview_limits;
 when 'company' then
   select count(distinct a.question_id) into done from public.practice_attempts a join public.questions q on q.id=a.question_id where a.student_id=u and q.company_id is not null;
   available:=exists(select from public.companies where is_published and pilot.allowed(u,f,id));
 when 'mock' then
   select count(*) into done from public.mock_attempt_sessions where student_id=u and result_id is not null;
   available:=exists(select from public.mock_assessments where is_published and pilot.allowed(u,f,id));
 else null;
 end case;
 return jsonb_build_object('level',pilot.level_for(u,f),'reason',coalesce(reason,case
 when exists(select from jsonb_each_text(left_now) where value='0') then 'quota_exhausted'
 when not online then 'service_unavailable' when not available then 'coming_soon' end),
 'service',service,'paused',coalesce(reason='service_unavailable',false),'remaining',left_now,'minutes',pilot.limits_for(u,f)->'minutes',
 'done',done,'batches',batches,'curated',exists(select from public.access_samples where feature=f),
 'sample', (select free_limit from public.feature_limits where feature=f));
end $$;
create or replace function public.my_membership(coupon_code text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c public.coupons; m text; owned jsonb;
begin
 if not public.active_student() then raise exception 'Active account required'; end if;
 select mode into strict m from public.platform_config where id=1;
 if coupon_code is not null then
  perform pg_advisory_xact_lock(hashtextextended(u::text,31));
  select mode into strict m from public.platform_config where id=1 for share;
  if m<>'freemium' then raise exception 'Promotions paused'; end if;
  select * into c from public.coupons where code=coupon_code and expires>now() and uses>0 for update;
  if not found then raise exception 'Invalid or expired code'; end if;
  insert into pilot.redemptions values(c.id,u);
  insert into public.memberships(student_id,package_id,source) values(u,c.package_id,'promotion');
  update public.coupons set uses=uses-1 where id=c.id;
 end if;
 select coalesce(jsonb_agg(f),'[]') into owned from public.memberships a join pilot.package_versions v on a.version=v.id
 cross join lateral jsonb_array_elements_text(v.terms->'features') f where a.student_id=u and a.revoked is null and a.expires>now();
 return jsonb_build_object('mode',m,'owned',owned,'plans',(select jsonb_agg(to_jsonb(p)||jsonb_build_object(
 'price',case when m='free_launch' then p.launch_paise else p.paise end,
 'eligible',reason is null and m<>'maintenance','reason',reason,
 'validity',case when p.code='starter' then null when m='free_launch' then p.launch_days else p.days end,
 'credit',least(p.paise,coalesce((select sum(floor(a.paid*extract(epoch from a.expires-now())/extract(epoch from a.expires-a.created_at)))
  from public.memberships a join pilot.package_versions v on v.id=a.version where a.student_id=u and a.revoked is null and a.expires>now()
   and a.paid>0 and isfinite(a.expires) and (v.terms->'features') <@ p.features),0))) order by p.display_order,p.title) from public.packages p cross join lateral pilot.eligibility(u,p) reason where p.is_published),
 'insights',pilot.insights(u),
 'modules',(select jsonb_object_agg(feature,pilot.module_summary(u,feature)) from public.feature_limits),
 'expired',pilot.denial(u,'aptitude') is not distinct from 'membership_expired',
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'title',v.terms->>'title','expires',a.expires,'source',a.source,'revoked',a.revoked,'active',a.revoked is null and a.expires>now()) order by a.created_at desc)
 from public.memberships a join pilot.package_versions v on v.id=a.version where a.student_id=u),'[]'));
end $$;
create or replace function public.access_notice(module_name text,batch_id uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('paused',c.mode='maintenance' or l.maintenance,'full',pilot.allowed(auth.uid(),l.feature),
 'reason',pilot.denial(auth.uid(),l.feature),'remaining',pilot.remaining(auth.uid(),l.feature),
 'plans',coalesce((select jsonb_agg(p.title order by p.display_order) from public.packages p
    where p.is_published and p.enrollment_open and p.features ? l.feature),'[]'))
 from public.platform_config c join public.feature_limits l on l.feature=case when batch_id is not null then pilot.track(batch_id) else module_name end
 where public.active_student()
$$;
create function public.has_mock_attempt(assessment uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.active_student() and exists(select from public.mock_attempt_sessions where student_id=auth.uid() and assessment_id=assessment)
$$;
revoke all on function public.has_mock_attempt from public,anon;
grant execute on function public.has_mock_attempt to authenticated;
create function public.sample_choices(module_name text,term text default '') returns table(id uuid,label text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.active_student() and public.has_content_role('admin'),false) then raise exception 'Administrator required'; end if;
 return query select r.id,left(r.label,140) from (
   select q.id,t.title||' · '||q.statement label from public.questions q join public.topics t on t.id=q.topic_id
   where module_name in ('aptitude','programming','technical') and q.is_published and q.verification_status='verified' and q.question_type<>'coding'
    and exists(select from public.batch_topics bt where bt.topic_id=q.topic_id and pilot.track(bt.batch_id)=module_name)
   union all select s.id,s.kind||' · '||s.prompt from public.studio_questions s where module_name='communication' and s.is_published
   union all select a.id,a.doc->>'title' from arena.problems a where module_name='arena' and a.state='published'
   union all select c.id,c.name from public.companies c where module_name='company' and c.is_published and c.archived_at is null
   union all select m.id,m.title from public.mock_assessments m where module_name='mock' and m.is_published
 ) r where strpos(lower(r.label||' '||r.id::text),lower(left(term,100)))>0 order by r.label,r.id limit 50;
end $$;
revoke all on function public.sample_choices from public,anon;
grant execute on function public.sample_choices to authenticated;

create function public.plan_statistics() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.active_student() and public.has_content_role('admin'),false) then raise exception 'Administrator required'; end if;
 return (select jsonb_object_agg(id,to_jsonb(stats)) from (
 select p.id,count(m.id) total,count(*) filter(where m.expires>now() and revoked is null) active,
 count(*) filter(where m.is_upgrade) upgrades,count(*) filter(where m.expires<=now() and revoked is null) expired
 from public.packages p left join public.memberships m on m.package_id=p.id group by p.id) stats);
end $$;
revoke all on all functions in schema pilot from public,anon,authenticated;
revoke all on function public.enroll_plan,public.open_batch,public.batch_available,public.my_membership,public.grant_membership,public.plan_statistics from public,anon;
grant execute on function public.enroll_plan,public.open_batch,public.batch_available,public.my_membership,public.grant_membership,public.plan_statistics to authenticated;
notify pgrst,'reload schema';
commit;
