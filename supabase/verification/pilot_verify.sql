-- Read only. Compare student totals and Arena metadata with preflight.
select (select count(*) from public.enrollments) enrollments,(select sum(progress_percent) from public.enrollments) progress,
(select count(*) from public.practice_attempts) practice,(select count(*) from public.coding_submissions) coding,
(select count(*) from public.assessment_attempts) assessments;
select n.nspname,p.proname,p.proowner,p.proacl,p.proconfig,p.oid from pg_proc p join pg_namespace n on p.pronamespace=n.oid
where p.proname in ('arena_api','arena_worker','reserve_interview');
select mode,retention_days from public.platform_config;
select c.title,count(*) from public.batch_topics bt join public.curriculum_categories c on bt.category_id=c.id group by c.title;
select kind,count(*) from public.studio_questions where is_published group by kind;
select title,paise,days,features from public.packages;
select has_schema_privilege('authenticated','pilot','usage') expected_false,
 has_function_privilege('anon','public.studio(text,jsonb)','execute') anonymous_expected_false,
 has_function_privilege('authenticated','public.studio(text,jsonb)','execute') student_expected_true,
 has_function_privilege('authenticated','pilot.test_event(jsonb)','execute') payment_expected_false;
select count(*) expected_zero from pilot.orders;
select n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='pilot' and p.prosecdef and p.proconfig is null;
