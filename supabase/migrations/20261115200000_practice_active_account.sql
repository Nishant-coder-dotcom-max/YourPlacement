create or replace function public.get_practice_questions(target_batch_id uuid, target_topic_id uuid)
returns table (id uuid, question_type text, difficulty text, statement text, instructions text, fill_blank_template text, estimated_minutes integer, options jsonb, sample_test_cases jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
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
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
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
create or replace function public.get_practice_review(target_attempt_id uuid)
returns table (attempt_id uuid, status text, is_correct boolean, score numeric, feedback text, review_feedback text, explanation text, solutions jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
declare attempt public.practice_attempts%rowtype; q public.questions%rowtype; explanation_allowed boolean := false; solution_allowed boolean := false; coding_ready boolean;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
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
create or replace function public.get_practice_attempts(target_batch_id uuid, target_topic_id uuid, target_question_ids uuid[])
returns table (attempt_id uuid, question_id uuid, status text, is_correct boolean, score numeric, submitted_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  if target_question_ids is null then raise exception 'Question IDs are required'; end if;
  if not exists (
    select 1
    from public.enrollments e
    join public.batches b on b.id = e.batch_id
    where e.student_id = auth.uid() and e.batch_id = target_batch_id and b.is_published
  ) then raise exception 'Enrollment in the published batch is required'; end if;
  if not exists (
    select 1
    from public.batch_topics bt
    join public.topics t on t.id = bt.topic_id
    where bt.batch_id = target_batch_id and bt.topic_id = target_topic_id and t.is_published
  ) then raise exception 'Published topic is not part of this batch'; end if;

  return query
  select distinct on (pa.question_id) pa.id, pa.question_id, pa.status, pa.is_correct, pa.score, pa.submitted_at
  from public.practice_attempts pa
  join public.questions q on q.id = pa.question_id
  where pa.student_id = auth.uid()
    and pa.batch_id = target_batch_id
    and pa.topic_id = target_topic_id
    and pa.question_id = any(target_question_ids)
    and pa.status = 'submitted'
    and q.topic_id = target_topic_id
    and q.question_type = 'mcq'
    and q.verification_status = 'verified'
    and q.is_published
  order by pa.question_id, pa.submitted_at desc nulls last, pa.id desc;
end;
$$;
create or replace function public.get_non_coding_practice_attempts(target_batch_id uuid, target_topic_id uuid, target_question_ids uuid[])
returns table (attempt_id uuid, question_id uuid, status text, is_correct boolean, score numeric, submitted_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  if target_question_ids is null then raise exception 'Question IDs are required'; end if;
  if not exists (select 1 from public.enrollments e join public.batches b on b.id = e.batch_id where e.student_id = auth.uid() and e.batch_id = target_batch_id and b.is_published) then raise exception 'Enrollment in the published batch is required'; end if;
  if not exists (select 1 from public.batch_topics bt join public.topics t on t.id = bt.topic_id where bt.batch_id = target_batch_id and bt.topic_id = target_topic_id and t.is_published) then raise exception 'Published topic is not part of this batch'; end if;

  return query
  select distinct on (pa.question_id) pa.id, pa.question_id, pa.status, pa.is_correct, pa.score, pa.submitted_at
  from public.practice_attempts pa
  join public.questions q on q.id = pa.question_id
  where pa.student_id = auth.uid()
    and pa.batch_id = target_batch_id
    and pa.topic_id = target_topic_id
    and pa.question_id = any(target_question_ids)
    and pa.status in ('submitted', 'pending_review', 'reviewed')
    and q.topic_id = target_topic_id
    and q.question_type in ('multiple_select', 'numerical', 'fill_in_blank', 'essay', 'email', 'reading_comprehension')
    and q.verification_status = 'verified'
    and q.is_published
  order by pa.question_id, pa.submitted_at desc nulls last, pa.id desc;
end;
$$;
