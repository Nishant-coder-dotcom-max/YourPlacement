-- Read-only fingerprints for the four renumbered legacy migrations.
-- Review actual definitions and catalogue rows against a known-good staging copy.
select * from (values
  ('20261115110000', 'profiles',
    to_regclass('public.profiles') is not null
    and exists (select 1 from pg_policies where schemaname='public' and tablename='profiles'
      and policyname='Students can update their own profile')),
  ('20261115120000', 'student dashboard',
    to_regclass('public.enrollments') is not null
    and to_regclass('public.coding_submissions') is not null
    and to_regclass('public.assessment_attempts') is not null
    and to_regclass('public.student_topic_progress') is not null
    and to_regclass('public.upcoming_assessments') is not null
    and to_regclass('public.student_activities') is not null),
  ('20261115130000', 'batch management',
    to_regclass('public.lesson_progress') is not null
    and to_regclass('public.batch_topics') is not null
    and to_regclass('public.recruitment_stages') is not null
    and to_regprocedure('public.refresh_enrollment_progress(uuid,uuid)') is not null),
  ('20261115140000', 'secure practice',
    to_regclass('public.user_roles') is not null
    and to_regclass('public.practice_attempts') is not null
    and to_regclass('public.question_answer_keys') is not null
    and to_regprocedure('public.get_practice_questions(uuid,uuid)') is not null
    and to_regprocedure('public.submit_practice_answer(uuid,uuid,uuid,jsonb)') is not null)
) as expected(version, feature, fingerprints_present)
order by version;
