begin;

alter table public.company_roles
 add column source_url text check(source_url ~ '^https://[^ ]+$'),
 add column verified_on date,
 add column evidence text not null default 'Practice only' check(evidence in ('Practice only','Verified 2027 campus','Historical','Role dependent','Awaiting confirmation')),
 add column evidence_note text,
 add constraint supported_evidence check(evidence in ('Practice only','Awaiting confirmation') or (source_url is not null and verified_on is not null));
alter table public.recruitment_stages
 add column module text not null default 'auto' check(module in ('auto','topic','arena','studio','mock','interview','soon')),
 add column priority text default 'Core',
 add column question_count int check(question_count>0);

-- Definitions, keys and attempt snapshots are outside the Data API.
create table pilot.simulations(
 id uuid primary key default gen_random_uuid(),
 role_id uuid not null references public.company_roles,
 title text not null check(length(trim(title)) between 1 and 140),
 version integer not null default 1,
 state text not null default 'draft' check(state in ('draft','review','published','archived')),
 sections jsonb not null, unique(role_id,title,version)
);
create table pilot.sittings(
 id uuid primary key default gen_random_uuid(),
 student uuid not null references auth.users on delete cascade,
 template uuid not null references pilot.simulations,
 unique(student,template),
 snapshot jsonb not null,
 started timestamptz not null default clock_timestamp(),
 begins timestamptz not null default clock_timestamp(),
 pos int not null default 0,
 cursor_index int not null default 0,
 answers jsonb not null default '{}',
 flags jsonb not null default '{}',
 runs jsonb not null default '{}',
 elapsed jsonb not null default '[]',
 completed timestamptz
);
alter table pilot.simulations enable row level security;
alter table pilot.sittings enable row level security;
revoke all on pilot.simulations,pilot.sittings from public,anon,authenticated;

create function pilot.validate_sections(doc jsonb) returns void language plpgsql set search_path='' as $$
declare s jsonb; q jsonb; total int:=0;
begin
 if jsonb_typeof(doc) is distinct from 'array' or jsonb_array_length(doc) not between 1 and 24 or octet_length(doc::text)>500000 then raise exception 'Provide 1 to 24 sections'; end if;
 for s in select jsonb_array_elements(doc) loop
   if not coalesce(length(trim(s->>'title'))>0 and (s->>'seconds')::int between 5 and 10800
    and (s->>'feature') in ('communication','aptitude','technical','programming','arena')
    and jsonb_typeof(s->'items')='array' and jsonb_array_length(s->'items') between 1 and 100
    and coalesce((s->>'rapid')::int,0) between 0 and 600
    and (coalesce((s->>'rapid')::int,0)=0 or (s->>'rapid')::int*jsonb_array_length(s->'items') = (s->>'seconds')::int),false)
     then raise exception 'Check section, duration, items and rapid timing'; end if;
   total:=total+(s->>'seconds')::int;
   for q in select jsonb_array_elements(s->'items') loop
     if not coalesce(length(trim(q->>'prompt'))>0 and (q->>'marks')::int between 0 and 1000
       and coalesce((q->>'penalty')::int,0) between 0 and 1000
       and case q->>'kind'
       when 'code' then s->>'feature'='arena' and coalesce((s->>'rapid')::int,0)=0 and length(q->>'problem')>0 and (q->>'marks')::int>0
       when 'writing' then s->>'feature'='communication' and (q->>'marks')::int=0
       when 'speaking' then s->>'feature'='communication' and (q->>'marks')::int=0
       else s->>'feature'<>'arena' and q->>'kind' in ('choice','listening') and (q->>'marks')::int>0
         and (q->>'kind'<>'listening' or (length(q->>'audio')>0 and s->>'feature'='communication'))
         and jsonb_array_length(q->'options') between 2 and 12
         and q->>'key' ~ '^(0|[1-9][0-9]?)$' and (q->>'key')::int between 0 and jsonb_array_length(q->'options')-1
         and not exists(select from jsonb_array_elements_text(q->'options') x where trim(x)='' or x is null)
       end,false) then raise exception 'Invalid or unsupported item in %',s->>'title'; end if;
   end loop;
 end loop;
 if total>21600 then raise exception 'Maximum six hours'; end if;
end $$;

