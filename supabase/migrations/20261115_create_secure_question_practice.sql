-- Phase 5A: secure question practice. This migration is intentionally not executed by the app.

alter table public.questions add column if not exists is_published boolean not null default false;
alter table public.questions add column if not exists instructions text;
alter table public.questions add column if not exists fill_blank_template text;
alter table public.questions add column if not exists estimated_minutes integer check (estimated_minutes > 0);
alter table public.questions add column if not exists explanation_reveal_policy text not null default 'after_submission';
alter table public.questions add column if not exists solution_reveal_policy text not null default 'after_submission';
alter table public.questions add column if not exists updated_at timestamptz not null default now();

alter table public.questions drop constraint if exists questions_question_type_check;
alter table public.questions add constraint questions_question_type_check check (question_type in ('mcq', 'multiple_select', 'numerical', 'fill_in_blank', 'coding', 'essay', 'email', 'reading_comprehension'));
alter table public.questions add constraint questions_explanation_reveal_policy_check check (explanation_reveal_policy in ('after_submission', 'after_correct', 'after_manual_review', 'after_execution_complete', 'never'));
alter table public.questions add constraint questions_solution_reveal_policy_check check (solution_reveal_policy in ('after_submission', 'after_correct', 'after_manual_review', 'after_execution_complete', 'never'));

create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'content_editor', 'content_reviewer')),
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now()
);

create table public.question_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  option_key text not null check (length(trim(option_key)) > 0),
  option_text text not null check (length(trim(option_text)) > 0),
  display_order smallint not null check (display_order > 0),
  created_at timestamptz not null default now(),
  unique (question_id, option_key),
  unique (question_id, display_order)
);

create table public.question_answer_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  answer_config jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(answer_config) = 'object')
);

create table public.question_test_cases (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  input text,
  expected_output text,
  is_sample boolean not null default false,
  display_order smallint not null check (display_order > 0),
  created_at timestamptz not null default now(),
  unique (question_id, display_order)
);

create table public.question_solutions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  language text,
  solution_content text not null check (length(trim(solution_content)) > 0),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index question_solutions_language_unique on public.question_solutions(question_id, language) where language is not null;
create unique index question_solutions_general_unique on public.question_solutions(question_id) where language is null;

create table public.practice_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete restrict,
  topic_id uuid not null references public.topics(id) on delete restrict,
  question_id uuid not null references public.questions(id) on delete restrict,
  response jsonb,
  status text not null check (status in ('in_progress', 'submitted', 'pending_review', 'reviewed', 'execution_pending', 'execution_complete')),
  is_correct boolean,
  score numeric(5,2) check (score between 0 and 100),
  feedback text,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  validated_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_feedback text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status <> 'in_progress') or (submitted_at is null and is_correct is null and score is null and validated_at is null and reviewed_at is null and reviewed_by is null)),
  check ((status <> 'submitted') or (submitted_at is not null and is_correct is not null and score is not null and validated_at is not null)),
  check ((status <> 'pending_review') or (submitted_at is not null and is_correct is null and score is null and validated_at is null and reviewed_at is null and reviewed_by is null)),
  check ((status <> 'reviewed') or (submitted_at is not null and reviewed_at is not null and reviewed_by is not null)),
  check ((status <> 'execution_pending') or (submitted_at is not null and is_correct is null and score is null and validated_at is null)),
  check ((status <> 'execution_complete') or (submitted_at is not null and validated_at is not null))
);

create index practice_attempts_student_question_submitted_idx on public.practice_attempts(student_id, question_id, submitted_at desc);
create index practice_attempts_student_topic_submitted_idx on public.practice_attempts(student_id, topic_id, submitted_at desc);
create index practice_attempts_question_submitted_idx on public.practice_attempts(question_id, submitted_at desc);
create index question_options_question_id_idx on public.question_options(question_id);
create index question_test_cases_question_id_idx on public.question_test_cases(question_id);

alter table public.questions enable row level security;
alter table public.user_roles enable row level security;
alter table public.question_options enable row level security;
alter table public.question_answer_keys enable row level security;
alter table public.question_test_cases enable row level security;
alter table public.question_solutions enable row level security;
alter table public.practice_attempts enable row level security;

