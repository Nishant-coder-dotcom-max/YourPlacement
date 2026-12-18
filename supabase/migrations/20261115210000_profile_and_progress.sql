create function public.create_student_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_anonymous is not true then
    insert into public.profiles(id, email, full_name, preparation_level)
    values (new.id, new.email, nullif(left(btrim(new.raw_user_meta_data->>'full_name'), 200), ''), 'Beginner')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.create_student_profile() from public, anon, authenticated;
create trigger create_student_profile after insert on auth.users
for each row execute function public.create_student_profile();

create function public.recalculate_batch_progress(target_student uuid, target_batch uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize completions for the same enrollment before reading the lesson totals.
  perform 1 from public.enrollments where student_id = target_student and batch_id = target_batch for update;
  if not found then return; end if;
  update public.enrollments set progress_percent = (
    select coalesce(round(count(lp.lesson_id)::numeric * 100 / nullif(count(*), 0), 2), 0)
    from public.batch_topics bt join public.lessons l on l.topic_id = bt.topic_id
    join public.topics t on t.id = l.topic_id and t.is_published
    left join public.lesson_progress lp on lp.lesson_id = l.id and lp.student_id = target_student
    where bt.batch_id = target_batch and l.is_published
  ) where student_id = target_student and batch_id = target_batch;
end;
$$;
revoke all on function public.recalculate_batch_progress(uuid,uuid) from public, anon, authenticated;

create or replace function public.refresh_enrollment_progress(target_student_id uuid, target_lesson_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare target_batch uuid;
begin
  for target_batch in
    select bt.batch_id from public.batch_topics bt join public.lessons l on l.topic_id = bt.topic_id
    where l.id = target_lesson_id order by bt.batch_id
  loop
    perform public.recalculate_batch_progress(target_student_id, target_batch);
  end loop;
end;
$$;

create function public.initialize_batch_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.recalculate_batch_progress(new.student_id, new.batch_id);
  return null;
end;
$$;
revoke all on function public.initialize_batch_progress() from public, anon, authenticated;
create trigger initialize_batch_progress after insert on public.enrollments
for each row execute function public.initialize_batch_progress();

-- A manual review is a single transition. Two reviewers cannot overwrite the same submission.
create or replace function public.review_practice_attempt(target_attempt_id uuid, reviewed_correct boolean, reviewed_score numeric, reviewer_feedback text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.active_student() or not public.has_content_role('content_reviewer')
    then raise exception 'Content reviewer authorization required' using errcode = '42501'; end if;
  if reviewed_correct is null or reviewed_score is null or reviewed_score not between 0 and 100
    then raise exception 'Review requires a result and score between 0 and 100'; end if;
  update public.practice_attempts set status = 'reviewed', is_correct = reviewed_correct,
    score = reviewed_score, reviewed_at = now(), reviewed_by = auth.uid(), review_feedback = reviewer_feedback, updated_at = now()
  where id = target_attempt_id and status = 'pending_review';
  if not found then raise exception 'This submission is no longer awaiting review'; end if;
  insert into public.admin_audit_log(actor_id, operation, resource, record_key)
  values (auth.uid(), 'review', 'practice_attempts', jsonb_build_object('id', target_attempt_id));
end;
$$;
