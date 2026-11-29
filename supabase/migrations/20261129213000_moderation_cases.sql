-- FL5. Additive intake and review schema. Existing pins, grants and Storage policies are untouched.
create table private.moderators (
  user_id uuid primary key references auth.users on delete cascade
);
create table private.mod_cases (
  id bigint generated always as identity primary key,
  pin_id uuid not null,
  image_id uuid,
  status text not null default 'new' check (status in ('new','in_review','dismissed','resolved')),
  report_count int not null default 0 check(report_count>=0),
  escalated boolean not null default false,
  version integer not null default 1,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index mod_open_target on private.mod_cases(pin_id,coalesce(image_id::text,''))
  where status in ('new','in_review');
create index mod_cases_object on private.mod_cases(pin_id,id desc);
create index mod_cases_status on private.mod_cases(status,id desc);
create table private.mod_reports (
  id bigint generated always as identity primary key,
  case_id bigint not null references private.mod_cases,
  reporter uuid, -- protected identifier; the review API only distinguishes guest/member
  category text not null check (category in ('illegal','privacy','inappropriate','spam','misleading','other')),
  message text not null check (char_length(message)<=800),
  sent_at timestamptz not null default now()
);
create unique index mod_one_member_report on private.mod_reports(case_id,reporter) where reporter is not null;
create index mod_reports_rate on private.mod_reports(reporter,sent_at desc);
create index mod_reports_case on private.mod_reports(case_id,id desc);
create table private.mod_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), actor uuid not null, action text not null,
  case_id bigint references private.mod_cases, pin_id uuid, image_id uuid, subject_id uuid,
  reason text not null check (char_length(reason)<=500), affected integer
);
create index mod_audit_case on private.mod_audit(case_id,id desc);
-- Issue challenges without storing or reserving a slot. Only solved tickets consume a budget.
create table private.mod_guest_key (
  singleton boolean primary key check(singleton), secret bytea not null
);
insert into private.mod_guest_key values(true,extensions.gen_random_bytes(32));
create table private.mod_guest_tickets (
  token uuid primary key, pin_id uuid not null, used_at timestamptz not null default clock_timestamp()
);
create index mod_guest_time on private.mod_guest_tickets(used_at);
create index mod_guest_target on private.mod_guest_tickets(pin_id,used_at);
-- Charge distinct well-formed targets, regardless of visibility or existence. Quota
-- errors must not tell a caller whether their earlier requests opened actual cases.
create table private.mod_member_attempts (
  member_id uuid not null, target_digest bytea not null, charged_at timestamptz not null default now(),
  primary key(member_id,target_digest)
);
create index mod_member_attempts_rate on private.mod_member_attempts(member_id,charged_at);
create index mod_member_attempts_expiry on private.mod_member_attempts(charged_at);
create table private.mod_confirmations (
  token uuid primary key default gen_random_uuid(), actor uuid not null, case_id bigint not null references private.mod_cases,
  action text not null check(action in ('delete_pin','delete_copies','unlink_image','delete_image')),
  fingerprint text not null, expires_at timestamptz not null default clock_timestamp()+interval '3 minutes',
  done boolean not null default false
);
create index mod_confirm_expiry on private.mod_confirmations(expires_at);
revoke all on private.moderators,private.mod_cases,private.mod_reports,private.mod_audit,
  private.mod_guest_key,private.mod_guest_tickets,private.mod_member_attempts,private.mod_confirmations from public,anon,authenticated;
alter table private.moderators enable row level security;
alter table private.mod_cases enable row level security;
alter table private.mod_reports enable row level security;
alter table private.mod_audit enable row level security;
alter table private.mod_guest_key enable row level security;
alter table private.mod_guest_tickets enable row level security;
alter table private.mod_member_attempts enable row level security;
alter table private.mod_confirmations enable row level security;

-- Only the public version of an original is available to reviewers, including when a reviewer owns it.
create view private.mod_public_pins as
  select p.pin_id, p.name, p.description, p.latitude, p.longitude, pr.username as creator, p.updated_at
  from public.pins p join public.pin_registry r using(pin_id) join public.profiles pr on pr.user_id=p.owner_id
  join auth.users u on u.id=p.owner_id
  where p.pin_type='normal' and p.visibility='public' and r.deleted_at is null and r.admin_removed_at is null
    and pr.deletion_requested_at is null and u.deleted_at is null and u.email_confirmed_at is not null;
create view private.mod_public_images as
  select s.pin_id,s.image_id,s.sort_order from public.pin_images s join public.images i using(image_id)
  join private.mod_public_pins origin on origin.pin_id=i.uploaded_to_pin_id
  join private.mod_public_pins target on target.pin_id=s.pin_id
  where s.slot_state='active' and i.status='active' and private.can_read_image(i.storage_path);
