create function public.get_practice_reviews(attempt_ids uuid[])
returns table (
  attempt_id uuid, status text, is_correct boolean, score numeric,
  feedback text, review_feedback text, explanation text, solutions jsonb
)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  if coalesce(cardinality(attempt_ids), 0) > 50 then raise exception 'Request up to 50 practice reviews at once'; end if;

  return query
    with owned as materialized (
      select attempt.id from public.practice_attempts attempt
      where attempt.student_id = auth.uid() and attempt.id = any(attempt_ids)
    )
    select review.* from owned cross join lateral public.get_practice_review(owned.id) review;
end;
$$;
revoke all on function public.get_practice_reviews(uuid[]) from public, anon, service_role;
grant execute on function public.get_practice_reviews(uuid[]) to authenticated;
notify pgrst, 'reload schema';
