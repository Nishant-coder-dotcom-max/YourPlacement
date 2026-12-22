create schema pilot;
revoke all on schema pilot from public,anon,authenticated;
create table public.studio_material (
 id uuid primary key default gen_random_uuid(), title text not null unique, passage text, audio text,
 created_at timestamptz not null default now(), check(coalesce(length(passage),length(audio),0)>0)
);
create table public.studio_questions (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('read','repeat','short','jumble','story','open','grammar','reading','listening','situation','email')),
 prompt text not null check(length(trim(prompt)) between 1 and 4000), audio text, material_id uuid references public.studio_material,
 difficulty text not null default 'easy' check(difficulty in ('easy','medium','hard')),
 choices jsonb not null default '[]' check(jsonb_typeof(choices)='array'),
 answers jsonb not null default '[]' check(jsonb_typeof(answers)='array'),
 explanation text not null, prep int not null default 5 check(prep between 0 and 120),
 seconds int not null default 30 check(seconds between 5 and 900),
 is_published boolean not null default false,created_at timestamptz not null default now(),
 check(kind not in ('reading','grammar','listening','situation') or (jsonb_array_length(choices)>=2 and jsonb_array_length(answers)=1 and choices @> answers))
);
create unique index studio_unique on public.studio_questions(kind,lower(trim(prompt)),coalesce(material_id::text,''));
create table public.studio_presets (
 id uuid primary key default gen_random_uuid(), title text not null unique, company_id uuid references public.companies,
 sections jsonb not null check(jsonb_typeof(sections)='array' and jsonb_array_length(sections) between 1 and 40),
 plays int not null default 1 check(plays between 1 and 5), evidence_url text check(evidence_url like 'https://%'),
 is_published boolean not null default false,created_at timestamptz not null default now()
);
alter table public.studio_material enable row level security;
revoke all on public.studio_material from public,anon,authenticated;
grant select,insert,update,delete on public.studio_material to authenticated;
create policy manage on public.studio_material to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.studio_material for each row execute function public.log_content_change();
alter table public.studio_questions enable row level security;
revoke all on public.studio_questions from public,anon,authenticated;
grant select,insert,update,delete on public.studio_questions to authenticated;
create policy manage on public.studio_questions to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.studio_questions for each row execute function public.log_content_change();
alter table public.studio_presets enable row level security;
revoke all on public.studio_presets from public,anon,authenticated;
grant select,insert,update,delete on public.studio_presets to authenticated;
create policy manage on public.studio_presets to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.studio_presets for each row execute function public.log_content_change();
insert into public.studio_material(title,passage,audio) values
 ('reading','Laptop collection moves to Thursday. Please bring your ID to lab two.',null),
 ('listening',null,'Bring your identity card to lab two on Thursday for laptop collection.');
insert into public.studio_questions(kind,prompt,audio,answers,choices,explanation,material_id,seconds,is_published) values
 ('read','Our design team will meet on Friday to review the new library plan.',null,'[]','[]','Pause briefly after Friday.',null,30,true),
 ('repeat','Listen, then repeat the sentence.','Please send the revised schedule before lunch.','[]','[]','Listen for the time phrase at the end.',null,30,true),
 ('short','Answer the question in a short sentence.','What should you use to check the time of a team meeting?','["calendar","schedule","invitation","invite"]','[]','A team calendar or meeting invite lists the time.',null,30,true),
 ('jumble','Reorder the phrases into a complete sentence.','after lunch, the team, will meet','["the team will meet after lunch","after lunch the team will meet"]','[]','Either position works for the time phrase.',null,30,true),
 ('story','Retell the main events in order.','Asha saw a missing label on a parcel. She called the sender to verify the address. She printed a new label and the parcel left on time.','["label","sender","address","printed","parcel"]','[]','Introduce the missing label, the call, then the outcome.',null,30,true),
 ('open','How can feedback help a new teammate? Give an example.',null,'["feedback","team","example","improve"]','[]','State your view, give an example and close with an outcome.',null,60,true),
 ('email','Write a customer email about a delayed order. Begin with Subject, explain the delay, apologise and offer a delivery update by Friday.',null,'["delay","sorry","friday","order","update"]','[]','Give the update date and a contact for follow-up.',null,180,true),
 ('grammar','Which verb agrees? Each of the reports ___ complete.',null,'["is"]','["are","is"]','Each takes a singular verb.',null,30,true),
 ('grammar','Yesterday we ___ a client.',null,'["met"]','["meet","met"]','Yesterday places the event in the past.',null,30,true),
 ('grammar','She sent ___ urgent message.',null,'["an"]','["a","an"]','Urgent begins with a vowel sound.',null,30,true),
 ('grammar','The call starts ___ noon.',null,'["at"]','["in","at"]','Use at for a specific time.',null,30,true),
 ('grammar','Choose the passive sentence.',null,'["The file was sent by Ria."]','["Ria sent the file.","The file was sent by Ria."]','The receiver of the action becomes the subject.',null,30,true),
 ('grammar','Identify the complete sentence.',null,'["We tested the build."]','["While testing the build.","We tested the build."]','A sentence needs an independent clause.',null,30,true),
 ('grammar','Choose the correctly punctuated question.',null,'["Can we talk?"]','["Can we talk.","Can we talk?"]','A direct question ends with a question mark.',null,30,true),
 ('grammar','Find the error in “They has arrived.”',null,'["has"]','["arrived","has"]','They requires have.',null,30,true),
 ('reading','When will laptops be collected?',null,'["Thursday"]','["Thursday","Friday"]','The notice specifies Thursday in lab two.',(select id from public.studio_material where title='reading'),30,true),
 ('reading','Where should students go?',null,'["Lab two"]','["Lab two","Lab one"]','The notice specifies Thursday in lab two.',(select id from public.studio_material where title='reading'),30,true),
 ('listening','When will laptops be collected?',null,'["Thursday"]','["Thursday","Friday"]','The notice specifies Thursday in lab two.',(select id from public.studio_material where title='listening'),30,true),
 ('listening','Where should students go?',null,'["Lab two"]','["Lab two","Lab one"]','The notice specifies Thursday in lab two.',(select id from public.studio_material where title='listening'),30,true),
 ('situation','Two teammates disagree on a deadline. What is the best first step?',null,'["Compare constraints together"]','["Ignore the issue","Compare constraints together"]','Clarify dependencies before proposing dates.',null,30,true),
 ('situation','Which greeting suits a formal customer reply?',null,'["Dear Ms Rao,"]','["Dear Ms Rao,","Hey there!"]','Use a respectful greeting for formal correspondence.',null,30,true);
