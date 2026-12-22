-- Read only. Save these results before upgrading a staging copy.
select version from supabase_migrations.schema_migrations where version>='20261115200000' order by version;
select to_regprocedure('public.arena_api(text,jsonb)') arena,
 to_regprocedure('public.reserve_interview(uuid,text,integer,jsonb)') interview,
 to_regprocedure('public.get_round_practice_questions(uuid,uuid,uuid)') rounds,
 to_regnamespace('pilot') expected_null;
select b.id,b.slug,b.title,count(bt.topic_id) topics,max(bt.topic_order) last_position
from public.batches b left join public.batch_topics bt on b.id=bt.batch_id
where b.slug in ('aptitude','coding','technical-fundamentals','communication')
group by b.id order by b.slug;
select (select count(*) from public.enrollments) enrollments,(select sum(progress_percent) from public.enrollments) progress,
(select count(*) from public.practice_attempts) practice,(select count(*) from public.coding_submissions) coding,
(select count(*) from public.assessment_attempts) assessments;
select n.nspname,p.proname,p.proowner,p.proacl,p.proconfig,p.oid from pg_proc p join pg_namespace n on p.pronamespace=n.oid
where p.proname in ('arena_api','arena_worker','reserve_interview');