revoke all on private.mod_public_pins,private.mod_public_images from public,anon,authenticated;

-- AAL is from the verified session, membership from live database rows. Share locks order
-- a concurrent revocation with each privileged transaction; no role is trusted from user_metadata.
create function private.mod_staff(p_admin boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.assert_user();
begin
  if auth.jwt()->>'aal' is distinct from 'aal2' then raise exception 'permission_denied' using errcode='42501'; end if;
  perform 1 from public.admin_users where user_id=u for share;
  if found then return private.assert_admin(); end if;
  if not p_admin then
    perform 1 from private.moderators where user_id=u for share;
    if found then return u; end if;
  end if;
  raise exception 'permission_denied' using errcode='42501';
end $$;

create function public.moderation_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.assert_user(); staff text; counts jsonb;
begin
  if exists(select from public.admin_users where user_id=u) then staff:='admin';
  elsif exists(select from private.moderators where user_id=u) then staff:='moderator'; end if;
  if staff is null or auth.jwt()->>'aal' is distinct from 'aal2' then
    return jsonb_build_object('role',staff,'verified',false);
  end if;
  perform private.mod_staff();
  select jsonb_object_agg(s,jsonb_build_object('cases',n,'reports',reports)) into counts from (
    select c.status s,count(*) n,sum(c.report_count) reports
    from private.mod_cases c group by c.status) totals;
  return jsonb_build_object('role',staff,'verified',true,'counts',coalesce(counts,'{}'::jsonb));
end $$;

-- Signed opaque challenge with a five-minute lifetime. Issuing a ticket never checks
-- object existence or consumes another visitor's quota on the target.
create function private.mod_guest_mac(t uuid,issued bigint,p_pin uuid,p_image uuid) returns text
language sql stable security definer set search_path='' as $$
  select encode(extensions.hmac(convert_to(concat_ws(':',t::text,issued::text,p_pin::text,
    coalesce(p_image::text,'-')),'UTF8'),k.secret,'sha256'),'hex') from private.mod_guest_key k where k.singleton
$$;
create function public.report_guest_ticket(p_pin uuid,p_image uuid default null) returns text
language plpgsql security definer set search_path='' as $$
declare t uuid:=gen_random_uuid(); issued bigint:=floor(extract(epoch from clock_timestamp()));
begin
  if auth.uid() is not null or p_pin is null then raise exception 'invalid_request' using errcode='22023'; end if;
  return t::text||'.'||issued::text||'.'||private.mod_guest_mac(t,issued,p_pin,p_image);
end $$;

create function private.mod_spend_ticket(p_ticket text,p_nonce int,p_pin uuid,p_image uuid) returns void
language plpgsql security definer set search_path='' as $$
declare t uuid; issued bigint; current_epoch bigint:=floor(extract(epoch from clock_timestamp())); signature text;
begin
  if p_ticket is null or length(p_ticket)>120 or p_ticket !~
     '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}[.][0-9]{10,12}[.][a-f0-9]{64}$'
     or p_nonce is null or p_nonce<0 then perform private.raise_error('invalid_ticket'); end if;
  t:=split_part(p_ticket,'.',1)::uuid; issued:=split_part(p_ticket,'.',2)::bigint;
  signature:=private.mod_guest_mac(t,issued,p_pin,p_image);
  if issued not between current_epoch-300 and current_epoch
     or extensions.digest(split_part(p_ticket,'.',3),'sha256') is distinct from extensions.digest(signature,'sha256')
     or left(encode(extensions.digest(p_ticket||':'||p_nonce::text,'sha256'),'hex'),3)<>'000'
    then perform private.raise_error('invalid_ticket'); end if;
  perform pg_advisory_xact_lock(hashtextextended('report guest budgets',0));
  if exists(select from private.mod_guest_tickets where token=t) then perform private.raise_error('invalid_ticket'); end if;
  if (select count(*) from private.mod_guest_tickets where used_at>now()-interval '10 minutes')>=300
    or (select count(*) from private.mod_guest_tickets where pin_id=p_pin and used_at>now()-interval '10 minutes')>=12
    then perform private.raise_error('quota_exceeded'); end if;
  insert into private.mod_guest_tickets(token,pin_id) values(t,p_pin);
end $$;

create function public.submit_content_report(p_pin uuid,p_image uuid,p_category text,p_message text,
  p_ticket text default null,p_nonce integer default null) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); cid bigint; target_hash bytea; msg text:=btrim(coalesce(p_message,''));
