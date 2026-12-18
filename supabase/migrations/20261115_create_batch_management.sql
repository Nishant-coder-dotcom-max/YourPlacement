-- Phase 4: normalized learning catalogue and student progress.
alter table public.batches add column if not exists slug text;
alter table public.batches add column if not exists is_published boolean not null default false;
alter table public.batches add column if not exists updated_at timestamptz not null default now();
update public.batches set slug = lower(regexp_replace(title, '[^a-zA-Z0-9]+', '-', 'g')) where slug is null;
alter table public.batches alter column slug set not null;
create unique index if not exists batches_slug_key on public.batches(slug);

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null unique,
  overview text,
  website_url text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  hiring_year integer not null check (hiring_year between 2020 and 2100),
  drive_name text,
  description text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, title, hiring_year, drive_name)
);

create table if not exists public.recruitment_stages (
  id uuid primary key default gen_random_uuid(),
  company_role_id uuid not null references public.company_roles(id) on delete cascade,
  stage_order smallint not null check (stage_order > 0),
  title text not null,
  description text,
  duration_minutes integer check (duration_minutes > 0),
  created_at timestamptz not null default now(),
  unique (company_role_id, stage_order)
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text,
  category text not null,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.batch_topics (
  batch_id uuid not null references public.batches(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete restrict,
  topic_order smallint not null check (topic_order > 0),
  created_at timestamptz not null default now(),
  primary key (batch_id, topic_id),
  unique (batch_id, topic_order)
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  slug text not null,
  title text not null,
  content text,
  lesson_order smallint not null check (lesson_order > 0),
  estimated_minutes integer check (estimated_minutes > 0),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (topic_id, slug),
  unique (topic_id, lesson_order)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.topics(id) on delete set null,
  question_type text not null check (question_type in ('mcq', 'multiple_select', 'numerical', 'coding', 'essay', 'email', 'reading_comprehension')),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  statement text not null,
  explanation text,
  source text,
  verification_status text not null default 'draft' check (verification_status in ('draft', 'verified', 'archived')),
  created_at timestamptz not null default now()
);

create table if not exists public.lesson_progress (
  student_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (student_id, lesson_id)
);

create index if not exists enrollments_student_id_idx on public.enrollments(student_id);
create index if not exists batch_topics_topic_id_idx on public.batch_topics(topic_id);
create index if not exists lessons_topic_id_idx on public.lessons(topic_id);
create index if not exists lesson_progress_student_id_idx on public.lesson_progress(student_id);
create index if not exists company_roles_company_id_idx on public.company_roles(company_id);
create index if not exists recruitment_stages_role_id_idx on public.recruitment_stages(company_role_id);

-- Progress is recalculated in the database; the browser cannot submit a percentage.
create or replace function public.refresh_enrollment_progress(target_student_id uuid, target_lesson_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target_batch_id uuid; total_lessons integer; completed_lessons integer;
begin
  for target_batch_id in select bt.batch_id from public.batch_topics bt join public.lessons l on l.topic_id = bt.topic_id where l.id = target_lesson_id loop
    select count(*) into total_lessons from public.lessons l join public.batch_topics bt on bt.topic_id = l.topic_id where bt.batch_id = target_batch_id and l.is_published;
    select count(*) into completed_lessons from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id join public.batch_topics bt on bt.topic_id = l.topic_id where lp.student_id = target_student_id and bt.batch_id = target_batch_id and l.is_published;
    update public.enrollments set progress_percent = case when total_lessons = 0 then 0 else round((completed_lessons::numeric / total_lessons) * 100, 2) end where student_id = target_student_id and batch_id = target_batch_id;
  end loop;
end;
$$;

revoke execute on function public.refresh_enrollment_progress(uuid, uuid) from public, anon, authenticated;

create or replace function public.handle_lesson_progress_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.refresh_enrollment_progress(new.student_id, new.lesson_id);
    return new;
  elsif tg_op = 'DELETE' then
    perform public.refresh_enrollment_progress(old.student_id, old.lesson_id);
    return old;
  end if;

  raise exception 'Unexpected trigger operation: %', tg_op;
end;
$$;

revoke execute on function public.handle_lesson_progress_change() from public, anon, authenticated;

drop trigger if exists lesson_progress_recalculate_enrollment on public.lesson_progress;
create trigger lesson_progress_recalculate_enrollment after insert or delete on public.lesson_progress for each row execute function public.handle_lesson_progress_change();

alter table public.companies enable row level security;
alter table public.company_roles enable row level security;
alter table public.recruitment_stages enable row level security;
alter table public.topics enable row level security;
alter table public.batch_topics enable row level security;
alter table public.lessons enable row level security;
alter table public.questions enable row level security;
alter table public.lesson_progress enable row level security;

drop policy if exists "Authenticated students can view batches" on public.batches;
create policy "Students can read published batches" on public.batches for select to authenticated using (is_published);
create policy "Students can create own enrollments" on public.enrollments for insert to authenticated with check (
  (select auth.uid()) = student_id
  and exists (select 1 from public.batches b where b.id = batch_id and b.is_published)
);
create policy "Students can delete own enrollments" on public.enrollments for delete to authenticated using ((select auth.uid()) = student_id);
create policy "Students can read published companies" on public.companies for select to authenticated using (is_published);
create policy "Students can read published company roles" on public.company_roles for select to authenticated using (
  is_published
  and exists (select 1 from public.companies c where c.id = company_id and c.is_published)
);
create policy "Students can read role recruitment stages" on public.recruitment_stages for select to authenticated using (
  exists (
    select 1 from public.company_roles cr
    join public.companies c on c.id = cr.company_id
    where cr.id = company_role_id and cr.is_published and c.is_published
  )
);
create policy "Students can read published topics" on public.topics for select to authenticated using (is_published);
create policy "Students can read batch topics" on public.batch_topics for select to authenticated using (
  exists (select 1 from public.batches b where b.id = batch_id and b.is_published)
  and exists (select 1 from public.topics t where t.id = topic_id and t.is_published)
);
create policy "Students can read published lessons" on public.lessons for select to authenticated using (
  is_published
  and exists (select 1 from public.topics t where t.id = topic_id and t.is_published)
);
create policy "Students can read verified published-topic questions" on public.questions for select to authenticated using (
  verification_status = 'verified'
  and topic_id is not null
  and exists (select 1 from public.topics t where t.id = topic_id and t.is_published)
);
create policy "Students can read own lesson progress" on public.lesson_progress for select to authenticated using ((select auth.uid()) = student_id);
create policy "Students can complete own enrolled lessons" on public.lesson_progress for insert to authenticated with check (
  (select auth.uid()) = student_id
  and exists (
    select 1 from public.lessons l
    join public.topics t on t.id = l.topic_id
    join public.batch_topics bt on bt.topic_id = t.id
    join public.batches b on b.id = bt.batch_id
    join public.enrollments e on e.batch_id = bt.batch_id
    where l.id = lesson_id and l.is_published and t.is_published and b.is_published and e.student_id = (select auth.uid())
  )
);
create policy "Students can undo own lesson completion" on public.lesson_progress for delete to authenticated using ((select auth.uid()) = student_id);

-- Sample catalogue seed: replace or extend it from an admin/content workflow before production.
insert into public.batches (slug, title, description, category, is_published) values
  ('aptitude', 'Aptitude', 'Quantitative, logical reasoning and verbal ability foundations.', 'common', true),
  ('coding', 'Coding', 'Programming and data structures practice for campus placements.', 'common', true),
  ('communication', 'Communication', 'Written and spoken communication preparation.', 'common', true),
  ('technical-fundamentals', 'Technical Fundamentals', 'Core computer science concepts for technical rounds.', 'common', true)
on conflict (slug) do update set title = excluded.title, description = excluded.description, category = excluded.category, is_published = excluded.is_published, updated_at = now();

insert into public.companies (slug, name, overview, is_published) values
  ('tcs', 'TCS', 'Company preparation content is organised by role and hiring year.', true), ('capgemini', 'Capgemini', 'Company preparation content is organised by role and hiring year.', true), ('cognizant', 'Cognizant', 'Company preparation content is organised by role and hiring year.', true), ('ltimindtree', 'LTIMindtree', 'Company preparation content is organised by role and hiring year.', true), ('accenture', 'Accenture', 'Company preparation content is organised by role and hiring year.', true), ('deloitte', 'Deloitte', 'Company preparation content is organised by role and hiring year.', true), ('ey', 'EY', 'Company preparation content is organised by role and hiring year.', true), ('pwc', 'PwC', 'Company preparation content is organised by role and hiring year.', true), ('infosys', 'Infosys', 'Company preparation content is organised by role and hiring year.', true), ('sasken', 'Sasken', 'Company preparation content is organised by role and hiring year.', true), ('ibm', 'IBM', 'Company preparation content is organised by role and hiring year.', true), ('hcltech', 'HCLTech', 'Company preparation content is organised by role and hiring year.', true), ('wipro', 'Wipro', 'Company preparation content is organised by role and hiring year.', true), ('epam', 'EPAM', 'Company preparation content is organised by role and hiring year.', true), ('tech-mahindra', 'Tech Mahindra', 'Company preparation content is organised by role and hiring year.', true)
on conflict (slug) do update set name = excluded.name, overview = excluded.overview, is_published = excluded.is_published, updated_at = now();

-- Clearly labelled sample learning content. Replace with reviewed production content through admin tooling.
insert into public.topics (slug, title, description, category, is_published) values
  ('numerical-ability-sample', 'Numerical Ability', 'Sample topic: percentages and ratios.', 'aptitude', true),
  ('programming-fundamentals-sample', 'Programming Fundamentals', 'Sample topic: variables, conditions, and loops.', 'coding', true),
  ('grammar-sample', 'Grammar', 'Sample topic: sentence clarity and agreement.', 'communication', true),
  ('oops-sample', 'Object-Oriented Programming', 'Sample topic: classes and objects.', 'technical', true)
on conflict (slug) do update set title = excluded.title, description = excluded.description, is_published = excluded.is_published, updated_at = now();

insert into public.batch_topics (batch_id, topic_id, topic_order)
select b.id, t.id, 1 from public.batches b join public.topics t on (b.slug, t.slug) in (('aptitude', 'numerical-ability-sample'), ('coding', 'programming-fundamentals-sample'), ('communication', 'grammar-sample'), ('technical-fundamentals', 'oops-sample'))
on conflict (batch_id, topic_id) do nothing;

insert into public.lessons (topic_id, slug, title, content, lesson_order, estimated_minutes, is_published)
select id, slug || '-lesson-1', 'Sample introduction', 'This sample lesson demonstrates the batch learning experience. Replace it with reviewed course material before production use.', 1, 10, true from public.topics where slug in ('numerical-ability-sample', 'programming-fundamentals-sample', 'grammar-sample', 'oops-sample')
on conflict (topic_id, slug) do nothing;

insert into public.questions (topic_id, question_type, difficulty, statement, explanation, source, verification_status)
select id, 'mcq', 'easy', 'Sample practice question: content review required before production use.', 'This placeholder demonstrates reusable question linkage.', 'PlacementGuide sample seed', 'draft' from public.topics where slug in ('numerical-ability-sample', 'programming-fundamentals-sample', 'grammar-sample', 'oops-sample')
on conflict do nothing;
