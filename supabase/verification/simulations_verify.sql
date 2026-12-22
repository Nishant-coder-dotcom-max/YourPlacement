do $$
begin
 if has_function_privilege('anon','public.simulation(text,jsonb)','execute')
 or not has_function_privilege('authenticated','public.simulation(text,jsonb)','execute')
 or has_function_privilege('authenticated','pilot.sim_admin(text,jsonb)','execute')
 or has_table_privilege('authenticated','pilot.sittings','select')
 or has_table_privilege('authenticated','pilot.simulations','select') then raise exception 'Review simulation privileges'; end if;
 perform pilot.validate_sections(sections) from pilot.simulations where state='published';
end $$;
select count(*) as published_templates,count(distinct r.company_id) as companies
from pilot.simulations v join public.company_roles r on r.id=v.role_id where v.state='published';
