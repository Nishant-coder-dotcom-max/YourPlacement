-- The worker login inherits this role and gets access only to the worker RPCs.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'placement_judge') then
    create role placement_judge nologin;
  end if;
  if exists (
    select 1 from pg_roles where rolname = 'placement_judge'
      and (rolcanlogin or rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
  ) then raise exception 'placement_judge must be an unprivileged group role'; end if;
end;
$$;
grant usage on schema public to placement_judge;

create table public.coding_worker_health (
  singleton boolean primary key default true check (singleton),
  last_seen timestamptz not null
);

create table public.coding_jobs (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete restrict,
  title text not null,
  request_id uuid not null,
  source text,
  cases jsonb,
  status text not null default 'queued' check (status in (
    'queued', 'running', 'accepted', 'wrong_answer', 'runtime_error', 'time_limit_exceeded', 'judge_unavailable'
  )),
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  unique (student_id, request_id)
);
create unique index coding_jobs_one_in_flight on public.coding_jobs (student_id) where status in ('queued', 'running');
create index coding_jobs_queue on public.coding_jobs (created_at, id) where status in ('queued', 'running');
create index coding_jobs_student_date on public.coding_jobs (student_id, created_at desc);

alter table public.coding_worker_health enable row level security;
alter table public.coding_jobs enable row level security;
revoke all on public.coding_worker_health, public.coding_jobs from public, anon, authenticated, service_role, placement_judge;

alter table public.coding_submissions add column question_id uuid references public.questions(id) on delete set null;
create unique index coding_solved_once on public.coding_submissions(student_id, question_id)
  where status = 'accepted' and question_id is not null;

create function public.coding_worker_available()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.active_student() and exists (
    select 1 from public.coding_worker_health where last_seen > statement_timestamp() - interval '2 minutes'
  );
$$;

create function public.queue_coding_submission(batch uuid, topic uuid, question uuid, request uuid, program text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare job_id uuid;
  question_title text;
  test_cases jsonb;
begin
  if not public.active_student() then raise exception 'Active account required' using errcode = '42501'; end if;
  if request is null or program is null or btrim(program) = '' or octet_length(program) > 16384
    then raise exception 'Submit JavaScript source between 1 and 16384 bytes'; end if;

  perform pg_advisory_xact_lock(hashtextextended('placementguide.coding_queue', 0));
  select id into job_id from public.coding_jobs where student_id = auth.uid() and request_id = request;
  if found then return job_id; end if;
  if not public.coding_worker_available() then raise exception 'The coding worker is currently offline'; end if;
  if exists (select 1 from public.coding_jobs where student_id = auth.uid() and status in ('queued','running'))
    then raise exception 'One coding submission is already in progress'; end if;
  if (select count(*) from public.coding_jobs
    where student_id = auth.uid() and created_at > clock_timestamp() - interval '1 minute') >= 6
    then raise exception 'Too many submissions. Try again in one minute.'; end if;
  if (select count(*) from public.coding_jobs where status in ('queued', 'running')) >= 100
    then raise exception 'The coding queue is full. Try again shortly.'; end if;

  select left(q.statement, 200) into question_title
  from public.questions q
  join public.topics t on t.id = q.topic_id and t.is_published
  join public.batch_topics bt on bt.topic_id = t.id
  join public.batches b on b.id = bt.batch_id and b.is_published
  join public.enrollments e on e.batch_id = b.id and e.student_id = auth.uid()
  where b.id = batch and t.id = topic and q.id = question and q.question_type = 'coding'
    and q.is_published and q.verification_status = 'verified';
  if not found then raise exception 'This coding question is unavailable' using errcode = '42501'; end if;

  select jsonb_agg(jsonb_build_object('input', coalesce(c.input, ''), 'expected', c.expected_output)
    order by c.display_order) into test_cases
  from (
    select item.input, item.expected_output, item.display_order
    from public.question_test_cases item where item.question_id = question
    order by item.display_order limit 11
  ) c;
  if test_cases is null or jsonb_array_length(test_cases) > 10 or exists (
    select 1 from jsonb_array_elements(test_cases) item
    where item->>'expected' is null or octet_length(item->>'expected') > 16384
      or octet_length(item->>'input') > 16384
  ) then raise exception 'This question has no runnable test configuration'; end if;

  insert into public.coding_jobs (student_id, question_id, title, request_id, source, cases)
  values (auth.uid(), question, question_title, request, program, test_cases) returning id into job_id;
  return job_id;
end;
$$;

create function public.my_coding_submission(question uuid)
returns table (id uuid, status text, available boolean) language sql stable security definer set search_path = '' as $$
  select j.id,
    case when j.status in ('queued','running') and j.created_at < statement_timestamp() - interval '10 minutes'
      then 'judge_unavailable' else j.status end,
    public.coding_worker_available()
  from (values (true)) as anchor(dummy)
  left join lateral (
    select job.id, job.status, job.created_at from public.coding_jobs job
    where job.student_id = auth.uid() and job.question_id = question
    order by job.created_at desc, job.id desc limit 1
  ) j on true
  where public.active_student();
$$;

create function public.claim_coding_job()
returns table (id uuid, lease uuid, source text, cases jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.coding_worker_health (singleton, last_seen) values (true, clock_timestamp())
    on conflict (singleton) do update set last_seen = excluded.last_seen;
  update public.coding_jobs j set status = 'judge_unavailable', finished_at = clock_timestamp(),
    source = null, cases = null, lease_id = null, lease_until = null
  where j.status in ('queued', 'running') and (
    j.created_at < clock_timestamp() - interval '10 minutes'
    or (j.attempts >= 2 and j.lease_until < clock_timestamp())
  );
  return query
  with next_job as (
    select j.id from public.coding_jobs j
    where j.status = 'queued' or (j.status = 'running' and j.lease_until < clock_timestamp())
    order by j.created_at, j.id for update skip locked limit 1
  )
  update public.coding_jobs j set status = 'running', lease_id = gen_random_uuid(),
    lease_until = clock_timestamp() + interval '90 seconds', attempts = j.attempts + 1
  from next_job where j.id = next_job.id
  returning j.id, j.lease_id, j.source, j.cases;
end;
$$;

create function public.finish_coding_job(job uuid, lease uuid, verdict text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare finished public.coding_jobs;
begin
  if verdict is null or verdict not in ('accepted', 'wrong_answer', 'runtime_error', 'time_limit_exceeded', 'judge_unavailable')
    then raise exception 'Invalid coding verdict'; end if;
  update public.coding_jobs j set status = verdict, finished_at = clock_timestamp(),
    source = null, cases = null, lease_id = null, lease_until = null
  where j.id = job and j.status = 'running' and j.lease_id = lease and j.lease_until > clock_timestamp()
  returning * into finished;
  if not found then return false; end if;
  if verdict = 'accepted' then
    insert into public.coding_submissions (student_id, question_id, problem_title, status)
    values (finished.student_id, finished.question_id, finished.title, verdict) on conflict do nothing;
  end if;
  return true;
end;
$$;

revoke all on function public.coding_worker_available(), public.queue_coding_submission(uuid, uuid, uuid, uuid, text),
  public.my_coding_submission(uuid), public.claim_coding_job(), public.finish_coding_job(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.coding_worker_available(), public.queue_coding_submission(uuid, uuid, uuid, uuid, text),
  public.my_coding_submission(uuid) to authenticated;
grant execute on function public.claim_coding_job(), public.finish_coding_job(uuid, uuid, text) to placement_judge;

-- New code submissions use the separate queue. Existing practice history stays readable.
create function public.check_new_practice_payload()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'execution_pending' then raise exception 'Use the coding submission queue'; end if;
  if octet_length(new.response::text) > 32768 then raise exception 'Practice response is too large'; end if;
  return new;
end;
$$;
revoke all on function public.check_new_practice_payload() from public, anon, authenticated;
create trigger check_new_practice_payload before insert on public.practice_attempts
  for each row execute function public.check_new_practice_payload();
