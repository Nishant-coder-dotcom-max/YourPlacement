-- Fixture settlement only. No PostgREST role has access to either writer.
create table pilot.orders(
 id uuid primary key default gen_random_uuid(),student uuid not null references auth.users,
 request uuid not null,version uuid not null references pilot.package_versions,
 provider_order text unique not null default ('test_'||gen_random_uuid()::text),
 amount int not null check(amount>0),credit int not null check(credit>=0),
 currency text not null default 'INR' check(currency='INR'),
 status text not null default 'pending' check(status in ('pending','failed','captured','refunded','review')),
 membership uuid unique references public.memberships,created_at timestamptz not null default now(),
 unique(student,request)
);
create unique index pending_order on pilot.orders(student) where status='pending';
create table pilot.transactions(
 payment text primary key, order_id uuid unique not null references pilot.orders, reference text,
 created_at timestamptz not null default now()
);
create table pilot.events(id uuid primary key, order_id uuid not null references pilot.orders,
 payment text not null,status text not null, received timestamptz not null default now());
create index order_events on pilot.events(order_id,received);
create table pilot.refunds(id uuid primary key default gen_random_uuid(),payment text unique not null references pilot.transactions,
 event uuid unique not null references pilot.events, amount int not null check(amount>0),created_at timestamptz default now());
alter table pilot.orders enable row level security;
alter table pilot.transactions enable row level security;
alter table pilot.events enable row level security;
alter table pilot.refunds enable row level security;

create function pilot.test_order(u uuid,plan uuid,k uuid) returns jsonb language plpgsql set search_path='' as $$
declare p public.packages; o pilot.orders; quote jsonb;
begin
 if current_setting('pilot.test_payments',true) is distinct from 'enabled' or u is distinct from auth.uid()
   or not public.active_student() or not exists(select from public.platform_config where mode='freemium') then raise exception 'Checkout disabled'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,31));
 select * into o from pilot.orders where student=u and request=k;
 if found then
  if not exists(select from pilot.package_versions where id=o.version and package_id=plan) then raise exception 'Idempotency conflict'; end if;
  return to_jsonb(o);
 end if;
 select * into strict p from public.packages where id=plan and is_published for share;
 select x into quote from jsonb_array_elements(public.my_membership()->'plans') x where x->>'id'=plan::text;
 if (quote->>'eligible')::boolean is not true then raise exception 'Already covered'; end if;
 if p.paise<=(quote->>'credit')::int then raise exception 'Manual credit review required'; end if;
 insert into pilot.orders(student,request,version,amount,credit) values(u,k,p.revision,p.paise-(quote->>'credit')::int,(quote->>'credit')::int) returning * into o;
 return to_jsonb(o);
end $$;

create function pilot.test_event(e jsonb) returns text language plpgsql set search_path='' as $$
declare o pilot.orders; event_id uuid:=(e->>'event')::uuid; pid text:=e->>'payment'; state text:=e->>'status'; plan public.packages; mid uuid;
begin
 if current_setting('pilot.test_payments',true) is distinct from 'enabled' then raise exception 'Checkout disabled'; end if;
 select * into strict o from pilot.orders where id=(e->>'order')::uuid for update;
 perform pg_advisory_xact_lock(hashtextextended(o.student::text,31));
 if e->>'providerOrder' is distinct from o.provider_order or e->>'currency' is distinct from 'INR' or e->>'method' is distinct from 'upi'
  or e->'amount' is distinct from to_jsonb(o.amount) or pid is null or pid !~ '^test_pay_[a-f0-9-]{36}$'
  or state is null or state not in ('captured','pending','failed','refunded') then raise exception 'Mismatched payment'; end if;
 if exists(select from pilot.events where id=event_id) then
  if not exists(select from pilot.events where id=event_id and order_id=o.id and payment=pid and status=state) then raise exception 'Conflicting delivery'; end if;
  return o.status;
 end if;
 insert into pilot.events(id,order_id,payment,status) values(event_id,o.id,pid,state);
 insert into pilot.transactions(payment,order_id,reference) values(pid,o.id,e->>'reference') on conflict(order_id) do nothing;
 if not exists(select from pilot.transactions where order_id=o.id and payment=pid) then raise exception 'Wrong payment'; end if;
 if state='refunded' and o.status<>'refunded' then
  insert into pilot.refunds(payment,event,amount) values(pid,event_id,o.amount);
  update public.memberships set revoked=now() where id=o.membership and revoked is null;
  update pilot.orders set status='refunded' where id=o.id;
 elsif state='captured' and o.status in ('pending','failed') then
  select p.* into strict plan from pilot.package_versions v cross join lateral jsonb_populate_record(null::public.packages,v.terms) p where v.id=o.version;
  if not exists(select from public.platform_config where mode='freemium') or o.created_at<now()-interval '30 minutes' or exists(
    select from public.memberships m join pilot.package_versions v on v.id=m.version where m.student_id=o.student and m.revoked is null and m.expires>now() and (v.terms->'features') @> plan.features)
   then update pilot.orders set status='review' where id=o.id;
  else
   insert into public.memberships(student_id,package_id,version,source,paid) values(o.student,plan.id,o.version,'test',o.amount) returning id into mid;
   if o.credit>0 then
    update public.memberships m set revoked=now() from pilot.package_versions v where m.version=v.id and m.student_id=o.student and m.id<>mid and m.revoked is null and m.paid>0 and m.expires>now() and (v.terms->'features') <@ plan.features;
   end if;
   update pilot.orders set status='captured',membership=mid where id=o.id;
  end if;
 elsif state='failed' and o.status='pending' then
  update pilot.orders set status='failed' where id=o.id;
 end if;
 return (select status from pilot.orders where id=o.id);
end $$;
revoke all on function pilot.test_order,pilot.test_event from public,anon,authenticated,service_role;

create function public.payment_history(staff boolean default false,filter_status text default '',page_number int default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not public.active_student() or staff is null or (staff and not public.has_content_role('admin')) then raise exception 'Administrator required'; end if;
 return jsonb_build_object('net',case when staff then (select coalesce(sum(amount),0) from pilot.orders where status='captured') end,
 'orders',coalesce((select jsonb_agg(x) from (
 select o.id,o.created_at,o.amount,o.currency,o.status,o.provider_order,o.student,t.payment,t.reference,r.id refund,v.terms->>'title' title,
 (select count(*) from pilot.events where order_id=o.id) deliveries
 from pilot.orders o join pilot.package_versions v on o.version=v.id left join pilot.transactions t on t.order_id=o.id left join pilot.refunds r on r.payment=t.payment
 where (staff or o.student=auth.uid()) and (filter_status='' or o.status=filter_status) order by o.created_at desc,o.id limit 20 offset greatest(0,page_number)*20
 ) x),'[]'));
end $$;
revoke all on function public.payment_history from public,anon;
grant execute on function public.payment_history to authenticated;
notify pgrst,'reload schema';
