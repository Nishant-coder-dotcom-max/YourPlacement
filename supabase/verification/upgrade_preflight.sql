-- After upgrade_inventory confirms the plan-enrollment baseline. One read-only SELECT.
-- Returns aggregate counts, no identities, solutions, test values, keys or credentials.
with required(title) as (values ('Reserve battery'),('Distinct window'),('Lower dispatch median'),('Balanced cargo')),
problems as (
 select required.title,p.state,jsonb_array_length(p.doc->'samples') samples,jsonb_array_length(p.doc->'hidden') hidden
 from required left join arena.problems p on p.doc->>'title'=required.title
), runner as (select oid from pg_roles where rolname='arena_runner')
select
 (select count(*) from public.companies where is_published and archived_at is null) companies,
 (select count(*) from public.company_roles where drive_name='YourPlacement practice' and hiring_year=2027) existing_paths,
 (select count(*) from public.company_roles) roles,
 (select count(*) from public.recruitment_stages) stages,
 (select count(*) from public.profiles) profiles,
 (select count(*) from public.enrollments) enrollments,
 (select count(*) from public.memberships) memberships,
 (select count(*) from public.questions) questions,
 (select count(*) from public.practice_attempts) practice_attempts,
 (select count(*) from public.assessment_attempts) assessments,
 (select count(*) from public.coding_submissions) submissions,
 (select count(*) from arena.jobs where status in ('queued','running','compiling')) pending_jobs,
 (select count(*) from (select student_id,package_id from public.memberships where revoked is null and expires>clock_timestamp()
   group by student_id,package_id having count(*)>1) d) duplicate_active_plans,
 (select jsonb_agg(problems order by title) from problems) as dependencies,
 (select jsonb_agg(jsonb_build_array(doc->>'title',state,jsonb_array_length(doc->'samples'),jsonb_array_length(doc->'hidden')) order by doc->>'title') from arena.problems where state='published') as published_case_counts,
 (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('pilot.current_terms(uuid)')) terms_signature,
 (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.arena_api(text,jsonb)')) arena_signature,
 (select bool_and(pg_has_role(oid,'placement_judge','usage') and not has_schema_privilege(oid,'arena','usage')
    and not has_schema_privilege(oid,'pilot','usage') and not has_table_privilege(oid,'public.memberships','select')
    and has_function_privilege(oid,'public.arena_worker(text,jsonb)','execute')) from runner) runner_boundary,
 (select count(*) from pg_proc where (pronamespace=to_regnamespace('pilot') and proname in ('validate_sections','sim_result','sim_admin'))
 or (pronamespace='public'::regnamespace and proname in ('simulation','arena_phase'))) as simulation_functions,
 (select count(*) from information_schema.columns where (table_schema,table_name,column_name) in (
 ('public','company_roles','source_url'),('public','company_roles','verified_on'),('public','company_roles','evidence'),
 ('public','company_roles','evidence_note'),('public','recruitment_stages','module'),('public','recruitment_stages','priority'),
 ('public','recruitment_stages','question_count'),('arena','jobs','judge_phase'))) as simulation_columns;
