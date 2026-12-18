create table public.mock_assessments (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  company_id uuid references public.companies(id),
  batch_id uuid references public.batches(id),
  duration_minutes integer not null check (duration_minutes between 1 and 480),
  starts_at timestamptz,
  ends_at timestamptz,
  negative_marks numeric(7,2) not null default 0 check (negative_marks >= 0),
  sections jsonb not null default '[]' check (jsonb_typeof(sections) = 'array'),
  is_published boolean not null default false,
  check (starts_at is null or ends_at is null or starts_at < ends_at)
);

create table public.mock_attempt_sessions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.mock_assessments(id),
  student_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  questions jsonb not null,
  negative_marks numeric(7,2) not null,
  deadline timestamptz not null,
  answers jsonb not null default '{}',
  result_id uuid references public.assessment_attempts(id) on delete cascade,
  unique (student_id, assessment_id)
);
alter table public.mock_assessments enable row level security;
alter table public.mock_attempt_sessions enable row level security;
revoke all on public.mock_assessments, public.mock_attempt_sessions from public, anon, authenticated;
grant select, insert, update on public.mock_assessments to authenticated;

create policy admin_manage on public.mock_assessments for all to authenticated
  using ((select public.has_content_role('admin'))) with check ((select public.has_content_role('admin')));
create policy student_assessments on public.mock_assessments for select to authenticated
  using ((select public.active_student()) and is_published and
    (batch_id is null or exists (
      select 1 from public.enrollments e join public.batches b on b.id = e.batch_id
      where e.batch_id = mock_assessments.batch_id and e.student_id = (select auth.uid()) and b.is_published
    )));

create trigger admin_audit after insert or update on public.mock_assessments
for each row execute function public.log_content_change();

create function public.mock_question_snapshot(definition jsonb, penalty numeric)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare section jsonb;
  ref jsonb;
  q record;
  snapshot jsonb := '[]';
  seen uuid[] := '{}';