begin
  if p_pin is null or p_category is null or char_length(msg)>800 or
    p_category not in ('illegal','privacy','inappropriate','spam','misleading','other')
    then raise exception 'invalid_request' using errcode='22023'; end if;
  if u is null then
    if p_category not in ('illegal','privacy') then raise exception 'invalid_request' using errcode='22023'; end if;
    perform private.mod_spend_ticket(p_ticket,p_nonce,p_pin,p_image);
  else
    perform private.assert_user();
    perform pg_advisory_xact_lock(hashtextextended('report user '||u::text,0));
    target_hash:=extensions.digest(u::text||':'||p_pin::text||':'||coalesce(p_image::text,'-'),'sha256');
    if exists(select from private.mod_member_attempts where member_id=u and target_digest=target_hash
      and charged_at>now()-interval '24 hours') then return; end if;
    if (select count(*) from private.mod_member_attempts where member_id=u and charged_at>now()-interval '24 hours')>=12
      then perform private.raise_error('quota_exceeded'); end if;
    insert into private.mod_member_attempts(member_id,target_digest) values(u,target_hash)
      on conflict(member_id,target_digest) do update set charged_at=excluded.charged_at;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('report pin '||p_pin::text,0));
  -- Giving the same receipt for missing, private and withdrawn targets prevents an existence oracle.
  perform 1 from public.pins p join private.mod_public_pins v on p.pin_id=v.pin_id
    where p.pin_id=p_pin and p.pin_type='normal' and p.visibility='public' for share of p;
  if not found then return; end if;
  if p_image is not null then
    perform 1 from public.images i where i.image_id=p_image and i.status='active' for share;
    if not found then return; end if;
    perform 1 from public.pin_images s join private.mod_public_images v using(pin_id,image_id)
      where s.pin_id=p_pin and s.image_id=p_image and s.slot_state='active' for share of s;
    if not found then return; end if;
  end if;
  if u is null and (select count(*) from private.mod_reports r join private.mod_cases c on c.id=r.case_id
    where r.reporter is null and c.pin_id=p_pin and r.sent_at>now()-interval '1 hour')>=6 then return; end if;
  if u is not null and exists(select 1 from private.mod_reports r join private.mod_cases c on c.id=r.case_id
    where c.pin_id=p_pin and c.image_id is not distinct from p_image and r.reporter=u
      and (c.status in ('new','in_review') or r.sent_at>now()-interval '24 hours')) then return; end if;
  select id into cid from private.mod_cases where pin_id=p_pin and image_id is not distinct from p_image
    and status in ('new','in_review') for update;
  if not found then insert into private.mod_cases(pin_id,image_id) values(p_pin,p_image) returning id into cid; end if;
  insert into private.mod_reports(case_id,reporter,category,message) values(cid,u,p_category,msg);
  update private.mod_cases set report_count=report_count+1,version=version+1,updated_at=now() where id=cid;
end $$;

create function public.moderation_cases(p_status text default null,p_before bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.mod_staff();
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id desc) from (
    select c.id,c.status,c.escalated,c.opened_at,c.pin_id,c.image_id,v.name,
      c.report_count as reports
    from private.mod_cases c left join private.mod_public_pins v using(pin_id)
    where (p_status is null or c.status=p_status) and (p_before is null or c.id<p_before)
    order by c.id desc limit 25) q),'[]'::jsonb);
end $$;

-- This opaque revision binds a preparation to what the reviewer last fetched.
-- It reveals neither a private title nor the time or contents of a private edit.
create function private.mod_stamp(p_pin uuid) returns text language sql stable security definer set search_path='' as $$
  select encode(extensions.digest(p_pin::text||':'||coalesce((select extract(epoch from v.updated_at)::text
    from private.mod_public_pins v where v.pin_id=p_pin),'unavailable'),'sha256'),'hex')
$$;
-- Receipts prove these immutable IDs were public together at intake. Only eligible
-- actions are returned; children, private fields, and the identity of copy owners are never returned.
create function private.mod_actions(c private.mod_cases) returns text[] language sql stable security definer set search_path='' as $$
  select case when c.status not in ('new','in_review') then '{}'::text[]
    when c.image_id is null then case
      when exists(select from public.pins where pin_id=c.pin_id and pin_type='normal') then array['delete_pin','delete_copies']
      when exists(select from public.pins where original_pin_id=c.pin_id and pin_type='favorite') then array['delete_copies']
      else '{}'::text[] end
    when exists(select from public.images where image_id=c.image_id and status='active') then case
      when exists(select from public.pin_images where pin_id=c.pin_id and image_id=c.image_id and slot_state='active')
        then array['unlink_image','delete_image']
      when exists(select from public.pin_images where image_id=c.image_id and slot_state='active') then array['delete_image']
      else '{}'::text[] end
    else '{}'::text[] end
