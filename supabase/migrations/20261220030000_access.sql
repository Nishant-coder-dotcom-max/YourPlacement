create table public.platform_config(
 id integer primary key default 1 check(id=1),
 mode text not null default 'free_launch' check(mode in ('free_launch','freemium','maintenance')),
 retention_days int not null default 30 check(retention_days between 1 and 365),
 created_at timestamptz default now()
);
insert into public.platform_config default values;
create table public.feature_limits(
 id uuid primary key default gen_random_uuid(), feature text unique not null,
 free_limit int not null default 0 check(free_limit between 0 and 10000),
 maintenance boolean not null default false,created_at timestamptz default now()
);
insert into public.feature_limits(feature,free_limit) values
 ('aptitude',5),('programming',5),('technical',3),('communication',3),('interview',0),('arena',0),('company',0),('mock',0),('analytics',0);
create table public.access_samples(
 id uuid primary key default gen_random_uuid(),feature text not null references public.feature_limits(feature) check(feature in ('company','arena','mock')),
 resource uuid not null,created_at timestamptz default now(),unique(feature,resource)
);
create table public.packages(
 id uuid primary key default gen_random_uuid(),title text not null unique,code text not null unique,
 paise integer not null check(paise between 1 and 100000000),days int not null check(days between 1 and 3650),
 features jsonb not null check(jsonb_typeof(features)='array' and jsonb_array_length(features)>0),
 is_published boolean not null default false, revision uuid not null default gen_random_uuid(),created_at timestamptz default now()
);
create table pilot.package_versions(
 id uuid primary key, package_id uuid references public.packages, terms jsonb not null,created_at timestamptz default now()
);
create function pilot.version_terms() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_when='BEFORE' then
  if exists(select from jsonb_array_elements_text(new.features) f where not exists(select from public.feature_limits where feature=f)) then raise exception 'Unknown feature'; end if;
  new.revision:=gen_random_uuid();
 else
  insert into pilot.package_versions values(new.revision,new.id,to_jsonb(new),now());
 end if;
 return new;
end $$;
create trigger revision before insert or update on public.packages for each row execute function pilot.version_terms();
create trigger snapshot after insert or update on public.packages for each row execute function pilot.version_terms();
insert into public.packages(title,code,paise,days,features,is_published) values
 ('Placement Essentials','essentials',14900,30,'["aptitude","programming","technical","communication","company","mock"]',true),
 ('Coding Pro','pro',19900,30,'["arena"]',true),
 ('Placement Elite','elite',29900,30,'["aptitude","programming","technical","communication","company","mock","arena","interview","analytics"]',true);
create table public.memberships(
 id uuid primary key default gen_random_uuid(), student_id uuid not null references auth.users,
 package_id uuid not null references public.packages,version uuid not null references pilot.package_versions,
 source text not null check(source in ('complimentary','promotion','test')),
 paid int not null default 0 check(paid>=0),created_at timestamptz not null default now(),expires timestamptz not null, revoked timestamptz,
 check(expires>created_at)
);
create index member_lookup on public.memberships(student_id,expires);
create table public.coupons(
 id uuid primary key default gen_random_uuid(),code text unique not null check(length(code) between 8 and 64),
 package_id uuid not null references public.packages,uses int not null check(uses>=0),expires timestamptz not null,created_at timestamptz default now()
);
create table pilot.redemptions(coupon uuid references public.coupons,student uuid references auth.users,primary key(coupon,student));
create table pilot.usage(student uuid references auth.users on delete cascade,feature text references public.feature_limits(feature),
 bucket date,used int not null default 0, primary key(student,feature,bucket));
alter table public.platform_config enable row level security;
revoke all on public.platform_config from public,anon,authenticated;
grant select,insert,update,delete on public.platform_config to authenticated;
create policy manage on public.platform_config to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.platform_config for each row execute function public.log_content_change();
alter table public.feature_limits enable row level security;
revoke all on public.feature_limits from public,anon,authenticated;
grant select,insert,update,delete on public.feature_limits to authenticated;
create policy manage on public.feature_limits to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.feature_limits for each row execute function public.log_content_change();
alter table public.access_samples enable row level security;
revoke all on public.access_samples from public,anon,authenticated;
grant select,insert,update,delete on public.access_samples to authenticated;
create policy manage on public.access_samples to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.access_samples for each row execute function public.log_content_change();
alter table public.packages enable row level security;
revoke all on public.packages from public,anon,authenticated;
grant select,insert,update,delete on public.packages to authenticated;
create policy manage on public.packages to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.packages for each row execute function public.log_content_change();
alter table public.memberships enable row level security;
revoke all on public.memberships from public,anon,authenticated;
grant select,insert,update,delete on public.memberships to authenticated;
create policy manage on public.memberships to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.memberships for each row execute function public.log_content_change();
alter table public.coupons enable row level security;
revoke all on public.coupons from public,anon,authenticated;
grant select,insert,update,delete on public.coupons to authenticated;
create policy manage on public.coupons to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.coupons for each row execute function public.log_content_change();
revoke insert,delete on public.platform_config,public.feature_limits from authenticated;
revoke update on public.feature_limits from authenticated;
grant update(free_limit,maintenance) on public.feature_limits to authenticated;
revoke delete,update,insert on public.memberships from authenticated;
grant insert(student_id,package_id,source),update(revoked) on public.memberships to authenticated;
create function pilot.grant_terms() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.packages;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.student_id::text,31));
 if new.source='test' then
  select * into strict p from jsonb_populate_record(null::public.packages,(select terms from pilot.package_versions where id=new.version and package_id=new.package_id));
 else
  select * into strict p from public.packages where id=new.package_id and is_published;
 end if;
 if p.id is null then raise exception 'Unknown plan'; end if;
 if p.features <@ coalesce((select jsonb_agg(f) from public.memberships m join pilot.package_versions v on m.version=v.id
 cross join lateral jsonb_array_elements_text(v.terms->'features') f where m.student_id=new.student_id and m.expires>now() and m.revoked is null),'[]') then raise exception 'Already covered'; end if;
 new.version:=p.revision; new.created_at:=now(); new.expires:=now()+make_interval(days=>p.days);
 return new;
