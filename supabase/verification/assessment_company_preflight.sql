-- Read-only. Run in the intended Supabase SQL Editor.
select to_regclass('public.mock_assessments') as assessment_table,
       to_regprocedure('public.admin_save_question(jsonb)') as question_writer,
       to_regprocedure('public.get_practice_reviews(uuid[])') as batch_reviews,
       to_regprocedure('public.save_mock_answer(uuid,uuid,jsonb)') as typed_answer_writer;

select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'mock_assessments'
order by ordinal_position;

select p.oid::regprocedure as signature, pg_get_function_arguments(p.oid) as arguments,
  p.prosecdef as security_definer, p.proconfig as settings,
  has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute,
  has_function_privilege('anon', p.oid, 'execute') as anon_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('admin_import_assessment_questions','start_mock_assessment','validate_mock_responses');

select tablename, policyname, cmd, qual, with_check from pg_policies
where schemaname='public' and tablename in ('companies','company_roles','recruitment_stages','mock_assessments');

select c.slug, c.name, c.is_published, count(distinct r.id) as roles,
  count(distinct s.id) as rounds, count(distinct r.id) filter (where r.is_published) as published_roles
from public.companies c left join public.company_roles r on r.company_id = c.id
left join public.recruitment_stages s on s.company_role_id = r.id
group by c.id order by c.name;
