-- Run as postgres in the SQL Editor. Returns schema evidence and ledger versions only.
begin;

create temporary table if not exists admin_migration_history_snapshot (version text);
delete from pg_temp.admin_migration_history_snapshot;

do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'insert into pg_temp.admin_migration_history_snapshot
             select version from supabase_migrations.schema_migrations';
  end if;
end;
$$;

commit;

with evidence(version, migration, checks) as (
  values
    ('20261115110000', 'create_profiles', jsonb_build_object(
      'profiles', to_regclass('public.profiles') is not null,
      'profile_update_policy', exists (select 1 from pg_policies where schemaname = 'public'
        and tablename = 'profiles' and policyname = 'Students can update their own profile'))),
    ('20261115120000', 'create_student_dashboard', jsonb_build_object(
      'enrollments', to_regclass('public.enrollments') is not null,
      'coding_submissions', to_regclass('public.coding_submissions') is not null,
      'assessment_attempts', to_regclass('public.assessment_attempts') is not null,
      'student_topic_progress', to_regclass('public.student_topic_progress') is not null,
      'upcoming_assessments', to_regclass('public.upcoming_assessments') is not null,
      'student_activities', to_regclass('public.student_activities') is not null)),
    ('20261115130000', 'create_batch_management', jsonb_build_object(
      'batches', to_regclass('public.batches') is not null,
      'batch_topics', to_regclass('public.batch_topics') is not null,
      'lesson_progress', to_regclass('public.lesson_progress') is not null,
      'recruitment_stages', to_regclass('public.recruitment_stages') is not null,
      'refresh_enrollment_progress', to_regprocedure('public.refresh_enrollment_progress(uuid,uuid)') is not null)),
    ('20261115140000', 'create_secure_question_practice', jsonb_build_object(
      'user_roles', to_regclass('public.user_roles') is not null,
      'question_answer_keys', to_regclass('public.question_answer_keys') is not null,
      'practice_attempts', to_regclass('public.practice_attempts') is not null,
      'has_content_role', to_regprocedure('public.has_content_role(text)') is not null,
      'submit_practice_answer', to_regprocedure('public.submit_practice_answer(uuid,uuid,uuid,jsonb)') is not null)),
    ('20261115160000', 'restore_practice_attempts', jsonb_build_object(
      'get_practice_attempts (may be superseded by 200000)',
      to_regprocedure('public.get_practice_attempts(uuid,uuid,uuid[])') is not null)),
    ('20261115170000', 'restore_non_coding_practice_attempts', jsonb_build_object(
      'get_non_coding_practice_attempts (may be superseded by 200000)',
      to_regprocedure('public.get_non_coding_practice_attempts(uuid,uuid,uuid[])') is not null)),
    ('20261115180000', 'admin_and_data_integrity', jsonb_build_object(
      'questions.company_id', exists (select 1 from information_schema.columns where table_schema = 'public'
        and table_name = 'questions' and column_name = 'company_id' and data_type = 'uuid'),
      'admin_students', to_regclass('public.admin_students') is not null,
      'admin_audit_log', to_regclass('public.admin_audit_log') is not null,
      'admin_save_question', to_regprocedure('public.admin_save_question(jsonb)') is not null,
      'admin_import_questions', to_regprocedure('public.admin_import_questions(jsonb)') is not null,
      'admin_preview_question_import', to_regprocedure('public.admin_preview_question_import(jsonb)') is not null,
      'admin_set_student_status', to_regprocedure('public.admin_set_student_status(uuid,boolean)') is not null,
      'active_student', to_regprocedure('public.active_student()') is not null)),
    ('20261115190000', 'mock_assessments', jsonb_build_object(
      'admin_overview', to_regprocedure('public.admin_overview()') is not null,
      'admin_mock_results', to_regclass('public.admin_mock_results') is not null,
      'mock_assessments', to_regclass('public.mock_assessments') is not null,
      'mock_attempt_sessions', to_regclass('public.mock_attempt_sessions') is not null,
      'mock_assessment_versions', to_regclass('public.mock_assessment_versions') is not null)),
    ('20261115200000', 'practice_active_account', jsonb_build_object(
      'get_practice_questions checks active_student',
      coalesce(pg_get_functiondef(to_regprocedure('public.get_practice_questions(uuid,uuid)')) like '%public.active_student()%', false),
      'submit_practice_answer checks active_student',
      coalesce(pg_get_functiondef(to_regprocedure('public.submit_practice_answer(uuid,uuid,uuid,jsonb)')) like '%public.active_student()%', false),
      'get_practice_attempts checks active_student',
      coalesce(pg_get_functiondef(to_regprocedure('public.get_practice_attempts(uuid,uuid,uuid[])')) like '%public.active_student()%', false),
      'get_non_coding_practice_attempts checks active_student',
      coalesce(pg_get_functiondef(to_regprocedure('public.get_non_coding_practice_attempts(uuid,uuid,uuid[])')) like '%public.active_student()%', false))),
    ('20261115210000', 'profile_and_progress', jsonb_build_object(
      'create_student_profile', to_regprocedure('public.create_student_profile()') is not null,
      'auth.users profile trigger', exists (select 1 from pg_trigger
        where tgrelid = 'auth.users'::regclass and tgname = 'create_student_profile' and not tgisinternal),
      'recalculate_batch_progress', to_regprocedure('public.recalculate_batch_progress(uuid,uuid)') is not null)),
    ('20261115220000', 'coding_worker', jsonb_build_object(
      'coding_jobs', to_regclass('public.coding_jobs') is not null,
      'coding_worker_health', to_regclass('public.coding_worker_health') is not null,
      'queue_coding_submission', to_regprocedure('public.queue_coding_submission(uuid,uuid,uuid,uuid,text)') is not null)),
    ('20261115230000', 'batch_practice_reviews', jsonb_build_object(
      'get_practice_reviews', to_regprocedure('public.get_practice_reviews(uuid[])') is not null)),
    ('20261115240000', 'assessment_builder', jsonb_build_object(
      'archived_at', exists (select 1 from information_schema.columns where table_schema='public'
        and table_name='mock_assessments' and column_name='archived_at' and data_type='timestamp with time zone'),
      'admin_import_assessment_questions', to_regprocedure('public.admin_import_assessment_questions(jsonb)') is not null,
      'save_mock_answer', to_regprocedure('public.save_mock_answer(uuid,uuid,jsonb)') is not null)),
    ('20261115250000', 'company_preparation', jsonb_build_object(
      'recruitment_stage_topics', to_regclass('public.recruitment_stage_topics') is not null,
      'get_round_practice_questions', to_regprocedure('public.get_round_practice_questions(uuid,uuid,uuid)') is not null))
)
select to_regclass('supabase_migrations.schema_migrations') is not null as history_table_exists,
  (select coalesce(jsonb_agg(version order by version), '[]'::jsonb)
   from pg_temp.admin_migration_history_snapshot) as ledger_versions,
  jsonb_agg(jsonb_build_object(
    'version', e.version, 'migration', e.migration,
    'recorded', exists (select 1 from pg_temp.admin_migration_history_snapshot h where h.version = e.version),
    'schema_checks', e.checks
  ) order by e.version) as migration_evidence
from evidence e;
