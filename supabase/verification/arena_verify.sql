begin read only;
select r,has_schema_privilege(r,'arena','usage') as private_access,
 has_function_privilege(r,'public.arena_api(text,jsonb)','execute') as browser_rpc,
 has_function_privilege(r,'public.arena_worker(text,jsonb)','execute') as worker_rpc
from unnest(array['anon','authenticated','placement_judge','service_role']) r;
select relrowsecurity from pg_class where oid='public.arena_drafts'::regclass;
select enabled,languages,capacity,hourly,concurrency,seen from arena.settings;
select status,count(*) from arena.jobs group by status;
select count(*) as duplicate_credits from (
 select student_id,arena_id from public.coding_submissions where arena_id is not null group by 1,2 having count(*)>1
) duplicates;
rollback;
