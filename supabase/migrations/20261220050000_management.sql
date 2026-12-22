create function public.import_studio(items jsonb,preview boolean default true) returns integer
language plpgsql security definer set search_path='' as $$
declare item jsonb; n int:=0;
begin
 if not public.has_content_role('admin') then raise exception 'Administrator required'; end if;
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100 or octet_length(items::text)>500000 then raise exception 'Choose 1 to 100 questions under 500 KB'; end if;
 begin
  for item in select jsonb_array_elements(items) loop
   n:=n+1;
   begin
    insert into public.studio_questions(kind,prompt,audio,material_id,choices,answers,explanation,prep,seconds,difficulty)
    values(item->>'kind',item->>'prompt',nullif(item->>'audio',''),nullif(item->>'material_id','')::uuid,
      coalesce(item->'choices','[]'),coalesce(item->'answers','[]'),item->>'explanation',
      coalesce((item->>'prep')::int,5),coalesce((item->>'seconds')::int,30),coalesce(item->>'difficulty','easy'));
   exception when unique_violation then raise exception 'Row % duplicates a question',n;
    when others then raise exception 'Row % failed validation — %',n,sqlerrm;
   end;
  end loop;
  if preview is distinct from false then raise exception using errcode='P0100'; end if;
 exception when sqlstate 'P0100' then null;
 end;
 return n;
end $$;
revoke all on function public.import_studio from public,anon;
grant execute on function public.import_studio to authenticated;

create table public.studio_assets(
 id uuid primary key default gen_random_uuid(),title text unique not null check(length(trim(title)) between 1 and 180),
 mime text not null check(mime in ('image/png','audio/wav')),body text not null check(octet_length(body)<=1400000),
 created_at timestamptz default now()
);
alter table public.studio_assets enable row level security;
revoke all on public.studio_assets from public,anon,authenticated;
grant select,insert,update,delete on public.studio_assets to authenticated;
create policy manage on public.studio_assets to authenticated using (public.has_content_role('admin')) with check(public.has_content_role('admin'));
create trigger audit after insert or update or delete on public.studio_assets for each row execute function public.log_content_change();
revoke update,delete on public.studio_assets from authenticated;
create function pilot.validate_asset() returns trigger language plpgsql set search_path='' as $$
declare b bytea:=decode(new.body,'base64');
begin
 if new.body !~ '^[A-Za-z0-9+/]+={0,2}$' or octet_length(b) not between 45 and 1048576 then raise exception 'Invalid file size or encoding'; end if;
 if new.mime='image/png' then
  if substring(b from 1 for 16)<>decode('89504e470d0a1a0a0000000d49484452','hex')
    or substring(b from 17 for 4) > decode('00000800','hex') or substring(b from 21 for 4)>decode('00000800','hex')
    or substring(b from length(b)-7)<>decode('49454e44ae426082','hex') then raise exception 'Expected PNG up to 2048 pixels'; end if;
 elsif substring(b from 1 for 4)<>'RIFF'::bytea or substring(b from 9 for 8)<>'WAVEfmt '::bytea
   or substring(b from 21 for 2)<>decode('0100','hex') or substring(b from 37 for 4)<>'data'::bytea
 then raise exception 'Expected canonical PCM WAV'; end if;
 return new;
end $$;
create trigger check_file before insert on public.studio_assets for each row execute function pilot.validate_asset();
alter table public.studio_questions add column asset_id uuid references public.studio_assets;
create function pilot.validate_task() returns trigger language plpgsql set search_path='' as $$
begin
 if new.is_published and exists(select from public.studio_assets where id=new.asset_id and mime='audio/wav') and new.kind not in ('short','story','jumble','repeat','listening') then raise exception 'Attach WAV to a listening task'; end if;
 if new.is_published and new.kind in ('short','story','jumble','repeat','listening') and
  coalesce(nullif(trim(new.audio),''),(select nullif(trim(audio),'') from public.studio_material where id=new.material_id)) is null then raise exception 'Provide narration or a transcript for audio fallback'; end if;
 if new.is_published and new.kind='reading' and not exists(select from public.studio_material where id=new.material_id and length(trim(passage))>0) then raise exception 'Provide a shared passage'; end if;
 if exists(select from jsonb_array_elements(new.choices||new.answers) a where jsonb_typeof(a)<>'string' or length(trim(a#>>'{}'))=0)
 or (select count(distinct x) from jsonb_array_elements_text(new.choices) x)<>jsonb_array_length(new.choices)
 then raise exception 'Use nonblank strings and distinct choices'; end if;
 return new;
end $$;
create trigger validate_task before insert or update on public.studio_questions for each row execute function pilot.validate_task();
create function public.purge_studio() returns bigint language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
 delete from pilot.sessions where created_at<now()-make_interval(days=>(select retention_days from public.platform_config where id=1));
 get diagnostics n=row_count;
 delete from pilot.starts where bucket<now()-interval '2 days';
 delete from pilot.usage where bucket<(now() at time zone 'UTC')::date-2;
 return n;
end $$;
revoke all on function public.purge_studio from public,anon,authenticated;
grant execute on function public.purge_studio to service_role;
create function public.studio_asset(session_id uuid,step int) returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('mime',a.mime,'body',a.body,'alt',a.title)
 from pilot.sessions s join public.studio_assets a on a.id=(s.snapshot->s.pos->>'asset_id')::uuid
 where public.active_student() and s.id=session_id and s.student=auth.uid() and s.pos=step and (a.mime='image/png' or s.played>0 and s.begins is null)
$$;
revoke all on function public.studio_asset from public,anon;
grant execute on function public.studio_asset to authenticated;
notify pgrst,'reload schema';
