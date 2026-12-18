-- Phase 5D: restore a student's latest non-coding attempt for displayed questions.
create or replace function public.get_non_coding_practice_attempts(target_batch_id uuid, target_topic_id uuid, target_question_ids uuid[])
returns table (attempt_id uuid, question_id uuid, status text, is_correct boolean, score numeric, submitted_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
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

revoke execute on function public.get_non_coding_practice_attempts(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.get_non_coding_practice_attempts(uuid, uuid, uuid[]) to authenticated;