insert into public.studio_questions(kind,difficulty,prompt,audio,answers,choices,explanation,seconds,is_published) values
 ('read','medium','Although the first draft arrived late, we reviewed every section and sent our comments by noon.',null,'[]','[]','Pause at the clause boundary and keep the final phrase clear.',35,true),
 ('read','hard','After comparing the revised estimates with last quarter’s projections, the committee requested a second independent assessment of the proposed budget.',null,'[]','[]','Separate the comparison, decision and object into breath groups.',45,true),
 ('open','medium','When would you choose a call instead of an email? Give an example.',null,'["call","email","example"]','[]','Explain a trade-off and apply it to a workplace situation.',50,true),
 ('open','hard','A feature is popular but expensive to maintain. Explain a recommendation, an objection and a compromise.',null,'["cost","feature","users","compromise"]','[]','Balance customer value with maintenance effort.',60,true),
 ('repeat','medium','Repeat the request exactly.','Could you attach the minutes before you forward the invitation?','[]','[]','Keep the request and its timing in order.',25,true),
 ('repeat','hard','Repeat the update with both conditions.','Unless the route reopens by Wednesday, we will postpone the inspection and contact each supplier separately.','[]','[]','Listen for the condition before the two actions.',35,true),
 ('jumble','medium','Speak the rearranged update.','a smaller room, we booked, because attendance fell','["we booked a smaller room because attendance fell","because attendance fell we booked a smaller room"]','[]','Connect the reason to the action.',30,true),
 ('jumble','hard','Rebuild the sentence using all the phrases.','the supplier, until, we waited, confirmed, the revised quantity','["we waited until the supplier confirmed the revised quantity","until the supplier confirmed the revised quantity we waited"]','[]','The clause after until needs a subject and a verb.',35,true),
 ('short','medium','Suggest a practical next step.','Which document would you share to summarise decisions from a meeting?','["minutes","summary","notes"]','[]','Meeting minutes list decisions and actions.',20,true),
 ('short','hard','Give two details the recipient needs.','What two details should you confirm when delegating an urgent task?','["deadline","owner","scope","priority","due","deliverable"]','[]','Confirm the deliverable and the deadline.',25,true),
 ('story','medium','Summarise the change and the result.','A customer reported that invoices were hard to read. The support team collected three examples. A designer increased the contrast and simplified the headings. The customer approved the new layout.','["customer","invoices","examples","designer","contrast","approved"]','[]','Use the complaint, response and outcome.',30,true),
 ('story','hard','Retell the incident and the preventive measure.','An overnight storm damaged the warehouse roof. Rina moved the stock to a dry aisle and called maintenance. The morning delivery left late, but nothing was damaged. The team added roof checks to its monthly inspection.','["storm","roof","stock","maintenance","delivery","inspection"]','[]','Include the immediate response and the follow-up check.',35,true),
 ('email','medium','Email a teammate to resolve conflicting deadlines. Suggest two meeting times and ask for confirmation.',null,'["deadline","confirm","meeting","please"]','[]','Include a subject and two concrete options.',150,true),
 ('email','hard','Reply to a customer whose replacement also arrived damaged. Acknowledge the issue, explain escalation and promise a status update tomorrow without promising a refund.',null,'["damaged","sorry","tomorrow","update","escalate"]','[]','Acknowledge both deliveries and name the next action.',180,true),
 ('grammar','medium','By the time we arrived, the train ___.',null,'["had left"]','["had left","will leave"]','The departure precedes another past event.',25,true),
 ('grammar','hard','Neither the engineers nor the manager ___ available.',null,'["is"]','["are","is"]','The nearer noun is singular.',25,true),
 ('situation','medium','A customer is angry about a missed callback. Which response helps first?',null,'["Apologise and agree on a new time"]','["Apologise and agree on a new time","Blame the previous shift"]','Take ownership and offer a concrete next step.',30,true),
 ('situation','hard','Two teams report different figures to a client. What should you do before replying?',null,'["Reconcile the source and reporting period"]','["Use the larger figure","Reconcile the source and reporting period"]','Validate both definitions before communicating a result.',35,true);
