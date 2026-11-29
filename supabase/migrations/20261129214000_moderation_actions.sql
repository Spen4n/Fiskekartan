-- FL5. Installing these definitions does not delete any content. Only case-bound RPCs can invoke erasure.
create function private.mod_impact(c private.mod_cases,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  live_id uuid; modified timestamptz; copies int:=0; refs int:=0; members text:=''; slots text:='';
  source_images text:=''; digest text; public_name text; target_state text;
begin
  if c.status not in ('new','in_review') then raise exception 'case_changed'; end if;
  if p_action is null or not ((c.image_id is null and p_action in ('delete_pin','delete_copies')) or
      (c.image_id is not null and p_action in ('unlink_image','delete_image'))) then
    raise exception 'invalid_action' using errcode='22023'; end if;
  -- favorite_pin takes this same original row FOR UPDATE before inserting a copy or any image slot.
  select pin_id,updated_at into live_id,modified from public.pins where pin_id=c.pin_id for update;
  if not (p_action=any(private.mod_actions(c))) then raise exception 'target_unavailable'; end if;
  select v.name into public_name from private.mod_public_pins v where v.pin_id=c.pin_id;
  target_state:=case when public_name is not null then 'public' when live_id is null then 'removed' else 'withdrawn' end;
  if c.image_id is null then
    -- Lock actual children in stable order (also orders us against independent copy removals).
    select count(*),coalesce(string_agg(child.pin_id::text,',' order by child.pin_id),'')
      into copies,members from (select pin_id from public.pins where original_pin_id=c.pin_id
        and pin_type='favorite' order by pin_id for update) child;
    select coalesce(string_agg(i.image_id::text,',' order by i.image_id),'') into source_images from public.images i
      where i.uploaded_to_pin_id=c.pin_id and i.status in ('active','pending');
    if live_id is null and copies=0 then raise exception 'target_unavailable'; end if;
  else
    perform 1 from public.images where image_id=c.image_id and status='active' for update;
    if not found or not (p_action=any(private.mod_actions(c)))
      then raise exception 'target_unavailable'; end if;
    select count(*),coalesce(string_agg(pin_id::text,',' order by pin_id),'') into refs,slots
      from public.pin_images where image_id=c.image_id;
  end if;
  digest:=encode(extensions.digest(jsonb_build_array(c.id,c.version,c.pin_id,c.image_id,p_action,
    extract(epoch from modified),target_state,members,slots,source_images)::text,'sha256'),'hex');
  return jsonb_build_object('name',coalesce(public_name,c.pin_id::text),'state',target_state,'pin',c.pin_id,'image',c.image_id,'copies',copies,'references',refs,
    'fingerprint',digest);
end $$;

create function public.moderation_prepare(p_case bigint,p_action text,p_version int,p_stamp text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.mod_staff(true); c private.mod_cases; impact jsonb; ticket uuid;
begin
  select * into strict c from private.mod_cases where id=p_case for share;
  impact:=private.mod_impact(c,p_action);
  if c.version is distinct from p_version or private.mod_stamp(c.pin_id) is distinct from p_stamp then
    raise exception 'case_changed'; end if;
  insert into private.mod_confirmations(actor,case_id,action,fingerprint) values(u,c.id,p_action,impact->>'fingerprint')
    returning token into ticket;
  return (impact-'fingerprint')||jsonb_build_object('token',ticket,'action',p_action,'phrase',
    case when p_action in ('delete_copies','delete_image') or impact->>'state'<>'public' then 'DELETE '||p_case end);
end $$;

-- Implements the same D-41 lifecycle as delete_own_pin, with the administrative retirement reason.
-- Uploaded objects are retired globally; inherited slots only lose their reference. Parents already locked.
create function private.mod_erase_pins(p_ids uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare img record; inherited uuid[]; image_id_to_check uuid;
begin
  -- Lock both uploaded and referenced images BEFORE their slot rows, including uploads in flight.
  for img in select i.image_id,i.uploaded_to_pin_id=any(p_ids) as source,i.status from public.images i
    where (i.uploaded_to_pin_id=any(p_ids) and i.status in ('pending','active'))
       or exists(select from public.pin_images s where s.image_id=i.image_id and s.pin_id=any(p_ids))
    order by i.image_id for update of i
  loop
    if img.source and img.status in ('pending','active') then perform private.retire_image(img.image_id,'total','admin');
    else inherited:=array_append(inherited,img.image_id); end if;
  end loop;
  update public.pin_registry set admin_removed_at=now() where pin_id=any(p_ids);
  -- Registry tombstones, favourite counts and FK-dependent notes/species/slots use existing triggers.
  delete from public.pins where pin_id=any(p_ids);
  foreach image_id_to_check in array coalesce(inherited,'{}'::uuid[]) loop
    perform private.retire_image(image_id_to_check,'reference');
  end loop;
end $$;

create function public.moderation_execute(p_case bigint,p_token uuid,p_phrase text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.mod_staff(true); t private.mod_confirmations; c private.mod_cases;
  impact jsonb; affected int; ids uuid[]; reason text:=btrim(coalesce(p_reason,''));
begin
  select * into t from private.mod_confirmations where token=p_token and case_id=p_case and actor=u for update;
  if not found then raise exception 'confirmation_invalid'; end if;
  if t.done then return; end if; -- same actor/case/token: retry after a lost HTTP response
  if t.expires_at<=clock_timestamp() then raise exception 'confirmation_invalid'; end if;
  if char_length(reason) not between 1 and 500 then raise exception 'reason_required'; end if;
  select * into strict c from private.mod_cases where id=p_case;
  perform pg_advisory_xact_lock(hashtextextended('report pin '||c.pin_id::text,0));
  select * into strict c from private.mod_cases where id=p_case for update;
  impact:=private.mod_impact(c,t.action);
  if t.expires_at<=clock_timestamp() then raise exception 'confirmation_invalid'; end if;
  if impact->>'fingerprint' is distinct from t.fingerprint then raise exception 'impact_changed'; end if;
  if (t.action in ('delete_copies','delete_image') or impact->>'state'<>'public') and p_phrase is distinct from 'DELETE '||p_case
    then raise exception 'confirmation_invalid'; end if;
  if t.action in ('delete_pin','delete_copies') then
    ids:=case when impact->>'state'='removed' then '{}'::uuid[] else array[c.pin_id] end;
    if t.action='delete_copies' then
      ids:=ids||array(select p.pin_id from public.pins p where p.original_pin_id=c.pin_id and p.pin_type='favorite');
    end if;
    affected:=cardinality(ids);
    perform private.mod_erase_pins(ids);
  elsif t.action='unlink_image' then
    delete from public.pin_images where pin_id=c.pin_id and image_id=c.image_id;
    get diagnostics affected=row_count;
    perform private.retire_image(c.image_id,'reference');
  else
    affected:=(impact->>'references')::int;
    perform private.retire_image(c.image_id,'total','admin');
  end if;
  update private.mod_cases set status='resolved',version=version+1,updated_at=now() where id=c.id;
  insert into private.mod_audit(actor,case_id,pin_id,image_id,action,reason,affected)
    values(u,c.id,c.pin_id,c.image_id,t.action,reason,affected);
  update private.mod_confirmations set done=true where token=t.token;
end $$;

create function public.moderation_set_moderator(p_user uuid,p_grant boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.mod_staff(true); reason text:=btrim(coalesce(p_reason,'')); changed int;
begin
  if p_user is null or p_grant is null or p_user=u or char_length(reason) not between 1 and 500
    then raise exception 'invalid_request' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('moderator '||p_user::text,0));
  if exists(select from public.admin_users where user_id=p_user) then raise exception 'invalid_target'; end if;
  if p_grant then
    if not exists(select from auth.users a join public.profiles p on p.user_id=a.id
          where a.id=p_user and a.email_confirmed_at is not null and a.deleted_at is null and p.deletion_requested_at is null)
       or not exists(select from auth.mfa_factors f where f.user_id=p_user and f.factor_type='totp' and f.status='verified')
      then raise exception 'verified_factor_required'; end if;
    insert into private.moderators(user_id) values(p_user) on conflict do nothing;
  else delete from private.moderators where user_id=p_user; end if;
  get diagnostics changed=row_count;
  if changed>0 then
    insert into private.mod_audit(actor,subject_id,action,reason) values(u,p_user,
      case when p_grant then 'grant_moderator' else 'revoke_moderator' end,reason);
  end if;
end $$;

revoke all on function private.mod_impact(private.mod_cases,text),private.mod_erase_pins(uuid[]) from public,anon,authenticated;
revoke all on function public.moderation_prepare(bigint,text,integer,text),public.moderation_execute(bigint,uuid,text,text),
  public.moderation_set_moderator(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.moderation_prepare(bigint,text,integer,text),public.moderation_execute(bigint,uuid,text,text),
  public.moderation_set_moderator(uuid,boolean,text) to authenticated;

-- Paginated oversight includes role grants/revocations, which have no associated report.
create function public.moderation_audit(p_before bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.mod_staff(true);
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id desc) from (
    select id,at,actor,action,case_id,pin_id,image_id,subject_id,reason,affected from private.mod_audit
    where p_before is null or id<p_before order by id desc limit 25) q),'[]'::jsonb);
end $$;
revoke all on function public.moderation_audit(bigint) from public,anon,authenticated;
grant execute on function public.moderation_audit(bigint) to authenticated;