$$;

create function public.moderation_case(p_case bigint,p_before bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c private.mod_cases; content jsonb; stamp text; reports jsonb; history jsonb; audit jsonb;
begin
  perform private.mod_staff();
  select * into strict c from private.mod_cases where id=p_case for share;
  -- The public fields and their revision must use the same statement snapshot.
  select private.mod_stamp(c.pin_id), (select jsonb_build_object('name',v.name,'creator',v.creator,'description',v.description,
    'latitude',v.latitude,'longitude',v.longitude,'images',coalesce((select jsonb_agg(i.image_id order by i.sort_order)
       from private.mod_public_images i where i.pin_id=v.pin_id),'[]'::jsonb))
    from private.mod_public_pins v where v.pin_id=c.pin_id) into stamp,content;
  select jsonb_agg(to_jsonb(q) order by q.id desc) into reports from (
    select r.id,r.category,r.message,r.sent_at,r.reporter is null as guest from private.mod_reports r
    where r.case_id=p_case and (p_before is null or r.id<p_before) order by r.id desc limit 25) q;
  select jsonb_agg(to_jsonb(q) order by q.id desc) into history from (
    select x.id,x.status,x.opened_at from private.mod_cases x where x.pin_id=c.pin_id and x.id<c.id
      and x.image_id is not distinct from c.image_id order by x.id desc limit 20) q;
  select jsonb_agg(to_jsonb(q) order by q.id desc) into audit from (
    select l.id,l.at,l.actor,l.action,l.reason,l.affected from private.mod_audit l where l.case_id=c.id order by l.id desc limit 50) q;
  return to_jsonb(c)||jsonb_build_object('content',content,'target_stamp',stamp,
    'allowed_actions',case when exists(select from public.admin_users where user_id=auth.uid()) then private.mod_actions(c) else '{}'::text[] end,'reports',coalesce(reports,'[]'::jsonb),
    'history',coalesce(history,'[]'::jsonb),'audit',coalesce(audit,'[]'::jsonb));
end $$;

create function public.moderation_review(p_case bigint,p_version int,p_action text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.mod_staff(); c private.mod_cases; reason text:=btrim(coalesce(p_reason,''));
begin
  if p_action is null or p_action not in ('review','escalate','dismiss') or char_length(reason)>500 then
    raise exception 'invalid_request' using errcode='22023'; end if;
  select * into strict c from private.mod_cases where id=p_case for update;
  if c.version is distinct from p_version or c.status not in ('new','in_review') then raise exception 'case_changed'; end if;
  if (p_action='escalate' and c.escalated) or (p_action='review' and c.status='in_review') then return; end if;
  update private.mod_cases set status=case when p_action='dismiss' then 'dismissed' else 'in_review' end,
    escalated=escalated or p_action='escalate',version=version+1,updated_at=now() where id=p_case;
  insert into private.mod_audit(actor,case_id,pin_id,image_id,action,reason) values(u,c.id,c.pin_id,c.image_id,p_action,reason);
end $$;

-- Only token housekeeping is automatic. Retention of case narratives and audit is an owner decision.
select cron.schedule('moderation-expired-tokens','41 * * * *',$job$
  delete from private.mod_guest_tickets where used_at<now()-interval '1 hour';
  delete from private.mod_member_attempts where charged_at<=now()-interval '24 hours';
  delete from private.mod_confirmations where expires_at<now()-interval '1 day';
$job$);
revoke all on function private.mod_stamp(uuid),private.mod_actions(private.mod_cases),private.mod_staff(boolean),private.mod_guest_mac(uuid,bigint,uuid,uuid),
  private.mod_spend_ticket(text,integer,uuid,uuid) from public,anon,authenticated;
revoke all on function public.report_guest_ticket(uuid,uuid),public.submit_content_report(uuid,uuid,text,text,text,integer),
  public.moderation_status(),public.moderation_cases(text,bigint),public.moderation_case(bigint,bigint),
  public.moderation_review(bigint,integer,text,text) from public,anon,authenticated;
grant execute on function public.report_guest_ticket(uuid,uuid) to anon;
grant execute on function public.submit_content_report(uuid,uuid,text,text,text,integer) to anon,authenticated;
grant execute on function public.moderation_status(),public.moderation_cases(text,bigint),public.moderation_case(bigint,bigint),
  public.moderation_review(bigint,integer,text,text) to authenticated;