create function pilot.sim_result(a pilot.sittings) returns jsonb language plpgsql stable set search_path='' as $$
declare s jsonb; q jsonb; k text; v jsonb; rowdata jsonb; result jsonb:='[]'; si int:=0; qi int; status text; points int;
begin
 for s in select jsonb_array_elements(a.snapshot) loop
   rowdata:='[]'; qi:=0;
   for q in select jsonb_array_elements(s->'items') loop
     k:=si||'.'||qi; v:=a.answers->k; points:=0;
     if q->>'kind'='code' then
       select case when j.status in ('queued','running','compiling') and j.created<now()-interval '20 minutes' then 'judge_unavailable' else j.status end into status from arena.jobs j where j.owner_id=a.student and j.id=(v->>'job')::uuid and j.mode='submit';
       status:=coalesce(status,'unanswered');
     elsif v is null or trim(a.answers->>k)='' then status:='unanswered';
     elsif q->>'kind' in ('writing','speaking') then status:='unscored';
     elsif a.answers->>k=q->>'key' then status:='correct';
     else status:='incorrect'; points:=-coalesce((q->>'penalty')::int,0); end if;
     if status in ('correct','accepted') then points:=(q->>'marks')::int; end if;
     rowdata:=rowdata||jsonb_build_object('label',q->>'prompt','kind',q->>'kind','status',status,'marks',points,'max',q->'marks',
       'response',case when status='unscored' then v end);
     qi:=qi+1;
   end loop;
   result:=result||jsonb_build_object('title',s->>'title','seconds',s->'seconds','elapsed',a.elapsed->si,'items',rowdata);
   si:=si+1;
 end loop;
 return result;
end $$;

