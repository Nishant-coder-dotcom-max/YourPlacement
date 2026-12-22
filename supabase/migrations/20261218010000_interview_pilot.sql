begin;
create table public.interview_limits (
 id integer primary key check (id=1),
 enabled boolean not null default false,
 voice boolean not null default false,
 minutes integer not null default 5 check (minutes in (5,10,15,20,30,45,60)),
 daily integer not null default 1 check (daily between 1 and 5),
 capacity integer not null default 1 check (capacity between 1 and 4),
 project_daily integer not null default 5 check (project_daily between 1 and 50),
 guidance text not null default '' check(length(guidance)<=600)
);
insert into public.interview_limits(id) values(1);
alter table public.interview_limits enable row level security;
revoke all on public.interview_limits from public,anon,authenticated;
grant select,update on public.interview_limits to authenticated;
grant select on public.interview_limits to service_role;
create policy interview_admin on public.interview_limits for all to authenticated
 using (public.has_content_role('admin')) with check (public.has_content_role('admin'));
create trigger interview_settings_audit after update on public.interview_limits
 for each row execute function public.log_content_change();

create table public.interview_sessions (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references auth.users(id) on delete cascade,
 started_at timestamptz not null default now(),
 expires_at timestamptz not null,
 mode text not null check(mode in ('voice','text','speech')),
 status text not null default 'active' check(status in ('active','completed','interrupted','deleted')),
 context jsonb not null,
 turns jsonb not null default '[]' check(jsonb_typeof(turns)='array' and octet_length(turns::text)<=300000),
 report jsonb,
 requests integer not null default 0,
 consent_version text not null default 'free-v1'
);
create index interview_history on public.interview_sessions(student_id,started_at desc);
create index interview_daily on public.interview_sessions(started_at);
alter table public.interview_sessions enable row level security;
revoke all on public.interview_sessions from public,anon,authenticated;
grant select on public.interview_sessions to authenticated;
grant select,update,delete on public.interview_sessions to service_role;
create policy interview_owner on public.interview_sessions for select to authenticated
 using (student_id=auth.uid() and status<>'deleted' and started_at>now()-interval '7 days');

create function public.reserve_interview(candidate uuid,channel text,duration integer,details jsonb)
returns public.interview_sessions language plpgsql security definer set search_path='' as $$
declare cfg public.interview_limits; item public.interview_sessions; today timestamptz:=date_trunc('day',now(),'UTC');
begin
 select * into strict cfg from public.interview_limits where id=1 for update;
 if not cfg.enabled or (channel='voice' and not cfg.voice) or duration not in (5,10,15,20,30,45,60)
    or duration>cfg.minutes or (channel='voice' and duration>10)
    or not exists(select from auth.users where id=candidate and is_anonymous is false and (banned_until is null or banned_until<=now()))
 then raise exception 'Interview unavailable'; end if;
 if exists(select from public.interview_sessions where student_id=candidate and status='active' and expires_at>now())
 or (select count(*) from public.interview_sessions where status='active' and expires_at>now())>=cfg.capacity
 then raise exception 'Interview already active or capacity reached'; end if;
 if (select count(*) from public.interview_sessions where started_at>=today)>=cfg.project_daily
 or (select count(*) from public.interview_sessions where started_at>=today and student_id=candidate)>=cfg.daily
 then raise exception 'Daily interview quota reached (UTC)'; end if;
 insert into public.interview_sessions(student_id,mode,expires_at,context)
 values(candidate,channel,now()+make_interval(mins=>duration),details) returning * into item;
 return item;
end $$;
revoke all on function public.reserve_interview from public,anon,authenticated;
grant execute on function public.reserve_interview to service_role;

-- Scrub history immediately but keep the usage receipt until retention cleanup.
create function public.erase_interview(target uuid) returns void language sql security definer set search_path='' as $$
 update public.interview_sessions set context='{}',turns='[]',report=null,status='deleted'
 where id=target and student_id=auth.uid() and (status<>'active' or expires_at<=now());
$$;
create function public.interview_statistics() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('starts',count(*),'completed',count(*) filter(where status='completed'),
 'active',count(*) filter(where status='active' and expires_at>now()),'requests',coalesce(sum(requests),0))
 from public.interview_sessions where started_at>=date_trunc('day',now(),'UTC') having public.has_content_role('admin');
$$;
revoke all on function public.erase_interview,public.interview_statistics from public,anon;
grant execute on function public.erase_interview,public.interview_statistics to authenticated;
notify pgrst,'reload schema';
commit;
