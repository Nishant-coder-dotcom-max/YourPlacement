-- Read only. Compare with the preflight in the same maintenance window.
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

select code,paise,days,launch_paise,launch_days,features,limited,quotas,is_published,enrollment_open from public.packages order by display_order;
select has_schema_privilege('authenticated','pilot','usage') private_expected_false,
 has_function_privilege('anon','public.enroll_plan(uuid,uuid)','execute') anon_expected_false,
 has_function_privilege('authenticated','public.enroll_plan(uuid,uuid)','execute') student_expected_true,
 has_function_privilege('authenticated','public.interview_access(uuid)','execute') relay_expected_false,
 has_function_privilege('authenticated','pilot.test_event(jsonb)','execute') payment_expected_false,
 has_column_privilege('authenticated','public.memberships','package_id','insert') grant_expected_false;
select count(*) expected_zero from public.memberships where source in ('starter','launch') and paid<>0;
select count(*) expected_zero from (select student_id,package_id from public.memberships
 where revoked is null and expires>now() group by student_id,package_id having count(*)>1) duplicates;
select count(*) expected_zero from pg_proc where pronamespace='pilot'::regnamespace and prosecdef and proconfig is null;
