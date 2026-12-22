begin;
-- Transactions can acquire the student lock in a different order from BEGIN.
-- Use wall time after lock acquisition to see a just-committed pass even when
-- the waiting transaction's now() predates the winning transaction.
create or replace function pilot.current_terms(u uuid) returns table(plan_id uuid,terms jsonb)
language sql stable set search_path='' as $$
 select m.package_id,v.terms from public.memberships m join pilot.package_versions v on v.id=m.version
 where m.student_id=u and m.revoked is null and m.created_at<=clock_timestamp() and m.expires>clock_timestamp()
$$;
revoke all on function pilot.current_terms(uuid) from public,anon,authenticated;
commit;
