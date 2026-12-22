-- SQL Editor, operator. Single SELECT. No user records, function bodies or secret values.
-- Markers show object presence only. Missing or mismatched evidence requires review.
with evidence(version,present) as (values
 ('20261115110000',to_regclass('public.profiles') is not null),
 ('20261115120000',to_regclass('public.student_activities') is not null),
 ('20261115130000',to_regclass('public.recruitment_stages') is not null),
 ('20261115140000',to_regclass('public.question_answer_keys') is not null),
 ('20261115160000',to_regprocedure('public.get_practice_attempts(uuid,uuid,uuid[])') is not null),
 ('20261115170000',to_regprocedure('public.get_non_coding_practice_attempts(uuid,uuid,uuid[])') is not null),
 ('20261115180000',to_regclass('public.admin_students') is not null),
 ('20261115190000',to_regclass('public.mock_assessment_versions') is not null),
 ('20261115200000',pg_get_functiondef(coalesce(to_regprocedure('pilot.get_practice_questions(uuid,uuid)'),to_regprocedure('public.get_practice_questions(uuid,uuid)'))) like '%active_student%'),
 ('20261115210000',to_regprocedure('public.create_student_profile()') is not null),
 ('20261115220000',to_regclass('public.coding_jobs') is not null),
 ('20261115230000',to_regprocedure('public.get_practice_reviews(uuid[])') is not null),
 ('20261115240000',to_regprocedure('public.admin_import_assessment_questions(jsonb)') is not null),
 ('20261115250000',to_regclass('public.recruitment_stage_topics') is not null),
 ('20261218010000',to_regclass('public.interview_sessions') is not null),
 ('20261219010000',to_regclass('arena.jobs') is not null),
 ('20261219020000',to_regclass('arena.validation_requests') is not null),
 ('20261219030000',pg_get_functiondef(to_regprocedure('arena.arena_api(text,jsonb)')) ilike '%where singleton = true%'),
 ('20261219040000',pg_get_functiondef(to_regprocedure('arena.arena_api(text,jsonb)')) like '%queueFull%'),
 ('20261220010000',to_regclass('public.curriculum_categories') is not null),
 ('20261220020000',to_regclass('pilot.sessions') is not null),
 ('20261220030000',to_regclass('public.memberships') is not null),
 ('20261220040000',to_regprocedure('pilot.arena_api(text,jsonb)') is not null),
 ('20261220050000',to_regprocedure('public.import_studio(jsonb,boolean)') is not null),
 ('20261220060000',to_regprocedure('pilot.test_event(jsonb)') is not null),
 ('20261220070000',to_regprocedure('public.enroll_plan(uuid,uuid)') is not null and to_regprocedure('public.interview_access(uuid)') is not null),
 ('20261221010000',to_regprocedure('public.simulation(text,jsonb)') is not null and to_regclass('pilot.sittings') is not null),
 ('20261222010000',pg_get_functiondef(to_regprocedure('pilot.current_terms(uuid)')) like '%created_at<=clock_timestamp()%')
)
select case when to_regclass('supabase_migrations.schema_migrations') is not null then
  array(select x::text from unnest(xpath('//version/text()',query_to_xml(
    'select version from supabase_migrations.schema_migrations order by version',false,false,''))) x)
 end as recorded_versions,
 jsonb_object_agg(version,coalesce(present,false)) as schema_markers,
 (select jsonb_object_agg(nspname,has_schema_privilege('authenticated',oid,'usage')) from pg_namespace where nspname in ('pilot','arena')) as student_schema_usage,
 (select jsonb_object_agg(rolname,jsonb_build_array(rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication)) from pg_roles where rolname in ('placement_judge','arena_runner')) as worker_elevation,
 (select jsonb_object_agg(proname,md5(prosrc)) from pg_proc where pronamespace='public'::regnamespace and proname in ('arena_api','simulation','validate_mock_responses','enroll_plan','arena_phase')) as body_fingerprints,
 (select array_agg(table_schema||'.'||table_name||'.'||column_name order by column_name) from information_schema.columns
 where (table_schema,table_name,column_name) in (('public','company_roles','evidence'),('public','recruitment_stages','module'),('arena','jobs','judge_phase'))) as simulation_columns,
 (select array_agg(relname) from pg_class where relnamespace=to_regnamespace('pilot') and relname in ('sittings','simulations')) as simulation_tables from evidence;