end $$;
create trigger freeze_terms before insert on public.memberships for each row execute function pilot.grant_terms();
create function pilot.allowed(u uuid,f text,r uuid default null) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.platform_config c join public.feature_limits l on l.feature=f
 where c.mode<>'maintenance' and not l.maintenance and u is not null and
 (c.mode='free_launch' or exists(select from public.memberships m join pilot.package_versions v on m.version=v.id
  where m.student_id=u and m.revoked is null and m.expires>now() and (v.terms->'features') ? f)
  or exists(select from public.access_samples where feature=f and resource=r)))
$$;
create function public.has_access(feature_name text,resource_id uuid default null) returns boolean language sql stable security definer set search_path='' as $$
 select public.active_student() and pilot.allowed(auth.uid(),feature_name,resource_id)
$$;
create function pilot.consume(u uuid,f text) returns void language plpgsql security definer set search_path='' as $$
declare cap int;
begin
 if pilot.allowed(u,f) then return; end if;
 select free_limit into cap from public.feature_limits l,public.platform_config c where l.feature=f and not l.maintenance and c.mode='freemium';
 if coalesce(cap,0)<=0 then raise exception 'Plan required or feature paused'; end if;
 insert into pilot.usage as a values(u,f,(now() at time zone 'UTC')::date,1)
 on conflict(student,feature,bucket) do update set used=a.used+1 where a.used<cap;
 if not found then raise exception 'Daily free limit reached. Check Plans.'; end if;
end $$;
create function public.my_membership(coupon_code text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c public.coupons; m text; owned jsonb;
begin
 if not public.active_student() then raise exception 'Active account required'; end if;
 select mode into strict m from public.platform_config;
 if coupon_code is not null then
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
 'price',case when m='free_launch' then 0 else p.paise end,'eligible',m='freemium' and not p.features <@ owned,
 'credit',least(p.paise,coalesce((select sum(floor(a.paid*extract(epoch from a.expires-now())/extract(epoch from a.expires-a.created_at)))
  from public.memberships a join pilot.package_versions v on v.id=a.version where a.student_id=u and a.revoked is null and a.expires>now()
   and (v.terms->'features') <@ p.features),0))) order by p.paise) from public.packages p where p.is_published),
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'title',v.terms->>'title','expires',a.expires,'source',a.source,'revoked',a.revoked,'active',a.revoked is null and a.expires>now()) order by a.created_at desc)
 from public.memberships a join pilot.package_versions v on v.id=a.version where a.student_id=u),'[]'));
end $$;
revoke all on function public.my_membership,public.has_access from public,anon;
grant execute on function public.my_membership,public.has_access to authenticated;
create function pilot.track(b uuid) returns text language sql stable set search_path='' as $$
 select case slug when 'coding' then 'programming' when 'aptitude' then 'aptitude' when 'communication' then 'communication' else 'technical' end from public.batches where id=b
$$;
create function pilot.question_access(b uuid,t uuid,q uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.questions a where a.id=q and a.topic_id=t and
 (a.company_id is null or pilot.allowed(auth.uid(),'company',a.company_id))
 and case when a.question_type='coding' then pilot.track(b)<>'programming' and pilot.allowed(auth.uid(),'arena')
 else pilot.allowed(auth.uid(),pilot.track(b)) or q in (
 select x.id from public.questions x where x.topic_id=t and x.is_published and x.verification_status='verified' and x.question_type<>'coding'
 order by x.created_at,x.id limit coalesce((select free_limit from public.feature_limits,public.platform_config where feature=pilot.track(b) and mode='freemium' and not maintenance),0)) end)
