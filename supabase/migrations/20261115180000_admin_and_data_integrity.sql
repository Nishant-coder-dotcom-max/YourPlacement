-- Declare API grants explicitly for projects that opt out of implicit public-schema grants.
grant select on public.enrollments, public.lesson_progress, public.coding_submissions,
  public.assessment_attempts, public.student_topic_progress, public.upcoming_assessments,
  public.student_activities to authenticated;
grant delete on public.enrollments, public.lesson_progress to authenticated;

-- Restrict writes to fields the student actually controls.
revoke insert on public.enrollments, public.lesson_progress from public, anon, authenticated;
grant insert (student_id, batch_id) on public.enrollments to authenticated;
grant insert (student_id, lesson_id) on public.lesson_progress to authenticated;

create index if not exists enrollments_batch_idx on public.enrollments(batch_id);
create index if not exists assessment_attempts_student_completed_idx on public.assessment_attempts(student_id, completed_at desc);
create index if not exists coding_submissions_student_status_idx on public.coding_submissions(student_id, status, submitted_at desc);
create index if not exists student_activities_student_occurred_idx on public.student_activities(student_id, occurred_at desc);
create index if not exists upcoming_assessments_student_starts_idx on public.upcoming_assessments(student_id, starts_at);
create index if not exists questions_topic_idx on public.questions(topic_id);

alter table public.companies add column eligibility text, add column placement_pattern text;
alter table public.questions
  add column company_id uuid references public.companies(id),
  add column recruitment_stage_id uuid references public.recruitment_stages(id),
  add column marks numeric(7,2) not null default 1 check (marks > 0);
create index questions_company_idx on public.questions(company_id);
create index questions_stage_idx on public.questions(recruitment_stage_id);

alter table public.questions add constraint question_statement_present check (btrim(statement) <> '') not valid;

-- Protect browser clients from pre-Supabase default privileges and limit the directory to operational data.
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

create view public.admin_students with (security_barrier = true) as
select u.id, p.full_name, p.college, u.created_at, u.banned_until, coalesce(u.banned_until > now(), false) as suspended,
  (select count(*) from public.enrollments e where e.student_id = u.id) as enrollments,
  (select count(*) from public.assessment_attempts a where a.student_id = u.id) as completed,
  (select round(avg(100 * a.score / nullif(a.max_score, 0)), 2)
   from public.assessment_attempts a where a.student_id = u.id) as average_percent
from auth.users u left join public.profiles p on p.id = u.id
where public.has_content_role('admin') and (u.is_anonymous is not true)
  and not exists (select 1 from public.user_roles r where r.user_id = u.id);

revoke all on public.admin_students from public, anon, authenticated;
grant select on public.admin_students to authenticated;

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  operation text not null,
  resource text not null,
  record_key jsonb not null,
  occurred_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;
create policy "Administrators read audit events" on public.admin_audit_log
  for select to authenticated using ((select public.has_content_role('admin')));

create function public.log_content_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare row_data jsonb;
begin
  if auth.uid() is null then return null; end if;
  row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.admin_audit_log(actor_id, operation, resource, record_key)
  values (auth.uid(), lower(tg_op), tg_table_name,
    jsonb_strip_nulls(jsonb_build_object('id', row_data->'id', 'question_id', row_data->'question_id',
      'batch_id', row_data->'batch_id', 'topic_id', row_data->'topic_id', 'student_id', row_data->'student_id')));
  return null;
end;
$$;
revoke all on function public.log_content_change() from public, anon, authenticated;

do $$
declare relation text;
begin
  foreach relation in array array['batches','batch_topics','topics','lessons','companies','company_roles','recruitment_stages'] loop
    execute format('revoke insert, update, delete on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update on public.%I to authenticated', relation);
    execute format('create policy admin_read on public.%I for select to authenticated using ((select public.has_content_role(''admin'')))', relation);
    execute format('create policy admin_insert on public.%I for insert to authenticated with check ((select public.has_content_role(''admin'')))', relation);
    execute format('create policy admin_update on public.%I for update to authenticated using ((select public.has_content_role(''admin''))) with check ((select public.has_content_role(''admin'')))', relation);
  end loop;
  foreach relation in array array['questions','question_options','question_answer_keys','question_test_cases','question_solutions',
      'batches','batch_topics','topics','lessons','companies','company_roles','recruitment_stages'] loop
    execute format('create trigger admin_audit after insert or update or delete on public.%I for each row execute function public.log_content_change()', relation);
  end loop;
