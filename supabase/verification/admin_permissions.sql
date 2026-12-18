-- Run as postgres in the SQL Editor after the admin migrations.
-- Uses existing account IDs internally. No records or credentials are returned.
begin read only;

do $$
declare
  admin_id uuid;
  student_id uuid;
  signature text;
  checks record;
  overview jsonb;
  audit_sample_id bigint;
  question_sample_id uuid;
begin
  for checks in
    select relation.name, privilege.name as privilege
    from (values
      ('admin_students'), ('admin_audit_log'), ('admin_mock_results'),
      ('enrollments'), ('assessment_attempts'), ('practice_attempts'),
      ('questions'), ('question_options'), ('question_answer_keys'), ('question_test_cases'),
      ('companies'), ('company_roles'), ('recruitment_stages'), ('batches'),
      ('batch_topics'), ('topics'), ('lessons'), ('mock_assessments')
    ) as relation(name)
    cross join lateral (
      select 'SELECT' as name
      union all
      select unnest(array['INSERT','UPDATE']) where relation.name in (
        'questions', 'question_options', 'question_answer_keys', 'question_test_cases',
        'companies', 'company_roles', 'recruitment_stages', 'batches',
        'batch_topics', 'topics', 'lessons', 'mock_assessments'
      )
      union all
      select 'DELETE' where relation.name in (
        'questions', 'question_options', 'question_answer_keys', 'question_test_cases'
      )
    ) as privilege
  loop
    if not has_table_privilege('authenticated', 'public.' || checks.name, checks.privilege) then
      raise exception 'Missing authenticated % grant on public.%', checks.privilege, checks.name;
    end if;
  end loop;

  if not has_column_privilege('authenticated','public.enrollments','student_id','INSERT')
    or not has_column_privilege('authenticated','public.enrollments','batch_id','INSERT') then
    raise exception 'Missing enrollment assignment grants';
  end if;

  foreach signature in array array[
    'has_content_role(text)', 'admin_overview()', 'admin_save_question(jsonb)',
    'admin_import_questions(jsonb)', 'admin_preview_question_import(jsonb)',
    'admin_set_student_status(uuid,boolean)', 'review_practice_attempt(uuid,boolean,numeric,text)'
  ] loop
    if not has_function_privilege('authenticated', 'public.' || signature, 'EXECUTE')
      or has_function_privilege('anon', 'public.' || signature, 'EXECUTE') then
      raise exception 'Unexpected execute grants on public.%', signature;
    end if;
  end loop;

  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not c.relrowsecurity and c.relname in (
      'user_roles', 'admin_audit_log', 'questions', 'question_options', 'question_answer_keys',
      'question_test_cases', 'question_solutions', 'mock_assessments', 'mock_attempt_sessions',
      'mock_assessment_versions', 'enrollments', 'assessment_attempts', 'practice_attempts',
      'companies', 'company_roles', 'recruitment_stages', 'batches', 'batch_topics', 'topics', 'lessons'
    )
  ) then
    raise exception 'RLS is disabled on a table used by the admin panel';
  end if;

  select u.id into admin_id
  from auth.users u join public.user_roles r on r.user_id = u.id
  where r.role = 'admin' and u.is_anonymous is not true
    and (u.banned_until is null or u.banned_until <= now())
  order by r.assigned_at limit 1;

  select u.id into student_id
  from auth.users u left join public.user_roles r on r.user_id = u.id
  where r.user_id is null and u.is_anonymous is not true
    and (u.banned_until is null or u.banned_until <= now())
  order by u.created_at limit 1;

  if admin_id is null or student_id is null then
    raise exception 'The permission check needs an existing active admin and an existing active student';
  end if;

  select id into audit_sample_id from public.admin_audit_log order by id desc limit 1;
  select id into question_sample_id from public.questions limit 1;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  if not public.has_content_role('admin') then
    raise exception 'Provisioned admin failed the application role check';
  end if;
  overview := public.admin_overview();
  if not coalesce(overview ?& array['Registered students', 'Questions', 'Active assessments'], false) then
    raise exception 'admin_overview() did not return the dashboard metrics';
  end if;
  if not exists (select 1 from public.admin_students where id = student_id) then
    raise exception 'admin_students hid the known student from the admin';
  end if;
  perform id, actor_id, operation, resource from public.admin_audit_log where id = audit_sample_id;
  if audit_sample_id is not null and not found then
    raise exception 'admin_audit_log hid an existing event from the admin';
  end if;
  perform company_id, recruitment_stage_id, marks from public.questions where id = question_sample_id;
  if question_sample_id is not null and not found then
    raise exception 'An existing question was hidden from the admin';
  end if;
  perform id, assessment_id, score from public.admin_mock_results limit 1;
  perform public.admin_preview_question_import('[{"statement":"Admin migration permission check"}]'::jsonb);

  perform set_config('request.jwt.claim.sub', student_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', student_id, 'role', 'authenticated')::text, true);

  if public.has_content_role('admin')
    or exists (select 1 from public.admin_students)
    or exists (select 1 from public.admin_audit_log)
    or exists (select 1 from public.admin_mock_results)
    or exists (select 1 from public.questions)
    or exists (select 1 from public.question_answer_keys)
    or exists (select 1 from public.question_test_cases) then
    raise exception 'A student can see administrative or protected question data';
  end if;

  foreach signature in array array[
    'admin_overview()', 'admin_save_question(''{}''::jsonb)',
    'admin_import_questions(''[]''::jsonb)', 'admin_preview_question_import(''[]''::jsonb)',
    'admin_set_student_status(null::uuid, null::boolean)'
  ] loop
    begin
      execute 'select public.' || signature;
      raise exception 'Student unexpectedly passed %', signature;
    exception when insufficient_privilege then
      if sqlerrm <> 'Administrator access required' then raise; end if;
    end;
  end loop;

  if has_table_privilege('authenticated', 'public.user_roles', 'INSERT')
    or has_any_column_privilege('authenticated', 'public.user_roles', 'INSERT')
    or has_any_column_privilege('authenticated', 'public.user_roles', 'UPDATE')
    or has_table_privilege('authenticated', 'public.user_roles', 'DELETE') then
    raise exception 'Authenticated users have an unexpected role assignment grant';
  end if;
end;
$$;

rollback;
select 'Admin and student database permission checks passed' as result;