insert into public.studio_material(title,passage,audio) values
 ('Dispatch notice','Orders placed before noon ship today unless the destination requires a permit. Permit orders ship only after clearance.',null),
 ('Service update',null,'The east entrance will close for repairs at nine. Visitors arriving after nine should enter through the courtyard and collect a badge at reception.');
insert into public.studio_questions(kind,difficulty,material_id,prompt,answers,choices,explanation,is_published)
select case when m.audio is null then 'reading' else 'listening' end,s.level,m.id,s.prompt,jsonb_build_array(s.answer),jsonb_build_array(s.answer,s.other),s.note,true
from (values
 ('Dispatch notice','medium','Which orders require clearance?','Permit orders','All orders','The exception concerns permit destinations.'),
 ('Dispatch notice','hard','Can same-day shipping be guaranteed for an 11 am permit order without clearance?','No','Yes','The exception overrides the time rule.'),
 ('Service update','medium','Where are badges collected?','Reception','Courtyard','The courtyard is the route to reception.'),
 ('Service update','hard','Which route should a visitor arriving at 9.30 use?','Courtyard','East entrance','The east entrance closes at nine.')
) s(title,level,prompt,answer,other,note) join public.studio_material m on m.title=s.title;
insert into public.studio_presets(title,sections,is_published) values('Campus sampler','["read","repeat","short","jumble","story","open","grammar","reading","listening","situation","email"]',true);
insert into public.studio_presets(title,company_id,sections,is_published)
 select name||' practice',id,case
 when slug in ('tcs','infosys','hcltech') then '["read","jumble","grammar","story","situation","email"]'::jsonb
 when slug in ('wipro','deloitte','ey') then '["short","listening","open","reading","situation","email"]'::jsonb
 else '["read","repeat","short","grammar","listening","email"]'::jsonb end,true from public.companies where is_published;

create table pilot.sessions(
 id uuid primary key default gen_random_uuid(), student uuid not null references auth.users on delete cascade,
 title text not null, exam boolean not null, version uuid not null default gen_random_uuid(),
 snapshot jsonb not null, plays int not null, pos int not null default 0, played int not null default 0,
 begins timestamptz, deadline timestamptz, created_at timestamptz not null default now(), completed timestamptz
);
create index studio_history on pilot.sessions(student,created_at desc);
create table pilot.responses(
 session_id uuid references pilot.sessions on delete cascade, pos int, response text, correct boolean,
 received timestamptz not null default clock_timestamp(), primary key(session_id,pos)
);
create table pilot.starts(
 student uuid references auth.users on delete cascade,bucket timestamptz,used int not null,primary key(student,bucket)
);
alter table pilot.starts enable row level security;
alter table pilot.sessions enable row level security;
alter table pilot.responses enable row level security;
create function public.studio(action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); s pilot.sessions; preset public.studio_presets; task jsonb; tasks jsonb:='[]';
 section text; reply text; sound text; result jsonb; ts timestamptz;
