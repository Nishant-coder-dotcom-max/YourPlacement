-- Preserve existing assessments, attempt snapshots, and scores.
alter table public.mock_assessments
  add column description text not null default '',
  add column archived_at timestamptz,
  add constraint archived_mock_is_unpublished check (archived_at is null or not is_published);

create or replace function public.validate_question_answer_config(target_question_id uuid, target_config jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q_type text; option_count integer; supplied_count integer; numeric_text text; tolerance_text text;
begin
  select q.question_type into q_type from public.questions q where q.id = target_question_id;
  if q_type is null then raise exception 'Question does not exist'; end if;
  if jsonb_typeof(target_config) <> 'object' then raise exception 'answer_config must be an object'; end if;
  if q_type in ('essay', 'email', 'coding') then raise exception 'Question type % cannot have an automatic answer key', q_type; end if;
  if q_type = 'mcq' or (q_type = 'reading_comprehension' and target_config ? 'option_key') then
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
  elsif q_type in ('fill_in_blank', 'reading_comprehension') then
    if (select count(*) from jsonb_object_keys(target_config)) <> 2 or jsonb_typeof(target_config->'accepted_values') <> 'array' or jsonb_array_length(target_config->'accepted_values') = 0 or jsonb_typeof(target_config->'case_sensitive') <> 'boolean' then raise exception 'Fill-in-the-blank requires non-empty accepted_values and case_sensitive'; end if;
    if exists (select 1 from jsonb_array_elements(target_config->'accepted_values') v where jsonb_typeof(v.value) <> 'string') then raise exception 'Accepted fill-in-the-blank values must be strings'; end if;
    if exists (select 1 from jsonb_array_elements_text(target_config->'accepted_values') v where length(trim(v.value)) = 0) then raise exception 'Accepted fill-in-the-blank values cannot be empty'; end if;
  else raise exception 'Unsupported automatically validated question type: %', q_type;
  end if;
end;
$$;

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
    elsif q.question_type = 'reading_comprehension' then
      select answer_config into key_config from public.question_answer_keys where question_id = q.id;
      if key_config is not null then perform public.validate_question_answer_config(q.id, key_config); end if;
    elsif exists (select 1 from public.question_answer_keys k where k.question_id = q.id) then raise exception 'Question type % must not have an answer key', q.question_type;
    end if;
  end if;
end;
$$;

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
  if target_question_type not in ('mcq', 'multiple_select', 'reading_comprehension') then
    raise exception 'Options require a choice or reading comprehension question';
  end if;
  if exists (select 1 from public.questions q where q.id = target_question_id and q.is_published) then perform public.ensure_publishable_question(target_question_id); end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.mock_question_snapshot(definition jsonb, penalty numeric)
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
      select questions.*, keys.answer_config into q
      from public.questions
      left join public.question_answer_keys keys on keys.question_id = questions.id
      where questions.id = (ref #>> '{}')::uuid
        and questions.verification_status = 'verified' and questions.is_published
        and questions.question_type <> 'coding';
      if not found then raise exception 'Select verified, published non-coding questions'; end if;
      if q.question_type in ('mcq', 'multiple_select', 'numerical', 'fill_in_blank') and q.answer_config is null
        then raise exception 'Automatic questions require an answer key'; end if;
      if q.answer_config is not null then
        perform public.validate_question_answer_config(q.id, q.answer_config);
      end if;
      if penalty > q.marks then raise exception 'Negative marks cannot exceed a question’s marks'; end if;
      if q.id = any(seen) or cardinality(seen) >= 100 then raise exception 'Use at most 100 distinct questions'; end if;
      seen := array_append(seen, q.id);
      snapshot := snapshot || jsonb_build_array(jsonb_build_object(
        'id', q.id, 'section', section->>'title', 'statement', q.statement, 'marks', q.marks,
        'question_type', q.question_type, 'answer_config', q.answer_config,
        'instructions', q.instructions, 'fill_blank_template', q.fill_blank_template,
        'explanation', case when q.explanation_reveal_policy <> 'never' then q.explanation end,
        'explanation_policy', q.explanation_reveal_policy,
        'options', coalesce((
          select jsonb_agg(jsonb_build_object('key', o.option_key, 'text', o.option_text) order by o.display_order)
          from public.question_options o where o.question_id = q.id
        ), '[]'::jsonb)));
    end loop;
  end loop;
  if (select sum((value->>'marks')::numeric) from jsonb_array_elements(snapshot)) > 99999.99
    then raise exception 'Assessment total exceeds the allowed score range'; end if;
  return snapshot;
end;
$$;

create or replace function public.publish_mock_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_published and (tg_op = 'INSERT' or not old.is_published
    or old.sections is distinct from new.sections or old.negative_marks is distinct from new.negative_marks) then
    insert into public.mock_assessment_versions(assessment_id, questions)
      values (new.id, public.mock_question_snapshot(new.sections, new.negative_marks))
      on conflict (assessment_id) do update set questions = excluded.questions;
  end if;
  return null;
end;
$$;

-- Keep the existing named MCQ RPC available to older clients.
create function public.save_mock_answer(target_attempt uuid, target_question uuid, response jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare attempt public.mock_attempt_sessions;
  draft jsonb := jsonb_build_object(target_question::text, response);
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
    where id = target_attempt and student_id = auth.uid() for update;
  if not found or attempt.result_id is not null then raise exception 'Attempt is unavailable'; end if;
  if clock_timestamp() >= attempt.deadline then raise exception 'Time expired before this answer was saved'; end if;
  if not exists (select 1 from jsonb_array_elements(attempt.questions) q where q->>'id' = target_question::text)
    then raise exception 'Invalid assessment question'; end if;
  if response is null or response = 'null'::jsonb then
    update public.mock_attempt_sessions set answers = answers - target_question::text where id = attempt.id;
  else
    perform public.validate_mock_responses(attempt.questions, draft);
    if octet_length((attempt.answers || draft)::text) > 65536 then raise exception 'Assessment response limit exceeded'; end if;
    update public.mock_attempt_sessions set answers = answers || draft where id = attempt.id;
  end if;
end;
$$;

create or replace function public.save_mock_response(target_attempt uuid, target_question uuid, selected_option text)
returns void language sql security definer set search_path = '' as $$
  select public.save_mock_answer(target_attempt, target_question, to_jsonb(selected_option));
$$;

create or replace function public.validate_mock_responses(questions jsonb, responses jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare response record; item jsonb; response_value jsonb; kind text; config jsonb;
begin
  if jsonb_typeof(responses) is distinct from 'object' or octet_length(responses::text) > 65536
    then raise exception 'Invalid assessment answers'; end if;
  for response in select * from jsonb_each(responses) loop
    select q into item from jsonb_array_elements(questions) q where q->>'id' = response.key;
    if not found then raise exception 'Invalid assessment option or question'; end if;
    response_value := response.value;
    kind := coalesce(item->>'question_type', 'mcq');
    config := item->'answer_config';
    if kind = 'mcq' or (kind = 'reading_comprehension' and config ? 'option_key') then
      if jsonb_typeof(response_value) <> 'string' or not exists (
        select 1 from jsonb_array_elements(item->'options') o where o->>'key' = (response_value #>> '{}')
      ) then raise exception 'Invalid assessment option or question'; end if;
    elsif kind = 'multiple_select' then
      if jsonb_typeof(response_value) <> 'array' then raise exception 'Select one or more valid options'; end if;
      if jsonb_array_length(response_value) = 0 or
        (select count(distinct v) from jsonb_array_elements(response_value) v) <> jsonb_array_length(response_value) or exists (
        select 1 from jsonb_array_elements(response_value) v where jsonb_typeof(v) <> 'string' or not exists (
          select 1 from jsonb_array_elements(item->'options') o where o->>'key' = (v #>> '{}')
        )
      ) then raise exception 'Select distinct valid options'; end if;
    elsif kind = 'numerical' then
      if jsonb_typeof(response_value) <> 'number' then raise exception 'A numeric assessment answer is required'; end if;
    elsif jsonb_typeof(response_value) <> 'string' or nullif(btrim(response_value #>> '{}'), '') is null or length(response_value #>> '{}') > 10000 then
      raise exception 'Enter a text answer of up to 10000 characters';
    end if;
  end loop;
end;
$$;

create function public.mock_answer_correct(item jsonb, answer jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when answer is null or answer = 'null'::jsonb then null
    when not (item ? 'question_type') then (answer #>> '{}') = item->>'answer'
    when item->'answer_config' is null or item->'answer_config' = 'null'::jsonb then null
    when item->'answer_config' ? 'option_key' then (answer #>> '{}') = item->'answer_config'->>'option_key'
    when item->>'question_type' = 'multiple_select' then
      (select array_agg(v order by v) from jsonb_array_elements_text(answer) v) =
      (select array_agg(v order by v) from jsonb_array_elements_text(item->'answer_config'->'option_keys') v)
    when item->>'question_type' = 'numerical' then
      abs((answer #>> '{}')::numeric - (item->'answer_config'->>'answer')::numeric)
        <= (item->'answer_config'->>'tolerance')::numeric
    when item->'answer_config' ? 'accepted_values' then exists (
      select 1 from jsonb_array_elements_text(item->'answer_config'->'accepted_values') v
      where case when (item->'answer_config'->>'case_sensitive')::boolean
        then btrim(answer #>> '{}') = btrim(v) else lower(btrim(answer #>> '{}')) = lower(btrim(v)) end
    )
  end;
$$;

create or replace function public.submit_mock_assessment(target_attempt uuid, responses jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare attempt public.mock_attempt_sessions;
  result public.assessment_attempts;
  item jsonb;
  answer jsonb;
  correct boolean;
  current_score numeric := 0;
  max_points numeric := 0;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
    where id = target_attempt and student_id = auth.uid() for update;
  if not found then raise exception 'Attempt is unavailable'; end if;
  if attempt.result_id is null then
    if clock_timestamp() >= attempt.deadline then
      responses := attempt.answers;
    else
      perform public.validate_mock_responses(attempt.questions, responses);
    end if;

    for item in select value from jsonb_array_elements(attempt.questions) loop
      max_points := max_points + (item->>'marks')::numeric;
      answer := responses->(item->>'id');
      correct := public.mock_answer_correct(item, answer);
      if correct is not null then
        current_score := current_score + case when correct then (item->>'marks')::numeric else -attempt.negative_marks end;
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

create or replace function public.start_mock_assessment(target_assessment uuid)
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
  if attempt.result_id is null and statement_timestamp() >= attempt.deadline then
    perform public.submit_mock_assessment(attempt.id, '{}'::jsonb);
    select * into strict attempt from public.mock_attempt_sessions where id = attempt.id;
  end if;
  select jsonb_agg((value - array['answer','answer_config','explanation','explanation_policy']) ||
    jsonb_build_object('input_kind', case
      when coalesce(value->>'question_type', 'mcq') = 'mcq'
        or (value->>'question_type' = 'reading_comprehension' and value->'answer_config' ? 'option_key') then 'single_choice'
      when value->>'question_type' = 'multiple_select' then 'multiple_choice'
      when value->>'question_type' = 'numerical' then 'number'
      else 'text'
    end) order by ordinality) into safe_questions
    from jsonb_array_elements(attempt.questions) with ordinality;
  return jsonb_build_object('id', attempt.id, 'title', attempt.title, 'questions', safe_questions,
    'deadline', attempt.deadline, 'answers', attempt.answers,
    'result', (select jsonb_build_object('score', score, 'max_score', max_score)
      from public.assessment_attempts where id = attempt.result_id));
end;
$$;


create function public.get_mock_result(target_attempt uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare attempt public.mock_attempt_sessions; details jsonb;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into attempt from public.mock_attempt_sessions
  where id = target_attempt and student_id = auth.uid() and result_id is not null;
  if not found then return null; end if;
  select jsonb_agg(jsonb_build_object(
    'id', item->>'id', 'section', item->>'section', 'statement', item->>'statement',
    'max_marks', (item->>'marks')::numeric,
    'status', case when response is null then 'unanswered'
      when correct is true then 'correct' when correct is false then 'incorrect' else 'pending_review' end,
    'marks', case when response is null then 0 when correct is true then (item->>'marks')::numeric
      when correct is false then -attempt.negative_marks end,
    'explanation', case when item->>'explanation_policy' = 'after_submission'
      or (item->>'explanation_policy' = 'after_correct' and correct is true) then item->>'explanation' end
  ) order by position) into details
  from jsonb_array_elements(attempt.questions) with ordinality as q(item, position)
  cross join lateral (select attempt.answers->(item->>'id') as response) answer
  cross join lateral (select public.mock_answer_correct(item, response) as correct) score;
  return jsonb_build_object('questions', details);
end;
$$;

create function public.my_mock_history(page_offset integer default 0)
returns table (assessment_id uuid, title text, deadline timestamptz, completed_at timestamptz,
  score numeric, max_score numeric, pending_review boolean)
language plpgsql security definer set search_path = '' as $$
declare expired_id uuid;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  for expired_id in select a.id from public.mock_attempt_sessions a
    where a.student_id = auth.uid() and a.result_id is null and a.deadline <= clock_timestamp()
    order by a.deadline, a.id limit 20
  loop
    perform public.submit_mock_assessment(expired_id, '{}'::jsonb);
  end loop;
  return query select a.assessment_id, a.title, a.deadline, r.completed_at, r.score, r.max_score,
    a.result_id is not null and exists (
      select 1 from jsonb_array_elements(a.questions) q
      where a.answers ? (q->>'id') and q ? 'question_type' and q->'answer_config' = 'null'::jsonb
    )
  from public.mock_attempt_sessions a left join public.assessment_attempts r on r.id = a.result_id
  where a.student_id = auth.uid()
  order by coalesce(r.completed_at, a.deadline) desc, a.id
  limit 20 offset greatest(0, coalesce(page_offset, 0));
end;
$$;

create function public.admin_import_assessment_questions(rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item jsonb; matches uuid[]; imported_question_id uuid; reused boolean; eligible boolean;
  answer_key jsonb; result jsonb := '[]'; csv_row integer := 1; seen uuid[] := '{}';
begin
  if not public.has_content_role('admin') then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if jsonb_typeof(rows) is distinct from 'array' then raise exception 'A question array is required'; end if;
  if jsonb_array_length(rows) not between 1 and 200 then raise exception 'Import 1 to 200 questions per file'; end if;
  lock table public.questions in share row exclusive mode;
  for item in select value from jsonb_array_elements(rows) loop
    csv_row := csv_row + 1;
    begin
      select array_agg(q.id) into matches from public.questions q
      where lower(btrim(q.statement)) = lower(btrim(item->>'statement'))
        and q.topic_id is not distinct from nullif(item->>'topic_id', '')::uuid;
      if cardinality(matches) > 1 then raise exception 'More than one existing question matches this statement and topic'; end if;
      reused := matches is not null;
      if reused then
        imported_question_id := matches[1];
      else
        if item->>'verification_status' is distinct from 'verified'
          or item->>'statement' ~* '^\s*(placeholder\y|todo\y|lorem ipsum\y|tbd\y|question\s*[0-9]+\s*$)'
        then
          item := item || '{"is_published":false}'::jsonb;
        end if;
        imported_question_id := public.admin_save_question(item - 'id');
      end if;
      if imported_question_id = any(seen) then raise exception 'Duplicate question in the file'; end if;
      seen := array_append(seen, imported_question_id);
      select q.verification_status = 'verified' and q.is_published and q.question_type <> 'coding'
        and (q.question_type not in ('mcq', 'multiple_select', 'numerical', 'fill_in_blank') or k.question_id is not null),
        k.answer_config
      into eligible, answer_key
      from public.questions q left join public.question_answer_keys k on k.question_id = q.id
      where q.id = imported_question_id;
      if eligible and answer_key is not null then perform public.validate_question_answer_config(imported_question_id, answer_key); end if;
      result := result || jsonb_build_array(jsonb_build_object('id', imported_question_id, 'reused', reused, 'eligible', eligible));
    exception when others then
      raise exception 'CSV record %: %', csv_row, sqlerrm using errcode = sqlstate;
    end;
  end loop;
  return result;
end;
$$;

revoke all on function public.mock_answer_correct(jsonb,jsonb),
  public.save_mock_answer(uuid,uuid,jsonb), public.get_mock_result(uuid), public.my_mock_history(integer),
  public.admin_import_assessment_questions(jsonb) from public, anon, authenticated;
grant execute on function public.save_mock_answer(uuid,uuid,jsonb), public.get_mock_result(uuid),
  public.my_mock_history(integer), public.admin_import_assessment_questions(jsonb) to authenticated;
notify pgrst, 'reload schema';
