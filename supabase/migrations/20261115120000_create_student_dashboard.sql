create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  progress_percent numeric(5,2) not null default 0 check (progress_percent between 0 and 100),
  enrolled_at timestamptz not null default now(),
  unique (student_id, batch_id)
);

create table if not exists public.coding_submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  problem_title text not null,
  status text not null check (status in ('accepted', 'wrong_answer', 'runtime_error', 'time_limit_exceeded')),
  submitted_at timestamptz not null default now()
);

create table if not exists public.assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  assessment_title text not null,
  score numeric(7,2),
  max_score numeric(7,2) not null,
  completed_at timestamptz not null default now()
);

create table if not exists public.student_topic_progress (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  topic_name text not null,
  mastery_percent numeric(5,2) not null default 0 check (mastery_percent between 0 and 100),
  updated_at timestamptz not null default now(),
  unique (student_id, topic_name)
);

create table if not exists public.upcoming_assessments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  duration_minutes integer,
  created_at timestamptz not null default now()
);

create table if not exists public.student_activities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null,
  detail text not null,
  occurred_at timestamptz not null default now()
);

alter table public.batches enable row level security;
alter table public.enrollments enable row level security;
alter table public.coding_submissions enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.student_topic_progress enable row level security;
alter table public.upcoming_assessments enable row level security;
alter table public.student_activities enable row level security;

create policy "Authenticated students can view batches" on public.batches for select to authenticated using (true);
create policy "Students can view own enrollments" on public.enrollments for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can view own coding submissions" on public.coding_submissions for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can view own assessment attempts" on public.assessment_attempts for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can view own topic progress" on public.student_topic_progress for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can view own upcoming assessments" on public.upcoming_assessments for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can view own activities" on public.student_activities for select to authenticated using ((select auth.uid()) = student_id);
