create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  college text,
  degree text,
  branch text,
  graduation_year integer check (graduation_year between 2000 and 2100),
  programming_language text,
  preferred_companies text[] not null default '{}',
  preparation_level text check (preparation_level in ('Beginner', 'Intermediate', 'Advanced')),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Students can view their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Students can create their own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Students can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