-- Trusted role helper. Bootstrap role assignment only through trusted SQL or server infrastructure.
create or replace function public.has_content_role(required_role text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid()
      and (ur.role = 'admin' or ur.role = required_role)
  );
$$;
revoke execute on function public.has_content_role(text) from public, anon;
grant execute on function public.has_content_role(text) to authenticated;

-- Validates protected answer_config without exposing it to students.
create or replace function public.validate_question_answer_config(target_question_id uuid, target_config jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q_type text; option_count integer; supplied_count integer; numeric_text text; tolerance_text text;
begin
  select q.question_type into q_type from public.questions q where q.id = target_question_id;
  if q_type is null then raise exception 'Question does not exist'; end if;
  if jsonb_typeof(target_config) <> 'object' then raise exception 'answer_config must be an object'; end if;
  if q_type in ('essay', 'email', 'reading_comprehension', 'coding') then raise exception 'Question type % cannot have an automatic answer key', q_type; end if;
  if q_type = 'mcq' then
    if (select count(*) from jsonb_object_keys(target_config)) <> 1 or jsonb_typeof(target_config->'option_key') <> 'string' or length(trim(target_config->>'option_key')) = 0 then raise exception 'MCQ requires exactly one option_key'; end if;
    select count(*) into option_count from public.question_options o where o.question_id = target_question_id and o.option_key = target_config->>'option_key';
    if option_count <> 1 then raise exception 'MCQ answer key references an invalid option'; end if;
  elsif q_type = 'multiple_select' then
    if (select count(*) from jsonb_object_keys(target_config)) <> 1 or jsonb_typeof(target_config->'option_keys') <> 'array' or jsonb_array_length(target_config->'option_keys') = 0 then raise exception 'Multiple select requires a non-empty option_keys array'; end if;
    if exists (select 1 from jsonb_array_elements(target_config->'option_keys') v where jsonb_typeof(v.value) <> 'string') then raise exception 'Multiple select option_keys must be strings'; end if;
    select count(*) into supplied_count from (select distinct value from jsonb_array_elements_text(target_config->'option_keys')) valueset;
    if supplied_count <> jsonb_array_length(target_config->'option_keys') then raise exception 'Multiple select option_keys must be unique'; end if;
    select count(*) into option_count from public.question_options o where o.question_id = target_question_id and o.option_key in (select value from jsonb_array_elements_text(target_config->'option_keys'));
    if option_count <> supplied_count then raise exception 'Multiple select answer key references an invalid option'; end if;
  elsif q_type = 'numerical' then
    numeric_text := target_config->>'answer'; tolerance_text := target_config->>'tolerance';
    if (select count(*) from jsonb_object_keys(target_config)) <> 2 or jsonb_typeof(target_config->'answer') <> 'number' or jsonb_typeof(target_config->'tolerance') <> 'number' or numeric_text !~ '^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$' or tolerance_text !~ '^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$' then raise exception 'Numerical answer and tolerance must be finite numeric values'; end if;
    if tolerance_text::numeric < 0 then raise exception 'Numerical tolerance must be non-negative'; end if;
  elsif q_type = 'fill_in_blank' then
    if (select count(*) from jsonb_object_keys(target_config)) <> 2 or jsonb_typeof(target_config->'accepted_values') <> 'array' or jsonb_array_length(target_config->'accepted_values') = 0 or jsonb_typeof(target_config->'case_sensitive') <> 'boolean' then raise exception 'Fill-in-the-blank requires non-empty accepted_values and case_sensitive'; end if;
    if exists (select 1 from jsonb_array_elements(target_config->'accepted_values') v where jsonb_typeof(v.value) <> 'string') then raise exception 'Accepted fill-in-the-blank values must be strings'; end if;
    if exists (select 1 from jsonb_array_elements_text(target_config->'accepted_values') v where length(trim(v.value)) = 0) then raise exception 'Accepted fill-in-the-blank values cannot be empty'; end if;
  else raise exception 'Unsupported automatically validated question type: %', q_type;
  end if;
end;
$$;
revoke execute on function public.validate_question_answer_config(uuid, jsonb) from public, anon, authenticated;

create or replace function public.ensure_publishable_question(target_question_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.questions%rowtype; key_config jsonb;
begin
  select * into q from public.questions where id = target_question_id;
  if q.is_published then
    if q.verification_status <> 'verified' or q.topic_id is null then raise exception 'Published questions must be verified and linked to a topic'; end if;
    if not exists (select 1 from public.topics t where t.id = q.topic_id and t.is_published) then raise exception 'Published question requires a published topic'; end if;
    if q.question_type in ('mcq', 'multiple_select', 'numerical', 'fill_in_blank') then
      select answer_config into key_config from public.question_answer_keys where question_id = q.id;
      if key_config is null then raise exception 'Published automatic question requires an answer key'; end if;
      perform public.validate_question_answer_config(q.id, key_config);
    elsif exists (select 1 from public.question_answer_keys k where k.question_id = q.id) then raise exception 'Question type % must not have an answer key', q.question_type;
    end if;
  end if;
end;
$$;
revoke execute on function public.ensure_publishable_question(uuid) from public, anon, authenticated;

create or replace function public.question_config_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_question_id uuid;
begin
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    if tg_op = 'UPDATE' and new.question_id <> old.question_id then
      raise exception 'An answer key cannot be moved to another question';
    end if;
    target_question_id := new.question_id;
    perform public.validate_question_answer_config(new.question_id, new.answer_config);
  elsif tg_op = 'DELETE' then
    target_question_id := old.question_id;
  else
    raise exception 'Unsupported answer-key trigger operation: %', tg_op;
  end if;

  if exists (select 1 from public.questions q where q.id = target_question_id and q.is_published) then
    perform public.ensure_publishable_question(target_question_id);
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger question_answer_keys_guard after insert or update or delete on public.question_answer_keys for each row execute function public.question_config_guard();

create or replace function public.question_publish_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.ensure_publishable_question(new.id);
  return new;
end;
$$;
create trigger questions_publish_guard after insert or update of is_published, verification_status, topic_id, question_type on public.questions for each row execute function public.question_publish_guard();

create or replace function public.question_option_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_question_id uuid; target_question_type text;
begin
  if tg_op = 'INSERT' then
    target_question_id := new.question_id;
  elsif tg_op = 'UPDATE' then
    if new.question_id <> old.question_id then
      raise exception 'An option cannot be moved to another question';
    end if;
    target_question_id := new.question_id;
  elsif tg_op = 'DELETE' then
    target_question_id := old.question_id;
  else
    raise exception 'Unsupported question option trigger operation: %', tg_op;
  end if;

  select q.question_type into target_question_type from public.questions q where q.id = target_question_id;
  if target_question_type not in ('mcq', 'multiple_select') then
    raise exception 'Options are only valid for MCQ and multiple-select questions';
  end if;
  if exists (select 1 from public.questions q where q.id = target_question_id and q.is_published) then perform public.ensure_publishable_question(target_question_id); end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger question_options_guard after insert or update or delete on public.question_options for each row execute function public.question_option_guard();

create or replace function public.question_test_case_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_question_type text;
begin
  if tg_op = 'UPDATE' and new.question_id <> old.question_id then
    raise exception 'A test case cannot be moved to another question';
  end if;
  select q.question_type into target_question_type from public.questions q where q.id = new.question_id;
  if target_question_type <> 'coding' then
    raise exception 'Test cases are only valid for coding questions';
  end if;
  return new;
end;
$$;
create trigger question_test_cases_guard before insert or update on public.question_test_cases for each row execute function public.question_test_case_guard();

-- Student-safe read RPC. Explanation, answer keys, solutions and hidden cases are intentionally absent.
create or replace function public.get_practice_questions(target_batch_id uuid, target_topic_id uuid)
returns table (id uuid, question_type text, difficulty text, statement text, instructions text, fill_blank_template text, estimated_minutes integer, options jsonb, sample_test_cases jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.enrollments e join public.batches b on b.id = e.batch_id where e.student_id = auth.uid() and e.batch_id = target_batch_id and b.is_published) then raise exception 'Enrollment in the published batch is required'; end if;
  if not exists (select 1 from public.batch_topics bt join public.topics t on t.id = bt.topic_id where bt.batch_id = target_batch_id and bt.topic_id = target_topic_id and t.is_published) then raise exception 'Published topic is not part of this batch'; end if;
  return query select q.id, q.question_type, q.difficulty, q.statement, q.instructions, q.fill_blank_template, q.estimated_minutes,
    coalesce((select jsonb_agg(jsonb_build_object('key', o.option_key, 'text', o.option_text, 'order', o.display_order) order by o.display_order) from public.question_options o where o.question_id = q.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('input', tc.input, 'expected_output', tc.expected_output, 'order', tc.display_order) order by tc.display_order) from public.question_test_cases tc where tc.question_id = q.id and tc.is_sample), '[]'::jsonb)
  from public.questions q where q.topic_id = target_topic_id and q.verification_status = 'verified' and q.is_published;
end;
$$;

create or replace function public.submit_practice_answer(target_batch_id uuid, target_topic_id uuid, target_question_id uuid, submitted_response jsonb)
returns table (attempt_id uuid, status text, is_correct boolean, score numeric, submitted_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.questions%rowtype; answer jsonb; answer_text text; tolerance numeric; response_text text; correct boolean; result_id uuid; result_status text; result_score numeric;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select qrow.* into q from public.questions qrow join public.topics t on t.id = qrow.topic_id join public.batch_topics bt on bt.topic_id = t.id join public.batches b on b.id = bt.batch_id join public.enrollments e on e.batch_id = b.id where qrow.id = target_question_id and qrow.topic_id = target_topic_id and bt.batch_id = target_batch_id and qrow.is_published and qrow.verification_status = 'verified' and t.is_published and b.is_published and e.student_id = auth.uid();
  if q.id is null then raise exception 'Question is unavailable for this enrolled batch and topic'; end if;
  if q.question_type in ('essay', 'email', 'reading_comprehension') then
    insert into public.practice_attempts (student_id, batch_id, topic_id, question_id, response, status, submitted_at) values (auth.uid(), target_batch_id, target_topic_id, target_question_id, submitted_response, 'pending_review', now()) returning id into result_id;
    return query select result_id, 'pending_review'::text, null::boolean, null::numeric, now(); return;
  elsif q.question_type = 'coding' then
    insert into public.practice_attempts (student_id, batch_id, topic_id, question_id, response, status, submitted_at) values (auth.uid(), target_batch_id, target_topic_id, target_question_id, submitted_response, 'execution_pending', now()) returning id into result_id;
    return query select result_id, 'execution_pending'::text, null::boolean, null::numeric, now(); return;
  end if;
  select answer_config into answer from public.question_answer_keys where question_id = q.id;
  if answer is null then raise exception 'Question validation configuration is unavailable'; end if;
  if q.question_type = 'mcq' then
    if jsonb_typeof(submitted_response->'option_key') <> 'string' then raise exception 'MCQ response requires option_key'; end if;
    response_text := submitted_response->>'option_key';
    if not exists (select 1 from public.question_options o where o.question_id = q.id and o.option_key = response_text) then raise exception 'Invalid option_key'; end if;
    correct := response_text = answer->>'option_key';
  elsif q.question_type = 'multiple_select' then
    if jsonb_typeof(submitted_response->'option_keys') <> 'array' or jsonb_array_length(submitted_response->'option_keys') = 0 then raise exception 'Multiple select response requires option_keys'; end if;
    if exists (select 1 from jsonb_array_elements(submitted_response->'option_keys') v where jsonb_typeof(v.value) <> 'string') then raise exception 'Multiple select option_keys must be strings'; end if;
    if (select count(*) from (select distinct value from jsonb_array_elements_text(submitted_response->'option_keys')) submitted_values) <> jsonb_array_length(submitted_response->'option_keys') then raise exception 'Multiple select option_keys must be unique'; end if;
    if exists (select 1 from jsonb_array_elements_text(submitted_response->'option_keys') v where not exists (select 1 from public.question_options o where o.question_id = q.id and o.option_key = v.value)) then raise exception 'Invalid option_key'; end if;
    correct := (select array_agg(distinct v.value order by v.value) from jsonb_array_elements_text(submitted_response->'option_keys') v) = (select array_agg(v.value order by v.value) from jsonb_array_elements_text(answer->'option_keys') v);
  elsif q.question_type = 'numerical' then
    response_text := submitted_response->>'value'; answer_text := answer->>'answer';
    if jsonb_typeof(submitted_response->'value') <> 'number' or response_text !~ '^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$' then raise exception 'Numerical response must be finite'; end if;
    tolerance := (answer->>'tolerance')::numeric; correct := abs(response_text::numeric - answer_text::numeric) <= tolerance;
  elsif q.question_type = 'fill_in_blank' then
    if jsonb_typeof(submitted_response->'value') <> 'string' then raise exception 'Fill-in-the-blank response requires value'; end if;
    response_text := trim(submitted_response->>'value');
    correct := exists (select 1 from jsonb_array_elements_text(answer->'accepted_values') v where case when (answer->>'case_sensitive')::boolean then response_text = trim(v.value) else lower(response_text) = lower(trim(v.value)) end);
  else raise exception 'Unsupported automatic question type';
  end if;
  result_status := 'submitted'; result_score := case when correct then 100 else 0 end;
  insert into public.practice_attempts (student_id, batch_id, topic_id, question_id, response, status, is_correct, score, submitted_at, validated_at) values (auth.uid(), target_batch_id, target_topic_id, target_question_id, submitted_response, result_status, correct, result_score, now(), now()) returning id into result_id;
  return query select result_id, result_status, correct, result_score, now();
end;
$$;

create or replace function public.review_practice_attempt(target_attempt_id uuid, reviewed_correct boolean, reviewed_score numeric, reviewer_feedback text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare attempt public.practice_attempts%rowtype; q_type text;
begin
  if auth.uid() is null or not public.has_content_role('content_reviewer') then raise exception 'Content reviewer authorization required'; end if;
  select pa.* into attempt from public.practice_attempts pa where pa.id = target_attempt_id;
  if attempt.id is null then raise exception 'Attempt is not eligible for manual review'; end if;
  select q.question_type into q_type from public.questions q where q.id = attempt.question_id;
  if attempt.status <> 'pending_review' or q_type not in ('essay', 'email', 'reading_comprehension') then raise exception 'Attempt is not eligible for manual review'; end if;
  if reviewed_correct is null then raise exception 'Manual review correctness must be provided'; end if;
  if reviewed_score is null or reviewed_score < 0 or reviewed_score > 100 then raise exception 'Review score must be between 0 and 100'; end if;
  update public.practice_attempts set status = 'reviewed', is_correct = reviewed_correct, score = reviewed_score, reviewed_at = now(), reviewed_by = auth.uid(), review_feedback = reviewer_feedback, updated_at = now() where id = target_attempt_id;
end;
$$;

create or replace function public.get_practice_review(target_attempt_id uuid)
returns table (attempt_id uuid, status text, is_correct boolean, score numeric, feedback text, review_feedback text, explanation text, solutions jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
declare attempt public.practice_attempts%rowtype; q public.questions%rowtype; explanation_allowed boolean := false; solution_allowed boolean := false; coding_ready boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into attempt from public.practice_attempts where id = target_attempt_id and student_id = auth.uid();
  if attempt.id is null then raise exception 'Attempt not found'; end if;
  select qrow.* into q
  from public.questions qrow
  join public.topics t on t.id = qrow.topic_id
  join public.batch_topics bt on bt.topic_id = t.id
  join public.batches b on b.id = bt.batch_id
  where qrow.id = attempt.question_id
    and qrow.topic_id = attempt.topic_id
    and bt.batch_id = attempt.batch_id
    and qrow.is_published
    and qrow.verification_status = 'verified'
    and t.is_published
    and b.is_published;
  if q.id is null then raise exception 'Question is no longer available'; end if;
  coding_ready := q.question_type <> 'coding' or attempt.status = 'execution_complete';
  explanation_allowed := coding_ready and ((q.explanation_reveal_policy = 'after_submission' and attempt.status in ('submitted', 'pending_review', 'reviewed', 'execution_complete')) or (q.explanation_reveal_policy = 'after_correct' and attempt.is_correct) or (q.explanation_reveal_policy = 'after_manual_review' and attempt.status = 'reviewed') or (q.explanation_reveal_policy = 'after_execution_complete' and attempt.status = 'execution_complete'));
  solution_allowed := coding_ready and ((q.solution_reveal_policy = 'after_submission' and attempt.status in ('submitted', 'pending_review', 'reviewed', 'execution_complete')) or (q.solution_reveal_policy = 'after_correct' and attempt.is_correct) or (q.solution_reveal_policy = 'after_manual_review' and attempt.status = 'reviewed') or (q.solution_reveal_policy = 'after_execution_complete' and attempt.status = 'execution_complete'));
  return query select attempt.id, attempt.status, attempt.is_correct, attempt.score, attempt.feedback, attempt.review_feedback, case when explanation_allowed then q.explanation else null end, case when solution_allowed then coalesce((select jsonb_agg(jsonb_build_object('language', s.language, 'content', s.solution_content) order by s.language nulls first) from public.question_solutions s where s.question_id = q.id and s.is_published), '[]'::jsonb) else '[]'::jsonb end;
end;
$$;

-- Remove every legacy question policy. RLS policies combine permissively, so retaining an
-- unknown student SELECT policy could disclose questions.explanation through direct REST.
do $$
declare existing_policy_name text;
begin
  for existing_policy_name in
    select p.policyname
    from pg_catalog.pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'questions'
  loop
    execute format('drop policy if exists %I on public.questions', existing_policy_name);
  end loop;
end;
$$;

-- Student direct access is denied; only own attempts can be read. Content roles manage protected content.
revoke all on table public.user_roles, public.questions, public.question_options, public.question_answer_keys, public.question_test_cases, public.question_solutions, public.practice_attempts from public, anon, authenticated;
grant select, insert, update, delete on table public.questions, public.question_options, public.question_answer_keys, public.question_test_cases, public.question_solutions to authenticated;
grant select on table public.practice_attempts to authenticated;
grant execute on function public.get_practice_questions(uuid, uuid), public.submit_practice_answer(uuid, uuid, uuid, jsonb), public.get_practice_review(uuid) to authenticated;
revoke execute on function public.review_practice_attempt(uuid, boolean, numeric, text) from public, anon, authenticated;
grant execute on function public.review_practice_attempt(uuid, boolean, numeric, text) to authenticated;

create policy "Students read own practice attempts" on public.practice_attempts for select to authenticated using ((select auth.uid()) = student_id);
create policy "Content roles manage questions" on public.questions for all to authenticated using (public.has_content_role('content_editor')) with check (public.has_content_role('content_editor'));
create policy "Content roles manage options" on public.question_options for all to authenticated using (public.has_content_role('content_editor')) with check (public.has_content_role('content_editor'));
create policy "Content roles manage answer keys" on public.question_answer_keys for all to authenticated using (public.has_content_role('content_editor')) with check (public.has_content_role('content_editor'));
create policy "Content roles manage test cases" on public.question_test_cases for all to authenticated using (public.has_content_role('content_editor')) with check (public.has_content_role('content_editor'));
create policy "Content roles manage solutions" on public.question_solutions for all to authenticated using (public.has_content_role('content_editor')) with check (public.has_content_role('content_editor'));

revoke execute on function public.question_config_guard(), public.question_publish_guard(), public.question_option_guard(), public.question_test_case_guard() from public, anon, authenticated;
revoke execute on function public.get_practice_questions(uuid, uuid), public.submit_practice_answer(uuid, uuid, uuid, jsonb), public.get_practice_review(uuid) from public, anon;
