alter table public.companies add column archived_at timestamptz,
  add constraint archived_company_is_unpublished check (archived_at is null or not is_published);
alter table public.company_roles add column required_skills text, add column eligibility text;
alter table public.recruitment_stages add column round_type text not null default 'other',
  add column is_published boolean not null default true,
  add constraint recruitment_round_type check (round_type in
    ('aptitude','reasoning','communication','coding','technical','hr','managerial','other'));
alter table public.mock_assessments add column recruitment_stage_id uuid references public.recruitment_stages(id);

create table public.recruitment_stage_topics (
  id uuid primary key default gen_random_uuid(),
  recruitment_stage_id uuid not null references public.recruitment_stages(id),
  batch_id uuid not null,
  topic_id uuid not null,
  foreign key (batch_id, topic_id) references public.batch_topics(batch_id, topic_id),
  unique (recruitment_stage_id, batch_id, topic_id)
);
alter table public.recruitment_stage_topics enable row level security;
revoke all on public.recruitment_stage_topics from public, anon, authenticated;
grant select, insert, update, delete on public.recruitment_stage_topics to authenticated;
create policy admin_manage on public.recruitment_stage_topics for all to authenticated
  using ((select public.has_content_role('admin'))) with check ((select public.has_content_role('admin')));
create policy student_preparation_topics on public.recruitment_stage_topics for select to authenticated using (
  (select public.active_student())
  and exists (select 1 from public.recruitment_stages s where s.id = recruitment_stage_id)
  and exists (select 1 from public.batch_topics bt
    where bt.batch_id = recruitment_stage_topics.batch_id and bt.topic_id = recruitment_stage_topics.topic_id)
);
create trigger admin_audit after insert or update or delete on public.recruitment_stage_topics
  for each row execute function public.log_content_change();

alter policy "Students can read role recruitment stages" on public.recruitment_stages using (
  is_published and exists (select 1 from public.company_roles r join public.companies c on c.id = r.company_id
    where r.id = company_role_id and r.is_published and c.is_published)
);

-- Restrict the existing cascading foreign keys before enabling parent deletion.
alter table public.company_roles drop constraint company_roles_company_id_fkey,
  add constraint company_roles_company_id_fkey foreign key (company_id) references public.companies(id) on delete restrict;
alter table public.recruitment_stages drop constraint recruitment_stages_company_role_id_fkey,
  add constraint recruitment_stages_company_role_id_fkey foreign key (company_role_id) references public.company_roles(id) on delete restrict;

grant delete on public.companies, public.company_roles, public.recruitment_stages to authenticated;
create policy admin_delete on public.companies for delete to authenticated
  using (archived_at is not null and (select public.has_content_role('admin')));
create policy admin_delete on public.company_roles for delete to authenticated
  using ((select public.has_content_role('admin')));
create policy admin_delete on public.recruitment_stages for delete to authenticated
  using ((select public.has_content_role('admin')));

create function public.check_mock_recruitment_stage()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.recruitment_stage_id is not null and not exists (
    select 1 from public.recruitment_stages s join public.company_roles r on r.id = s.company_role_id
    where s.id = new.recruitment_stage_id and r.company_id = new.company_id
  ) then raise exception 'Choose a recruitment round belonging to the assessment company'; end if;
  return new;
end;
$$;
create trigger check_mock_recruitment_stage before insert or update of recruitment_stage_id, company_id
  on public.mock_assessments for each row execute function public.check_mock_recruitment_stage();

create function public.get_round_practice_questions(target_batch_id uuid, target_topic_id uuid, target_stage_id uuid)
returns table (id uuid, question_type text, difficulty text, statement text, instructions text,
  fill_blank_template text, estimated_minutes integer, options jsonb, sample_test_cases jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.active_student() or not exists (
    select 1 from public.recruitment_stage_topics st
    join public.recruitment_stages s on s.id = st.recruitment_stage_id
    join public.company_roles r on r.id = s.company_role_id
    join public.companies c on c.id = r.company_id
    where s.id = target_stage_id and s.is_published and r.is_published and c.is_published
      and st.batch_id = target_batch_id and st.topic_id = target_topic_id
  ) then raise exception 'This round preparation topic is unavailable' using errcode = '42501'; end if;

  return query select safe.*
  from public.get_practice_questions(target_batch_id, target_topic_id) safe
  join public.questions q on q.id = safe.id
  where q.recruitment_stage_id = target_stage_id
     or (q.recruitment_stage_id is null and q.company_id is null);
end;
$$;
revoke execute on function public.get_round_practice_questions(uuid,uuid,uuid) from public, anon;
grant execute on function public.get_round_practice_questions(uuid,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