begin
 if not public.active_student() then raise exception 'Active account required'; end if;
 if action='home' then
  return jsonb_build_object('presets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'sections',sections,'source',evidence_url,'plays',plays) order by title) from public.studio_presets where is_published),'[]'),
   'history',coalesce((select jsonb_agg(h) from (select id,title,created_at,completed,exam from pilot.sessions where student=uid order by created_at desc limit 50) h),'[]'));
 end if;
 if action='start' then
  perform pg_advisory_xact_lock(hashtextextended(uid::text,21));
  insert into pilot.starts as h values(uid,date_trunc('hour',now(),'UTC'),1)
  on conflict(student,bucket) do update set used=h.used+1 where h.used<60;
  if not found then raise exception 'Hourly session limit reached'; end if;
  if payload ? 'preset' then
   select * into strict preset from public.studio_presets where id=(payload->>'preset')::uuid and is_published;
  else
   preset.sections:=jsonb_build_array(payload->>'kind'); preset.title:=payload->>'kind'; preset.plays:=0;
  end if;
  for section in select jsonb_array_elements_text(preset.sections) loop
   if preset.id is not null and left(section,6)='group:' then
    select jsonb_agg(to_jsonb(q)||jsonb_build_object('passage',m.passage,'audio',
      case when q.kind='listening' and seq>1 then null else coalesce(q.audio,m.audio) end) order by seq)
    into task from (select z.*,row_number() over(order by z.created_at,z.id) seq from public.studio_questions z
       where z.material_id=substring(section from 7)::uuid and z.is_published and z.kind in ('reading','listening')) q
    join public.studio_material m on m.id=q.material_id;
    if task is null then raise exception 'No published questions for this group'; end if;
    tasks:=tasks||task;
    continue;
   end if;
   select to_jsonb(q)||jsonb_build_object('passage',m.passage,'audio',coalesce(q.audio,m.audio))
   into task from public.studio_questions q left join public.studio_material m on m.id=q.material_id
   where q.is_published and q.kind=section and (preset.id is not null or payload->>'level'='any' or q.difficulty=payload->>'level')
   order by random() limit 1;
   if task is null then raise exception 'No published exercise for this selection. Try any difficulty.'; end if;
   tasks:=tasks||jsonb_build_array(task);
  end loop;
  if jsonb_array_length(tasks)>60 or octet_length(tasks::text)>512000 then raise exception 'Preset exceeds session capacity'; end if;
  insert into pilot.sessions(student,title,exam,snapshot,plays) values(uid,preset.title,preset.id is not null,tasks,preset.plays) returning * into s;
 else
  select * into s from pilot.sessions where student=uid and id=(payload->>'id')::uuid for update;
  if not found then raise exception 'Session unavailable'; end if;
 end if;
 if action='delete' then
  delete from pilot.sessions where id=s.id and student=uid;
  return '{}';
 end if;
 if s.completed is null and s.created_at<now()-interval '24 hours' then raise exception 'Session expired. Start a new exercise.'; end if;
 task:=s.snapshot->s.pos;
 ts:=clock_timestamp();
 if action in ('begin','play','answer') and (payload->>'pos')::int is distinct from s.pos then raise exception 'Step changed. Resume your session.'; end if;
 if task is not null and action='play' and s.begins is null then
  if s.exam and s.played>=s.plays then raise exception 'Playback limit reached'; end if;
  sound:=task->>'audio';
  update pilot.sessions set played=played+1 where id=s.id returning * into s;
 elsif task is not null and action='begin' and s.begins is null then
  if task->>'audio' is not null and s.played=0 then raise exception 'Play the prompt before beginning'; end if;
  update pilot.sessions set begins=ts+make_interval(secs=>(task->>'prep')::int),
    deadline=ts+make_interval(secs=>(task->>'prep')::int+(task->>'seconds')::int) where id=s.id returning * into s;
 elsif action='answer' and s.begins is not null then
  if ts<s.begins then raise exception 'Preparation in progress'; end if;
  reply:=case when ts<=s.deadline+interval '2 seconds' then left(trim(payload->>'answer'),4000) end;
  insert into pilot.responses(session_id,pos,response,correct) values(s.id,s.pos,reply,
   case when jsonb_array_length(task->'choices')>0 then coalesce((task->'answers') ? reply,false) end);
  update pilot.sessions set pos=pos+1,begins=null,deadline=null,played=0,
    completed=case when pos+1=jsonb_array_length(snapshot) then ts end where id=s.id returning * into s;
  task:=s.snapshot->s.pos;
 end if;
 if s.completed is not null then
  select jsonb_agg(jsonb_build_object('task',s.snapshot->r.pos,'answer',response,'correct',correct) order by r.pos)
    into result from pilot.responses r where session_id=s.id;
 end if;
 return jsonb_build_object('id',s.id,'exam',s.exam,'title',s.title,'pos',s.pos,'total',jsonb_array_length(s.snapshot),
  'version',s.version,'plays',s.plays,'played',s.played,'sound',sound,'now',ts,'begins',s.begins,'deadline',s.deadline,
  'task',(task-array['audio','answers','explanation'])||jsonb_build_object('listen',task->>'audio' is not null),'result',result);
end $$;
revoke all on function public.studio from public,anon;
grant execute on function public.studio to authenticated;