begin
  if jsonb_typeof(definition) is distinct from 'array' then raise exception 'Sections must be an array'; end if;
  if jsonb_array_length(definition) not between 1 and 20
    then raise exception 'Supply 1 to 20 sections'; end if;
  for section in select value from jsonb_array_elements(definition) loop
    if nullif(btrim(section->>'title'), '') is null or jsonb_typeof(section->'question_ids') is distinct from 'array'
      then raise exception 'Each section needs a title and a question ID array'; end if;
    if jsonb_array_length(section->'question_ids') = 0 then raise exception 'Each section needs at least one question'; end if;
    for ref in select value from jsonb_array_elements(section->'question_ids') loop
      select questions.id, questions.statement, questions.marks, keys.answer_config into q
      from public.questions
      join public.question_answer_keys keys on keys.question_id = questions.id
      where questions.id = (ref #>> '{}')::uuid and questions.question_type = 'mcq'
        and questions.verification_status = 'verified';
      if not found then raise exception 'Assessment questions must be verified MCQs with an answer key'; end if;
      if penalty > q.marks then raise exception 'Negative marks cannot exceed a question’s marks'; end if;
      if q.id = any(seen) or cardinality(seen) >= 100 then raise exception 'Use at most 100 distinct questions'; end if;
      seen := array_append(seen, q.id);
      snapshot := snapshot || jsonb_build_array(jsonb_build_object(
        'id', q.id, 'section', section->>'title', 'statement', q.statement, 'marks', q.marks,
        'answer', q.answer_config->>'option_key', 'options', (
          select jsonb_agg(jsonb_build_object('key', o.option_key, 'text', o.option_text) order by o.display_order)
          from public.question_options o where o.question_id = q.id
        )));
    end loop;
  end loop;
  if (select sum((value->>'marks')::numeric) from jsonb_array_elements(snapshot)) > 99999.99
    then raise exception 'Assessment total exceeds the allowed score range'; end if;
  return snapshot;
end;
$$;
revoke all on function public.mock_question_snapshot(jsonb, numeric) from public, anon, authenticated;

-- Publish a frozen question set. Later edits to the source questions cannot change published scoring.
create table public.mock_assessment_versions (
  assessment_id uuid primary key references public.mock_assessments(id),
  questions jsonb not null
);
alter table public.mock_assessment_versions enable row level security;
revoke all on public.mock_assessment_versions from public, anon, authenticated;

create function public.publish_mock_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_published then
    insert into public.mock_assessment_versions(assessment_id, questions)
      values (new.id, public.mock_question_snapshot(new.sections, new.negative_marks))
      on conflict (assessment_id) do update set questions = excluded.questions;
  end if;
  return null;
end;
$$;
revoke all on function public.publish_mock_snapshot() from public, anon, authenticated;
create trigger publish_mock_snapshot after insert or update on public.mock_assessments
for each row execute function public.publish_mock_snapshot();

create function public.start_mock_assessment(target_assessment uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare assessment public.mock_assessments;
  attempt public.mock_attempt_sessions;
  safe_questions jsonb;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
    where student_id = auth.uid() and assessment_id = target_assessment;
  if not found then
    select * into assessment from public.mock_assessments a
    where a.id = target_assessment and a.is_published
      and (a.starts_at is null or a.starts_at <= statement_timestamp())
      and (a.ends_at is null or a.ends_at > statement_timestamp())
      and (a.batch_id is null or exists (
        select 1 from public.enrollments e join public.batches b on b.id = e.batch_id
        where e.student_id = auth.uid() and e.batch_id = a.batch_id and b.is_published
      )) for share;
    if not found then raise exception 'Assessment is unavailable'; end if;
    insert into public.mock_attempt_sessions(assessment_id, student_id, title, questions, negative_marks, deadline)
    select assessment.id, auth.uid(), assessment.title, v.questions, assessment.negative_marks,
      least(assessment.ends_at, statement_timestamp() + make_interval(mins => assessment.duration_minutes))
    from public.mock_assessment_versions v where v.assessment_id = assessment.id
    on conflict (student_id, assessment_id) do nothing;
    select * into strict attempt from public.mock_attempt_sessions
      where student_id = auth.uid() and assessment_id = target_assessment;
  end if;
  select jsonb_agg(value - 'answer' order by ordinality) into safe_questions
    from jsonb_array_elements(attempt.questions) with ordinality;
  return jsonb_build_object('id', attempt.id, 'title', attempt.title, 'questions', safe_questions,
    'deadline', attempt.deadline, 'answers', attempt.answers,
    'result', (select jsonb_build_object('score', score, 'max_score', max_score)
      from public.assessment_attempts where id = attempt.result_id));
end;
$$;

create function public.validate_mock_responses(questions jsonb, responses jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(responses) is distinct from 'object' or octet_length(responses::text) > 65536
    then raise exception 'Invalid assessment answers'; end if;
  if exists (
    select 1 from jsonb_each(responses) r
    where jsonb_typeof(r.value) <> 'string' or not exists (
      select 1 from jsonb_array_elements(questions) q
      cross join lateral jsonb_array_elements(q->'options') o
      where q->>'id' = r.key and o->>'key' = (r.value #>> '{}')
    )
  ) then raise exception 'Invalid assessment option or question'; end if;
end;
$$;
revoke all on function public.validate_mock_responses(jsonb, jsonb) from public, anon, authenticated;

create function public.save_mock_response(target_attempt uuid, target_question uuid, selected_option text)
returns void language plpgsql security definer set search_path = '' as $$
declare attempt public.mock_attempt_sessions;
  draft jsonb := jsonb_build_object(target_question::text, selected_option);
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
    where id = target_attempt and student_id = auth.uid() for update;
  if not found or attempt.result_id is not null then raise exception 'Attempt is unavailable'; end if;
  if statement_timestamp() >= attempt.deadline then raise exception 'Time expired before this answer was saved'; end if;
  perform public.validate_mock_responses(attempt.questions, draft);
  update public.mock_attempt_sessions set answers = answers || draft where id = attempt.id;
end;
$$;
revoke all on function public.save_mock_response(uuid, uuid, text) from public, anon;
grant execute on function public.save_mock_response(uuid, uuid, text) to authenticated;

create function public.submit_mock_assessment(target_attempt uuid, responses jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare attempt public.mock_attempt_sessions;
  result public.assessment_attempts;
  item jsonb;
  answer text;
  current_score numeric := 0;
  max_points numeric := 0;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
    where id = target_attempt and student_id = auth.uid() for update;
  if not found then raise exception 'Attempt is unavailable'; end if;
  if attempt.result_id is null then
    if statement_timestamp() >= attempt.deadline then
      responses := attempt.answers;
    else
      perform public.validate_mock_responses(attempt.questions, responses);
    end if;

    for item in select value from jsonb_array_elements(attempt.questions) loop
      max_points := max_points + (item->>'marks')::numeric;
      answer := responses->>(item->>'id');
      if answer is not null then
        if not exists (select 1 from jsonb_array_elements(item->'options') o where o->>'key' = answer)
          then raise exception 'Invalid assessment option'; end if;
        current_score := current_score + case when answer = item->>'answer' then (item->>'marks')::numeric else -attempt.negative_marks end;
      end if;
    end loop;
    insert into public.assessment_attempts(student_id, assessment_title, score, max_score)
    values (auth.uid(), attempt.title, greatest(0, current_score), max_points) returning * into result;
    update public.mock_attempt_sessions set result_id = result.id, answers = responses where id = target_attempt;
  else
    select * into result from public.assessment_attempts where id = attempt.result_id;
  end if;
  return jsonb_build_object('score', result.score, 'max_score', result.max_score);
end;
$$;
revoke all on function public.start_mock_assessment(uuid), public.submit_mock_assessment(uuid, jsonb) from public, anon;
grant execute on function public.start_mock_assessment(uuid), public.submit_mock_assessment(uuid, jsonb) to authenticated;

create function public.admin_overview()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'Registered students', (select count(*) from public.admin_students),
    'Active assessments', (select count(*) from public.mock_assessments where is_published and
      (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())),
    'Questions', (select count(*) from public.questions),
    'Companies', (select count(*) from public.companies),
    'Completed attempts', (select count(*) from public.assessment_attempts),
    'Started mock sessions', (select count(*) from public.mock_attempt_sessions),
    'Mock session completion (%)', (select round(100 * count(result_id)::numeric / nullif(count(*),0), 2) from public.mock_attempt_sessions),
    'Average score (%)', (select round(avg(100 * score / nullif(max_score, 0)), 2) from public.assessment_attempts)
  );
end;
$$;
alter function public.admin_overview() security definer;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

create view public.admin_mock_results with (security_barrier = true) as
select a.id, a.assessment_id, a.student_id, a.title, r.score, r.max_score, r.completed_at
from public.mock_attempt_sessions a join public.assessment_attempts r on r.id = a.result_id
where public.has_content_role('admin');
revoke all on public.admin_mock_results from public, anon, authenticated;
grant select on public.admin_mock_results to authenticated;
