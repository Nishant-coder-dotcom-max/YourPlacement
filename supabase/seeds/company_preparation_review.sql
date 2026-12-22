-- Optional administrator-reviewed seed. Run after 20261115250000.
-- This is illustrative preparation content, not an official hiring pattern.
begin;
select pg_advisory_xact_lock(hashtextextended('yourplacement.company_preparation_seed', 0));

insert into public.company_roles (company_id, title, hiring_year, drive_name, description, required_skills, is_published)
select c.id, 'Entry-level technology preparation', 2026, 'Illustrative preparation',
  'Practice track only. Consult the employer for current roles, eligibility and selection steps.',
  'Quantitative reasoning, programming fundamentals and professional communication', false
from public.companies c
where lower(c.slug) in ('tcs','cognizant','capgemini','infosys','wipro','accenture','ey','deloitte','ibm')
on conflict (company_id, title, hiring_year, drive_name) do nothing;

insert into public.recruitment_stages (company_role_id, stage_order, title, round_type, description, is_published)
select r.id, plan.position, plan.title, plan.kind, 'Illustrative practice activity for administrator review.', false
from public.company_roles r join public.companies c on c.id = r.company_id
cross join (values (1,'Numerical reasoning','aptitude'), (2,'Programming fundamentals','technical'), (3,'Professional communication','communication'))
  plan(position,title,kind)
where lower(c.slug) in ('tcs','cognizant','capgemini','infosys','wipro','accenture','ey','deloitte','ibm')
  and r.title = 'Entry-level technology preparation' and r.hiring_year = 2026 and r.drive_name = 'Illustrative preparation'
on conflict (company_role_id, stage_order) do nothing;

insert into public.recruitment_stage_topics (recruitment_stage_id, batch_id, topic_id)
select s.id, bt.batch_id, bt.topic_id
from public.recruitment_stages s join public.company_roles r on r.id = s.company_role_id
join public.companies c on c.id = r.company_id
join (values ('Numerical reasoning','aptitude','numerical-ability-sample'),
  ('Programming fundamentals','coding','programming-fundamentals-sample'),
  ('Professional communication','communication','grammar-sample')) plan(title,batch_slug,topic_slug) on plan.title = s.title
join public.batches b on b.slug = plan.batch_slug
join public.batch_topics bt on bt.batch_id = b.id
join public.topics t on t.id = bt.topic_id and t.slug = plan.topic_slug
where lower(c.slug) in ('tcs','cognizant','capgemini','infosys','wipro','accenture','ey','deloitte','ibm')
  and r.title = 'Entry-level technology preparation' and r.hiring_year = 2026 and r.drive_name = 'Illustrative preparation'
on conflict (recruitment_stage_id, batch_id, topic_id) do nothing;
commit;
