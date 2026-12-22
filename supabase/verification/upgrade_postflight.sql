-- One SELECT. Run after both patches. Compare upgrade_preflight.sql separately.
with published as (
 select s.*,r.company_id from pilot.simulations s join public.company_roles r on r.id=s.role_id
 where s.state='published' and r.is_published
)
select (select count(*) from published) as templates,
 (select count(distinct company_id) from published) as covered_companies,
 (select count(*) from public.companies c where c.is_published and not exists(select from published p where p.company_id=c.id)) as missing_companies,
 (select count(*) from published p cross join lateral jsonb_array_elements(p.sections) s cross join lateral jsonb_array_elements(s->'items') q
   where q->>'kind'='code' and not exists(select from arena.problems where state='published' and doc->>'title'=q->>'problem')) as unresolved_bindings,
 (select count(*) from pilot.sittings) as new_sittings,
 (select count(*) from pg_class where oid in ('pilot.simulations'::regclass,'pilot.sittings'::regclass) and relrowsecurity) as protected_tables,
 (select bool_and(not has_schema_privilege(oid,'pilot','usage') and not has_schema_privilege(oid,'arena','usage')
   and not has_table_privilege(oid,'pilot.sittings','select,insert,update,delete')
   and not has_table_privilege(oid,'pilot.simulations','select,insert,update,delete')
   and not has_function_privilege(oid,'public.arena_phase(uuid,uuid,text)','execute')
   and not has_function_privilege(oid,'pilot.current_terms(uuid)','execute')
   and has_function_privilege(oid,'public.simulation(text,jsonb)','execute')=(rolname='authenticated'))
  from pg_roles where rolname in ('anon','authenticated')) as student_boundary,
 has_function_privilege('placement_judge','public.arena_phase(uuid,uuid,text)','execute') as phase_allowed,
 (select md5(replace(prosrc,chr(13),''))='6f1c1906df1bd86ca44db0d6d36aaff1' from pg_proc where oid='pilot.current_terms(uuid)'::regprocedure) as clock_fixed;