end;
$$;

create policy admin_read on public.enrollments for select to authenticated
  using ((select public.has_content_role('admin')));
create policy admin_enroll on public.enrollments for insert to authenticated
  with check ((select public.has_content_role('admin')) and exists (
    select 1 from public.admin_students s where s.id = student_id
  ));
create policy admin_read on public.practice_attempts for select to authenticated
  using ((select public.has_content_role('admin')));
create policy admin_read on public.assessment_attempts for select to authenticated
  using ((select public.has_content_role('admin')));

create function public.audit_batch_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.has_content_role('admin') then
    insert into public.admin_audit_log(actor_id, operation, resource, record_key)
    values (auth.uid(), 'assign', 'enrollments', jsonb_build_object('student_id', new.student_id, 'batch_id', new.batch_id));
  end if;
  return null;
end;
$$;
revoke all on function public.audit_batch_assignment() from public, anon, authenticated;
create trigger admin_assignment_audit after insert on public.enrollments
for each row execute function public.audit_batch_assignment();

-- Auth bans prevent new sessions. Active sessions are checked by student policies and RPCs.
create function public.active_student()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = auth.uid()
    and (u.banned_until is null or u.banned_until <= now()));
$$;
revoke all on function public.active_student() from public, anon;
grant execute on function public.active_student() to authenticated;

