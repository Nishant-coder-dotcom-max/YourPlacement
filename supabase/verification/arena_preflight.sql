begin read only;
select to_regclass('public.coding_submissions') as progress,
 to_regclass('public.admin_audit_log') as audit,
 to_regclass('public.company_roles') as roles,
 to_regclass('public.recruitment_stages') as rounds,
 to_regprocedure('public.active_student()') as active_student,
 to_regprocedure('public.has_content_role(text)') as role_check,
 to_regnamespace('arena') as already_installed;
select rolname,rolcanlogin,rolsuper,rolbypassrls from pg_roles where rolname='placement_judge';
select pg_get_userbyid(member) as judge_member from pg_auth_members where roleid=to_regrole('placement_judge');
rollback;