create function pilot.sim_admin(op text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare t pilot.simulations; rid uuid:=(p->>'role')::uuid; new_id uuid;
begin
 if not public.has_content_role('admin') then raise exception 'Administrator required'; end if;
 if op='manage' then
   return jsonb_build_object('templates',coalesce((select jsonb_agg(x order by x.title,x.version desc) from pilot.simulations x),'[]'),
    'examples',(select jsonb_object_agg(doc->>'title',jsonb_build_object('statement',doc->'statement','constraints',doc->'constraints','input',doc->'input','output',doc->'output','samples',doc->'samples')) from arena.problems where state='published'),
    'roles',(select jsonb_agg(jsonb_build_object('id',r.id,'name',c.name||' / '||r.title||' / '||r.hiring_year||' / '||coalesce(r.drive_name,'')) order by c.name) from public.company_roles r join public.companies c on r.company_id=c.id),
    'problems',(select jsonb_agg(doc->>'title') from arena.problems where state='published'),
    'bank',(select jsonb_agg(b) from (select q.id,q.statement prompt,'choice' kind,1 marks,
      (select jsonb_agg(option_text order by display_order) from public.question_options where question_id=q.id) options,
      (select count(*) from public.question_options o where o.question_id=q.id and o.display_order<correct.display_order) key
      from public.questions q join public.question_answer_keys k on q.id=k.question_id
      join public.question_options correct on correct.question_id=q.id and correct.option_key=k.answer_config->>'option_key'
      where q.is_published and q.question_type='mcq' and q.statement ilike '%'||coalesce(left(p->>'query',80),'')||'%' order by q.id limit 100) b));
 end if;
 if op='analytics' then
   return coalesce((select jsonb_agg(x) from (select a.student,a.started,a.completed,a.pos,case when a.completed is not null then pilot.sim_result(a) end result
     from pilot.sittings a where template=(p->>'id')::uuid order by a.started desc limit 200) x),'[]');
 end if;
 perform pg_advisory_xact_lock(hashtextextended('yourplacement.sim_admin',0));
 select * into t from pilot.simulations where id=(p->>'id')::uuid for update;
 if op='save' then
   if jsonb_typeof(p->'sections') is distinct from 'array' or octet_length((p->'sections')::text)>500000
     or exists(select from jsonb_array_elements(p->'sections') s where jsonb_typeof(s->'items') is distinct from 'array')
     then raise exception 'Invalid draft sections'; end if;
   if t.state='draft' then
     update pilot.simulations set sections=p->'sections',title=p->>'title',role_id=rid where id=t.id returning id into new_id;
   else
     insert into pilot.simulations(role_id,title,sections,version)
     select rid,p->>'title',p->'sections',coalesce(max(version),0)+1 from pilot.simulations where role_id=rid and title=p->>'title' returning id into new_id;
   end if;
 elsif (t.state='draft' and op='review') or (t.state='review' and op in ('published','draft')) or (op='archived' and t.state<>'archived') then
   if op in ('review','published') then perform pilot.validate_sections(t.sections); end if;
   if op='published' then
    if not exists(select from public.company_roles r join public.companies c on c.id=r.company_id
      where r.id=t.role_id and r.is_published and c.is_published) then raise exception 'Publish the company and role first'; end if;
    if exists(select from jsonb_array_elements(t.sections) s,jsonb_array_elements(s->'items') q where q->>'kind'='code' and
      not exists(select from arena.problems where state='published' and doc->>'title'=q->>'problem')) then raise exception 'Attach a published Arena problem'; end if;
    update pilot.simulations set state='archived' where role_id=t.role_id and title=t.title and state='published';
   end if;
   update pilot.simulations set state=op where id=t.id returning id into new_id;
 else raise exception 'Invalid template transition'; end if;
 insert into public.admin_audit_log(actor_id,operation,resource,record_key) values(auth.uid(),op,'simulations',jsonb_build_object('id',new_id));
 return to_jsonb(new_id);
end $$;
create function public.simulation(op text,p jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); tid uuid:=(p->>'id')::uuid; a pilot.sittings; t pilot.simulations; c uuid;
 s jsonb; q jsonb; keypath text; safe jsonb; deadline timestamptz; stamp timestamptz; cutoff timestamptz;
 problem arena.problems; si int; qi int; idx int; rapid int; job uuid; retry_key text; features text[]:='{}'; f text; code boolean:=false;
begin
 if op is null then raise exception 'Missing operation'; end if;
 if u is null or not public.active_student() then raise exception 'Active account required'; end if;
 if op in ('manage','save','review','draft','published','archived','analytics') then return pilot.sim_admin(op,p); end if;
 if op='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'title',v.title,'version',v.version,'company',co.id,'name',co.name,
    'role',r.id,'roleName',r.title,'started',at.started,'completed',at.completed,'pos',at.pos,
    'allowed',pilot.allowed(u,'mock') and not exists(select from jsonb_array_elements(v.sections) z where not pilot.allowed(u,z->>'feature')),
    'plan',(select jsonb_agg(jsonb_build_object('title',z->>'title','seconds',z->'seconds','optional',z->'optional','count',jsonb_array_length(z->'items'))) from jsonb_array_elements(v.sections) z))
    order by v.title,v.version desc)
    from pilot.simulations v join public.company_roles r on r.id=v.role_id join public.companies co on co.id=r.company_id
    left join pilot.sittings at on at.student=u and at.template=v.id
    where (at.id is not null or (v.state='published' and co.is_published and r.is_published and pilot.allowed(u,'company',co.id)))
    and (p->>'company' is null or co.id=(p->>'company')::uuid) and (tid is null or v.id=tid)),'[]');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,31));
 select * into a from pilot.sittings where template=tid and student=u for update;
 select * into t from pilot.simulations where id=tid;
 select r.company_id into c from public.company_roles r join public.companies co on co.id=r.company_id where r.id=t.role_id and r.is_published and co.is_published;
 if a.completed is not null then return jsonb_build_object('result',pilot.sim_result(a)); end if;
 if op not in ('resume','start','answer','submit','flag','run','next','skip','forward') then raise exception 'Unknown operation'; end if;
 if c is null or not pilot.allowed(u,'company',c) or not pilot.allowed(u,'mock') then raise exception 'Company and full mock access required'; end if;
 if a.id is null then
   if op is distinct from 'start' or t.state is distinct from 'published' then raise exception 'No active simulation'; end if;
   perform pilot.validate_sections(t.sections);
   si:=0;
   for s in select jsonb_array_elements(t.sections) loop
     f:=s->>'feature';
     if not pilot.allowed(u,f) then raise exception 'Full % access required',f; end if;
     if not f=any(features) and f<>'arena' then perform pilot.consume(u,f); features:=array_append(features,f); end if;
     qi:=0;
     for q in select jsonb_array_elements(s->'items') loop
       if q->>'kind'='code' then
         select * into problem from arena.problems where state='published' and doc->>'title'=q->>'problem';
         if not found then raise exception 'Required Arena problem unavailable. No attempt charged.'; end if;
         code:=true;
         t.sections:=jsonb_set(t.sections,array[si::text,'items',qi::text],q||jsonb_build_object('id',problem.id,'revision',problem.revision));
       end if;
       qi:=qi+1;
     end loop;
     si:=si+1;
   end loop;
   if code and not exists(select from arena.settings where enabled and cardinality(languages)>0 and seen>clock_timestamp()-interval '45 seconds')
     then raise exception 'Arena is offline. No attempt charged.'; end if;
   perform pilot.consume(u,'mock');
   insert into pilot.sittings(student,template,snapshot) values(u,tid,t.sections) returning * into a;
 end if;
 stamp:=clock_timestamp();
 loop
   s:=a.snapshot->a.pos;
   if s is null then a.completed:=a.begins; exit; end if;
   rapid:=coalesce((s->>'rapid')::int,0);
   deadline:=a.begins+make_interval(secs=>case when rapid>0 then rapid*jsonb_array_length(s->'items') else (s->>'seconds')::int end);
   if stamp<deadline and not (op in ('next','skip') and (p->>'pos')::int is not distinct from a.pos) then exit; end if;
   if stamp<deadline and op='skip' and not coalesce((s->>'optional')::boolean,false) then raise exception 'Required section'; end if;
   cutoff:=least(stamp,deadline);
   a.elapsed:=a.elapsed||to_jsonb(ceil(extract(epoch from cutoff-a.begins))::int);
   a.pos:=a.pos+1; a.begins:=cutoff; a.cursor_index:=0;
 end loop;
 if a.completed is null then
   if not pilot.allowed(u,s->>'feature') then raise exception 'Section access expired'; end if;
   idx:=case when rapid>0 then floor(extract(epoch from stamp-a.begins)/rapid)::int else -1 end;
   if rapid=0 and (s->>'free')::boolean is false then
     if op='forward' and (p->>'pos')::int=a.pos and (p->>'index')::int=a.cursor_index
       and a.cursor_index+1<jsonb_array_length(s->'items') then a.cursor_index:=a.cursor_index+1; end if;
     idx:=a.cursor_index;
   end if;
   if op in ('answer','flag','run','submit') then
     qi:=(p->>'index')::int;
     if a.pos is distinct from (p->>'pos')::int or qi is null or qi<0 or qi>=jsonb_array_length(s->'items') or (idx>=0 and idx<>qi)
       then raise exception 'Question closed. Refresh the attempt.'; end if;
     q:=s->'items'->qi; keypath:=a.pos||'.'||qi;
     if op='flag' and idx=-1 then a.flags:=jsonb_set(a.flags,array[keypath],to_jsonb(coalesce((p->>'value')::boolean,false)));
     elsif op='answer' and q->>'kind'<>'code' then
       if jsonb_typeof(p->'value') is distinct from 'string' or length(p->>'value')>5000 or
         (q->>'kind' in ('choice','listening') and not (p->>'value' ~ '^[0-9]{1,2}$' and (p->>'value')::int<jsonb_array_length(q->'options'))) then raise exception 'Invalid response'; end if;
       a.answers:=jsonb_set(a.answers,array[keypath],p->'value');
     elsif op in ('run','submit') and q->>'kind'='code' then
       -- Generate a new Arena request on the server. A previously graded job can never be attached by the client.
       if a.answers->keypath->>'request'=p->>'request' and op='submit' then return a.answers->keypath->'job'; end if;
       if a.answers->keypath->>'job' is not null then raise exception 'Final submission already received'; end if;
       if p->>'request' is null then raise exception 'Request ID required'; end if;
       retry_key:=keypath||'.'||(p->>'request')::uuid;
       if op='run' and a.runs?retry_key then return a.runs->retry_key; end if;
       job:=(public.arena_api(op,jsonb_build_object('id',q->'id','revision',q->'revision','source',p->>'source','lang',p->>'lang',
        'input','','request',gen_random_uuid()))#>>'{}')::uuid;
       if op='run' then
        update pilot.sittings set runs=jsonb_set(a.runs,array[retry_key],to_jsonb(job)) where id=a.id;
       else
        update pilot.sittings set answers=jsonb_set(a.answers,array[keypath],jsonb_build_object('job',job,'request',p->>'request')) where id=a.id;
       end if;
       return to_jsonb(job);
     else raise exception 'Invalid action'; end if;
   end if;
   select jsonb_agg((x-'key'-'id'-'revision')||jsonb_build_object('index',n-1,'ref',case when x->>'kind'='code' then x->'id' end,
    'answer',a.answers->(a.pos||'.'||(n-1)),'flag',a.flags->(a.pos||'.'||(n-1))) order by n)
    into safe from jsonb_array_elements(s->'items') with ordinality items(x,n) where idx=-1 or idx=n-1;
 end if;
 update pilot.sittings set pos=a.pos,cursor_index=a.cursor_index,begins=a.begins,completed=a.completed,answers=a.answers,flags=a.flags,elapsed=a.elapsed where id=a.id;
 if a.completed is not null then return jsonb_build_object('result',pilot.sim_result(a)); end if;
 return jsonb_build_object('pos',a.pos,'title',s->>'title','items',safe,'now',stamp,'deadline',deadline,
  'until',case when rapid>0 then a.begins+make_interval(secs=>rapid*(idx+1)) end,'count',jsonb_array_length(s->'items'),'optional',s->'optional','free',coalesce((s->>'free')::boolean,true));
end $$;
revoke all on function pilot.sim_admin(text,jsonb),pilot.sim_result(pilot.sittings),pilot.validate_sections(jsonb),public.simulation(text,jsonb) from public,anon,authenticated;
grant execute on function public.simulation(text,jsonb) to authenticated;

-- Resolve company IDs at migration time. Existing tracks and attempts are left intact.
do $seed$
declare
 bank jsonb:=$bank${
 "apt": {
  "title": "Quantitative aptitude & reasoning",
  "feature": "aptitude",
  "seconds": 420,
  "items": [
   {
    "kind": "choice",
    "prompt": "An order rises 20% in value, then falls by 15%. What is the net change?",
    "options": [
     "5% gain",
     "2% gain",
     "2% loss",
     "No change"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "A alone finishes in 12 hours, B in 18. After 4 hours together, how long will A need alone?",
    "options": [
     "4 h",
     "5 h",
     "5 h 20 min",
     "6 h"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Four demos A, B, C, D occupy consecutive slots. A precedes B, C immediately follows B and D is not last. Which must be last?",
    "options": [
     "A",
     "B",
     "C",
     "D"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "A bag holds 3 gold and 5 blue counters. Draw two without replacement. Given at least one gold, what is the probability of two gold?",
    "options": [
     "1/6",
     "3/28",
     "1/3",
     "2/7"
    ],
    "key": 0,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "The mean of five integers is 18. Replace one number with 32 and the mean rises to 21. Which number left?",
    "options": [
     "15",
     "16",
     "17",
     "18"
    ],
    "key": 2,
    "marks": 2
   }
  ]
 },
 "verbal": {
  "title": "Reading, grammar & vocabulary",
  "feature": "aptitude",
  "seconds": 240,
  "items": [
   {
    "kind": "choice",
    "prompt": "A lab shortened the test suite by removing checks that never failed. Next month two regressions escaped. The report recommends measuring risk before removing checks. What is the main recommendation?",
    "options": [
     "Remove all passing checks",
     "Assess coverage before shortening tests",
     "Double runtime",
     "Ignore rare errors"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Choose the grammatically correct revision.",
    "options": [
     "Each of the demos have a log.",
     "Each of the demos has a log.",
     "Each of the demos having a log."
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which word means to reduce the severity of a risk?",
    "options": [
     "Mitigate",
     "Elevate",
     "Imitate",
     "Initiate"
    ],
    "key": 0,
    "marks": 2
   }
  ]
 },
 "rapid": {
  "title": "Rapid word selection",
  "feature": "aptitude",
  "seconds": 36,
  "items": [
   {
    "kind": "choice",
    "prompt": "The team must ___ the new limits.",
    "options": [
     "comply with",
     "comply to",
     "comply on"
    ],
    "key": 0,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "The logs are consistent ___ our hypothesis.",
    "options": [
     "for",
     "to",
     "with"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "We need a ___ explanation, brief and precise.",
    "options": [
     "lengthy",
     "concise",
     "remote"
    ],
    "key": 1,
    "marks": 2
   }
  ],
  "rapid": 12
 },
 "writing": {
  "title": "Email & descriptive writing",
  "feature": "communication",
  "seconds": 600,
  "items": [
   {
    "kind": "writing",
    "prompt": "Write a concise client email about a delayed accessibility fix. State the impact, workaround and next update time.",
    "marks": 0
   },
   {
    "kind": "writing",
    "prompt": "Explain to a new teammate why the release needs a rollback plan. Use one example and a clear next step.",
    "marks": 0
   }
  ]
 },
 "communication": {
  "title": "Listening, grammar & speaking",
  "feature": "communication",
  "seconds": 300,
  "items": [
   {
    "kind": "listening",
    "prompt": "Listen to the update. Which task must finish first?",
    "options": [
     "Publish release notes",
     "Confirm the backup",
     "Schedule a demo"
    ],
    "key": 1,
    "marks": 2,
    "audio": "Before publishing release notes, confirm the backup. We will schedule a demo tomorrow."
   },
   {
    "kind": "choice",
    "prompt": "The project, together with its tests, ___ ready.",
    "options": [
     "are",
     "is",
     "be"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "speaking",
    "marks": 0,
    "prompt": "Brief a manager on a missed milestone. State the problem, your contribution and the recovery plan. Review your recording and submit a transcript."
   }
  ]
 },
 "judgement": {
  "title": "Situational judgement",
  "feature": "technical",
  "seconds": 180,
  "items": [
   {
    "kind": "choice",
    "prompt": "A report is due today but two source totals disagree. Which first action best protects accuracy and delivery?",
    "options": [
     "Average them silently",
     "Notify the owner, trace the discrepancy and agree a checkpoint",
     "Drop both totals"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Your teammate has not responded to a critical review. What protects quality?",
    "options": [
     "Merge without review",
     "Delete the change",
     "Request a backup reviewer and explain the deadline"
    ],
    "key": 2,
    "marks": 2
   }
  ]
 },
 "sql": {
  "title": "SQL & data interpretation",
  "feature": "technical",
  "seconds": 180,
  "items": [
   {
    "kind": "choice",
    "prompt": "Which expression counts distinct non-null department codes?",
    "options": [
     "COUNT(*)",
     "COUNT(DISTINCT code)",
     "SUM(code)"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which clause filters grouped rows after aggregation?",
    "options": [
     "WHERE",
     "ORDER BY",
     "HAVING",
     "JOIN"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Two customers have 0 and 3 orders. How many rows in customers LEFT JOIN orders on customer id?",
    "options": [
     "2",
     "3",
     "4",
     "6"
    ],
    "key": 2,
    "marks": 2
   }
  ]
 },
 "coding": {
  "title": "Coding challenge",
  "feature": "arena",
  "seconds": 3600,
  "items": [
   {
    "kind": "code",
    "problem": "Lower dispatch median",
    "prompt": "Lower dispatch median",
    "marks": 20
   }
  ]
 },
 "code": {
  "title": "Coding assessment",
  "feature": "arena",
  "seconds": 5400,
  "items": [
   {
    "kind": "code",
    "problem": "Reserve battery",
    "prompt": "Reserve battery",
    "marks": 20
   },
   {
    "kind": "code",
    "problem": "Distinct window",
    "prompt": "Distinct window",
    "marks": 20
   }
  ]
 },
 "java": {
  "title": "Java & SQL cluster",
  "feature": "technical",
  "seconds": 360,
  "items": [
   {
    "kind": "choice",
    "prompt": "A Java HashMap key changes a field used by hashCode after insertion. What can happen?",
    "options": [
     "Lookup can fail",
     "The JVM always rehashes automatically",
     "Compilation fails"
    ],
    "key": 0,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which language feature allows selecting an overridden method at runtime?",
    "options": [
     "Overloading",
     "Dynamic dispatch",
     "Static import"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which expression counts distinct non-null department codes?",
    "options": [
     "COUNT(*)",
     "COUNT(DISTINCT code)",
     "SUM(code)"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which clause filters grouped rows after aggregation?",
    "options": [
     "WHERE",
     "ORDER BY",
     "HAVING",
     "JOIN"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Two customers have 0 and 3 orders. How many rows in customers LEFT JOIN orders on customer id?",
    "options": [
     "2",
     "3",
     "4",
     "6"
    ],
    "key": 2,
    "marks": 2
   }
  ]
 },
 "tech": {
  "title": "Pseudocode, debugging & SQL",
  "feature": "technical",
  "seconds": 300,
  "items": [
   {
    "kind": "choice",
    "prompt": "Set x to 2. Repeat three times: x = 2 × x − 1. What is x?",
    "options": [
     "7",
     "8",
     "9",
     "15"
    ],
    "key": 2,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "A loop reads a zero-based array of n elements while i <= n. Starting at 0, which final index is invalid?",
    "options": [
     "n−1",
     "n",
     "0"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which expression counts distinct non-null department codes?",
    "options": [
     "COUNT(*)",
     "COUNT(DISTINCT code)",
     "SUM(code)"
    ],
    "key": 1,
    "marks": 2
   },
   {
    "kind": "choice",
    "prompt": "Which clause filters grouped rows after aggregation?",
    "options": [
     "WHERE",
     "ORDER BY",
     "HAVING",
     "JOIN"
    ],
    "key": 2,
    "marks": 2
   }
  ]
 }
}$bank$;
 rec record; rid uuid; sid uuid; seq int; unit text; section jsonb; plan jsonb; route text; topic text; title text; category text;
begin
 for rec in
  select c.id,c.name,c.slug,m.* from public.companies c left join (values
    ('tcs','NQT · Prime, Digital or Ninja','Historical','2024–26 drive only. Numerical, verbal and reasoning took 25 min each, advanced quantitative and reasoning 25 min, advanced coding 90 min, then interviews by performance. The 60% academic minimum, full-time degrees and no pending backlog rule belong to that drive only.','apt verbal rapid writing code','https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring'),
    ('cognizant','GenC · Java and SQL practice','Role dependent','GenC screening can lead to communication, aptitude and/or technical assessment before interviews. The order and skill cluster below are practice choices.','communication apt java code','https://careers.cognizant.com/india-en/pathways-to-cognizant/genc-program'),
    ('capgemini','India graduate technology','Role dependent','Typical fresher journey includes aptitude, coding or technical evaluation, group discussion for some roles, technical and HR interviews.','apt verbal tech coding group','https://www.capgemini.com/in-en/careers/join-capgemini/recruitment-process/'),
    ('accenture','Early career software','Role dependent','Technical assessments may inform interview selection. Only some exercises provide an AI assistant. Follow the invitation.','judgement tech coding communication','https://www.accenture.com/in-en/careers/explore-careers/area-of-interest/journey-to-accenture'),
    ('infosys','Graduate engineering','Verified 2027 campus','CBIT, 2027 graduates only. The placement cell lists a pre-placement talk and online assessment. Internal test sections were not confirmed.','apt verbal tech writing','https://www.cbit.ac.in/wp-content/uploads/2019/12/Infosys-Pre-Placement-Talk-Online-Assessment-Placement-Circular-on-09.11.2026.pdf'),
    ('wipro','Elite · engineering practice','Awaiting confirmation','The early careers page identifies Elite. Check the specific intake for the assessment pattern.','apt writing coding','https://careers.wipro.com/content/Early-Careers/?locale=en_US'),
    ('deloitte','US–India offices · analyst practice','Verified 2027 campus','CBIT notice dated 30 October 2026 lists a virtual assessment for selected BE branches. The window is not the exam duration. Analyst is a practice target.','apt judgement sql writing','https://www.cbit.ac.in/wp-content/uploads/2019/12/Deloitte-US-India-Online-Assessment-Virtual-Mode-Placement-Circular-on-30.10.2026.pdf'),
    ('ey','Graduate analyst practice','Role dependent','Interviews may be accompanied by a written assessment. Details vary by service line, country and role.','judgement writing verbal','https://www.ey.com/en_in/careers/how-we-hire'),
    ('pwc','AC India · associate practice','Role dependent','The campus guide covers interviews and project preparation. Individual experiences are not a fixed round sequence.','sql judgement writing','https://jobs-ta.pwc.com/global/en/ACs-in-India-Entry-Level-Campus-Recruitment-Process'),
    ('ltimindtree','Graduate Engineer Trainee','Historical','Dronacharya 2025 batch notice lists logical, aptitude, technical and English testing, coding, technical and HR interviews. The drive date conflicts with the notice year.','apt tech verbal coding','https://gnindia.dronacharya.info/Downloads/Placements/On-Campus-Notice-LTI-Mindtree-2025-24022025.pdf'),
    ('ibm','Software engineering practice','Verified 2027 campus','CBIT notice dated 7 September 2026 lists a talk and online exam on 8 September for registered students in selected engineering and MCA courses. Sections and role remain unconfirmed.','tech coding verbal','https://www.cbit.ac.in/wp-content/uploads/2019/12/IBM-PPT-Online-Exam-Virtual-Mode-Placement-Circular-on-08.09.2026.pdf'),
    ('epam','CBIT engineering and MCA practice','Verified 2027 campus','CBIT 2027 shortlist after online exam. Campus notice lists talk, in-person coding, group discussion and technical, manager and HR interviews for specified BE branches and MCA.','tech coding group','https://www.cbit.ac.in/wp-content/uploads/2019/12/EPAM-PPT-In-Person-Coding-G.D.-Technical-Manager-and-HR-Interviews-Placement-Circular-on-21-22.11.2026.pdf'),
    ('tech-mahindra','Graduate technology practice','Awaiting confirmation','The candidate manual documents assessment tools. It does not establish a 2027 graduate sequence.','apt communication tech writing','https://recruitprox.techmahindra.com/AboutUs/CandidateManual'),
    ('hcltech','AMP · Ascend practice','Role dependent','Ascend lists cognitive testing (~90 min), technical or coding (60–90 min), spoken and listening English for qualifiers, then technical and HR interviews. No 2027 intake assumed.','apt verbal coding communication','https://www.hcltech.com/careers/campus-hiring'),
    ('sasken','Embedded software practice','Verified 2027 campus','CBIT notice dated 24 September 2026 lists a talk, online assessment and group discussion for registered students on 25 September. Embedded software and coding are practice choices.','tech apt coding group','https://www.cbit.ac.in/wp-content/uploads/2019/12/Sasken-Technologies-PPT-Online-Assessment-GD-Placement-Circular-on-25.09.2026-1.pdf'),
    ('greenwave','Graduate practice','Awaiting confirmation','No uniquely matched employer and drive. Confirm the employer with the placement cell.','apt tech writing',null)
  ) m(code,role_name,certainty,note,steps,source) on lower(c.slug)=m.code
    or (c.slug='n' and lower(trim(c.name))='greenwave' and m.code='greenwave')
  where c.is_published and c.archived_at is null
 loop
   insert into public.company_roles(company_id,title,hiring_year,drive_name,description,is_published,source_url,verified_on,evidence,evidence_note)
    values(rec.id,coalesce(rec.role_name,'Graduate technology practice'),2027,'YourPlacement practice',
    'Study plan for 2027 graduates. Check the invitation for the actual role and eligibility.',true,rec.source,
    case when rec.source is not null then date '2026-12-22' end,coalesce(rec.certainty,'Awaiting confirmation'),rec.note)
    on conflict do nothing returning id into rid;
   if rid is null then continue; end if;
   plan:='[]'; seq:=0;
   foreach unit in array string_to_array(coalesce(rec.steps,'apt tech writing')||' interview',' ') loop
     seq:=seq+1; section:=bank->unit;
     route:=case unit when 'group' then 'soon' when 'interview' then 'interview' when 'communication' then 'studio' when 'writing' then 'studio'
       when 'coding' then 'arena' when 'code' then 'arena' when 'judgement' then 'mock' else 'topic' end;
     title:=coalesce(section->>'title',case when unit='group' then 'Group discussion' else 'Interview preparation' end);
     topic:=case unit when 'apt' then 'Percentages' when 'verbal' then 'Reading comprehension' when 'rapid' then 'Vocabulary' when 'tech' then 'Debugging'
       when 'java' then 'Java' when 'sql' then 'SQL' end;
     category:=case when route='interview' then 'hr' when route='arena' then 'coding' when route in ('studio','soon') then 'communication'
       when unit='apt' then 'aptitude' when unit in ('rapid','verbal') then 'communication' else 'technical' end;
     insert into public.recruitment_stages(company_role_id,stage_order,title,description,module,round_type,priority)
     values(rid,seq,title,case route when 'interview' then 'Prepare a project example, technical trade-offs, teamwork and career motivation.'
      when 'soon' then 'Practise clear arguments and building on others’ ideas. Multi-participant discussions are unavailable.'
      when 'arena' then 'Practise arrays, edge cases and runtime analysis. Choose a supported language.'
      when 'studio' then 'Practise concise workplace English, structure and clarity.'
      when 'mock' then 'Weigh stakeholder needs, accuracy and deadlines in the company mock.'
      else 'Start with '||topic||' and apply the concept in the timed mock.' end,route,category,case when unit='rapid' then 'Extension' else 'Core' end) returning id into sid;
     if topic is not null then
       insert into public.recruitment_stage_topics(recruitment_stage_id,batch_id,topic_id)
        select sid,bt.batch_id,bt.topic_id from public.batch_topics bt join public.topics tp on tp.id=bt.topic_id join public.batches b on b.id=bt.batch_id
        where lower(tp.title)=lower(topic) and b.is_published and tp.is_published order by bt.topic_order limit 1;
     end if;
     if section is not null then plan:=plan||section; end if;
   end loop;
   perform pilot.validate_sections(plan);
   insert into pilot.simulations(role_id,title,sections,state) values(rid,rec.name||' Mock Test - 1',plan,'published');
   if rec.code='tcs' then
    insert into pilot.simulations(role_id,title,sections,state) values(rid,rec.name||' Mock Test - 2',jsonb_build_array(bank->'apt',bank->'verbal',bank->'tech',bank->'communication',
    jsonb_set(bank->'code','{items}',jsonb_build_array(bank->'coding'->'items'->0,'{"kind":"code","prompt":"Balanced cargo","problem":"Balanced cargo","marks":20}'::jsonb))),'published');
   end if;
 end loop;
end $seed$;

-- A leased worker may report phases. No student, source or test content crosses this boundary.
alter table arena.jobs add column judge_phase text;
create function public.arena_phase(jid uuid,token uuid,phase text) returns void language plpgsql
 security definer set search_path='' as $$
begin
 if phase not in ('preparing','public','hidden','evaluating','saving') then raise exception 'Unknown phase'; end if;
 update arena.jobs set judge_phase=phase where id=jid and lease=token and expires>clock_timestamp()
 and status in ('running','compiling') and (phase<>'hidden' or mode in ('submit','validate'));
end $$;
revoke all on function public.arena_phase(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.arena_phase(uuid,uuid,text) to placement_judge;

-- Preserve the existing public dispatcher identity, plan checks and owner-filtered projection.
create or replace function public.arena_api(action text,data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare doc jsonb; info jsonb;
begin
 if action in ('run','custom','submit') then
   perform pilot.require_feature(auth.uid(),'arena');
   if not public.has_access('arena',(data->>'id')::uuid) then raise exception 'package_restricted'; end if;
 end if;
 doc:=pilot.arena_api(action,data);
 if action='library' and not public.has_access('arena') then
   return jsonb_set(doc,'{problems}',coalesce((select jsonb_agg(x) from jsonb_array_elements(doc->'problems') x
     where public.has_access('arena',(x->>'id')::uuid)),'[]'))||'{"limited":true}'::jsonb;
 end if;
 if action='job' and doc->0->>'status' in ('queued','running','compiling') then
   select jsonb_build_object('phase',case when j.status='running' or j.judge_phase='preparing' then j.judge_phase end,
    'ahead',case when j.status='queued' then (select count(*) from arena.jobs k where k.created<j.created and k.status in ('queued','running','compiling')) end)
    into info from arena.jobs j where j.id=(doc->0->>'id')::uuid and j.owner_id=auth.uid();
   if info is not null then doc:=jsonb_set(doc,'{0}',(doc->0)||info); end if;
 end if;
 return doc;
end $$;
notify pgrst,'reload schema';
commit;
