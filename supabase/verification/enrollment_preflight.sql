-- Read only. Confirm all six pilot versions and review custom terms/defaults before migration.
select version from supabase_migrations.schema_migrations where version>='20261220010000' order by version;
select (select count(*) from auth.users) accounts,(select count(*) from public.profiles) profiles,
 (select count(*) from public.user_roles) roles,(select count(*) from public.memberships) passes,
 (select count(*) from public.enrollments) batches,(select sum(progress_percent) from public.enrollments) progress,
 (select count(*) from public.questions) questions,(select count(*) from public.practice_attempts) practice,
 (select count(*) from public.coding_submissions) submissions,(select count(*) from public.assessment_attempts) assessments,
 (select count(*) from public.interview_sessions) interviews,(select count(*) from pilot.sessions) studio,
 (select count(*) from pilot.orders) orders,(select count(*) from pilot.transactions) transactions;
select p.oid,n.nspname,p.proname,p.proowner::regrole,p.proacl,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.proname in ('reserve_interview','arena_api','arena_worker','my_membership','enroll_plan','grant_membership','open_batch','test_event','studio');
select mode from public.platform_config;
select feature,free_limit,maintenance from public.feature_limits order by feature;

select code,paise,days,is_published,features,revision from public.packages;
select to_regprocedure('public.enroll_plan(uuid,uuid)') expected_null, to_regprocedure('pilot.my_membership(text)') expected_null_private,
 to_regprocedure('public.my_membership(text)') required, to_regclass('pilot.activity') expected_null_activity;
select conname,pg_get_constraintdef(oid) from pg_constraint where conrelid in
 ('public.packages'::regclass,'public.memberships'::regclass,'public.access_samples'::regclass) and contype='c';
select count(*) expected_zero from public.packages where code='starter' or title='Free Starter';
select count(*) pending_orders from pilot.orders where status='pending';