$$;
alter function public.get_practice_questions(uuid,uuid) set schema pilot;
revoke all on function pilot.get_practice_questions(uuid,uuid) from public,anon,authenticated;
create function public.get_practice_questions(target_batch_id uuid,target_topic_id uuid) returns table(id uuid,question_type text,difficulty text,statement text,instructions text,fill_blank_template text,estimated_minutes integer,options jsonb,sample_test_cases jsonb) language plpgsql security definer set search_path='' as $$
begin
 return query select a.* from pilot.get_practice_questions($1,$2) a where pilot.question_access($1,$2,a.id);
end $$;
revoke all on function public.get_practice_questions(uuid,uuid) from public,anon;
grant execute on function public.get_practice_questions(uuid,uuid) to authenticated;
alter function public.get_round_practice_questions(uuid,uuid,uuid) set schema pilot;
revoke all on function pilot.get_round_practice_questions(uuid,uuid,uuid) from public,anon,authenticated;
create function public.get_round_practice_questions(target_batch_id uuid,target_topic_id uuid,target_stage_id uuid) returns table(id uuid,question_type text,difficulty text,statement text,instructions text,fill_blank_template text,estimated_minutes integer,options jsonb,sample_test_cases jsonb) language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.recruitment_stages s join public.company_roles r on r.id=s.company_role_id where s.id=$3 and pilot.allowed(auth.uid(),'company',r.company_id)) then raise exception 'Company preparation unavailable'; end if;
 return query select a.* from pilot.get_round_practice_questions($1,$2,$3) a where pilot.question_access($1,$2,a.id);
end $$;
revoke all on function public.get_round_practice_questions(uuid,uuid,uuid) from public,anon;
grant execute on function public.get_round_practice_questions(uuid,uuid,uuid) to authenticated;
alter function public.submit_practice_answer(uuid,uuid,uuid,jsonb) set schema pilot;
revoke all on function pilot.submit_practice_answer(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
create function public.submit_practice_answer(target_batch_id uuid,target_topic_id uuid,target_question_id uuid,submitted_response jsonb) returns table(attempt_id uuid,status text,is_correct boolean,score numeric,submitted_at timestamptz) language plpgsql security definer set search_path='' as $$
begin
 if not pilot.question_access($1,$2,$3) then raise exception 'Question is unavailable. Check Plans.'; end if;
 return query select * from pilot.submit_practice_answer($1,$2,$3,$4);
end $$;
revoke all on function public.submit_practice_answer(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.submit_practice_answer(uuid,uuid,uuid,jsonb) to authenticated;
alter function public.start_mock_assessment(uuid) set schema pilot;
revoke all on function pilot.start_mock_assessment(uuid) from public,anon,authenticated;
create function public.start_mock_assessment(target_assessment uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not pilot.allowed(auth.uid(),'mock',$1) and not exists(select from public.mock_attempt_sessions where student_id=auth.uid() and assessment_id=$1) then raise exception 'Mock unavailable. Check Plans.'; end if;
 return pilot.start_mock_assessment($1);
end $$;
revoke all on function public.start_mock_assessment(uuid) from public,anon;
grant execute on function public.start_mock_assessment(uuid) to authenticated;
alter function public.studio(text,jsonb) set schema pilot;
revoke all on function pilot.studio(text,jsonb) from public,anon,authenticated;
create function public.studio(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if action='start' then
   if payload ? 'preset' and not pilot.allowed(auth.uid(),'communication') then raise exception 'Assessment unavailable. Check Plans.'; end if;
   perform pilot.consume(auth.uid(),'communication');
 end if;
 return pilot.studio(action,payload);
end $$;
revoke all on function public.studio(text,jsonb) from public,anon;
grant execute on function public.studio(text,jsonb) to authenticated;
create policy company_pass on public.companies as restrictive for select to authenticated using(public.has_content_role('admin') or public.has_access('company',id));
create policy lesson_pass on public.lessons as restrictive for select to authenticated using(public.has_content_role('admin') or exists(
 select from public.batch_topics bt join public.batches b on bt.batch_id=b.id where bt.topic_id=lessons.topic_id and public.has_access(case b.slug when 'coding' then 'programming' when 'aptitude' then 'aptitude' when 'communication' then 'communication' else 'technical' end)));
alter table pilot.usage enable row level security;
alter table pilot.package_versions enable row level security;
alter table pilot.redemptions enable row level security;
create function public.access_notice(module_name text,batch_id uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('paused',c.mode='maintenance' or l.maintenance,'full',pilot.allowed(auth.uid(),l.feature),
 'plans',coalesce((select jsonb_agg(p.title order by p.paise) from public.packages p where p.is_published and p.features ? l.feature),'[]'))
 from public.platform_config c join public.feature_limits l on l.feature=case when batch_id is not null then pilot.track(batch_id) else module_name end
 where public.active_student()
$$;
revoke all on function public.access_notice from public,anon;
grant execute on function public.access_notice to authenticated;
revoke all on all functions in schema pilot from public,anon,authenticated;