create function public.admin_set_student_status(target_student uuid, suspend boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if suspend is null then raise exception 'Account status is required'; end if;
  -- Serialize with trusted writes to user_roles to keep staff accounts out of this workflow.
  lock table public.user_roles in share mode;
  update auth.users u set banned_until = case when suspend then now() + interval '100 years' end
  where u.id = target_student and u.is_anonymous is not true
    and not exists (select 1 from public.user_roles r where r.user_id = u.id);
  if not found then raise exception 'Student account unavailable'; end if;
  insert into public.admin_audit_log(actor_id, operation, resource, record_key)
  values (auth.uid(), case when suspend then 'suspend' else 'restore' end, 'student_accounts', jsonb_build_object('id', target_student));
end;
$$;
revoke all on function public.admin_set_student_status(uuid, boolean) from public, anon;
grant execute on function public.admin_set_student_status(uuid, boolean) to authenticated;

do $$
declare relation text;
begin
  foreach relation in array array['profiles','enrollments','lesson_progress','batches','batch_topics','topics','lessons','companies',
    'company_roles','recruitment_stages','practice_attempts','assessment_attempts','coding_submissions','student_topic_progress',
    'upcoming_assessments','student_activities'] loop
    execute format('create policy active_account on public.%I as restrictive for all to authenticated using ((select public.active_student())) with check ((select public.active_student()))', relation);
  end loop;
end;
$$;

create function public.admin_save_question(payload jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare question_id uuid := nullif(payload->>'id', '')::uuid;
  saved_id uuid;
  item jsonb;
  position bigint;
  status text := coalesce(payload->>'verification_status', 'draft');
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if question_id is null then
    insert into public.questions(question_type, difficulty, statement)
    values (payload->>'question_type', payload->>'difficulty', payload->>'statement') returning id into saved_id;
  else
    update public.questions q set is_published = false where q.id = question_id returning q.id into saved_id;
    if saved_id is null then raise exception 'Question unavailable'; end if;
    delete from public.question_answer_keys k where k.question_id = saved_id;
    delete from public.question_options o where o.question_id = saved_id;
    if exists (select 1 from public.question_test_cases c where c.question_id = saved_id) and payload->>'question_type' <> 'coding'
      and (not (payload ? 'test_cases') or payload->'test_cases' not in ('[]','null'))
      then raise exception 'Remove coding test cases before changing this question type'; end if;
  end if;
  update public.questions q set
    topic_id = nullif(payload->>'topic_id', '')::uuid,
    company_id = nullif(payload->>'company_id', '')::uuid,
    recruitment_stage_id = nullif(payload->>'recruitment_stage_id', '')::uuid,
    question_type = payload->>'question_type', difficulty = payload->>'difficulty',
    statement = payload->>'statement', explanation = payload->>'explanation',
    instructions = payload->>'instructions', fill_blank_template = payload->>'fill_blank_template',
    marks = coalesce((payload->>'marks')::numeric, 1),
    verification_status = status, updated_at = now()
  where q.id = saved_id;
  if exists (
    select 1 from public.questions q
    join public.recruitment_stages s on s.id = q.recruitment_stage_id
    join public.company_roles r on r.id = s.company_role_id
    where q.id = saved_id and q.company_id is distinct from r.company_id
  ) then raise exception 'Recruitment round must belong to the selected company'; end if;
  for item, position in select value, ordinality from jsonb_array_elements(coalesce(payload->'options', '[]')) with ordinality loop
    insert into public.question_options(question_id, option_key, option_text, display_order)
    values (saved_id, item->>'option_key', item->>'option_text', position);
  end loop;
  if jsonb_typeof(payload->'answer_config') = 'object' then
    insert into public.question_answer_keys(question_id, answer_config) values (saved_id, payload->'answer_config');
  end if;
  if payload ? 'test_cases' then
    delete from public.question_test_cases c where c.question_id = saved_id;
    for item, position in select value, ordinality from jsonb_array_elements(coalesce(nullif(payload->'test_cases','null'), '[]')) with ordinality loop
      insert into public.question_test_cases(question_id,input,expected_output,is_sample,display_order)
      values (saved_id,item->>'input',item->>'expected_output',coalesce((item->>'is_sample')::boolean,false),position);
    end loop;
  end if;
  if coalesce((payload->>'is_published')::boolean, false) then
    update public.questions set is_published = true where id = saved_id;
  end if;
  return saved_id;
end;
$$;

create function public.admin_import_questions(rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare item jsonb;
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if jsonb_typeof(rows) is distinct from 'array' then raise exception 'A question array is required'; end if;
  if jsonb_array_length(rows) not between 1 and 200 then raise exception 'Import 1 to 200 questions per file'; end if;
  lock table public.questions in share row exclusive mode;
  for item in select value from jsonb_array_elements(rows) loop
    if exists (select 1 from public.questions q where lower(btrim(q.statement)) = lower(btrim(item->>'statement'))
        and q.topic_id is not distinct from nullif(item->>'topic_id', '')::uuid)
      then raise exception 'Duplicate question in the selected topic'; end if;
    perform public.admin_save_question(item - 'id');
  end loop;
  return jsonb_array_length(rows);
end;
$$;

revoke all on function public.admin_save_question(jsonb), public.admin_import_questions(jsonb) from public, anon;
grant execute on function public.admin_save_question(jsonb), public.admin_import_questions(jsonb) to authenticated;

create function public.admin_preview_question_import(rows jsonb)
returns integer[] language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if jsonb_typeof(rows) is distinct from 'array' then raise exception 'A question array is required'; end if;
  if jsonb_array_length(rows) not between 1 and 200 then raise exception 'Preview 1 to 200 questions per file'; end if;
  return array(
    select ordinality::integer + 1
    from jsonb_array_elements(rows) with ordinality as item(value, ordinality)
    where exists (select 1 from public.questions q
      where lower(btrim(q.statement)) = lower(btrim(item.value->>'statement'))
        and q.topic_id is not distinct from nullif(item.value->>'topic_id', '')::uuid)
    order by ordinality
  );
end;
$$;
revoke all on function public.admin_preview_question_import(jsonb) from public, anon;
grant execute on function public.admin_preview_question_import(jsonb) to authenticated;
