-- Step D (accounts-and-pins, tasks 11.1 to 11.5): image tables, the common
-- retirement mechanism, favourite copies, self-favourites and the full
-- delete_own_pin. The upload pipeline itself follows in step E.

-- Images (Baseline 4.3): one row per physical file, never hard-deleted.
create table public.images (
  image_id uuid primary key default gen_random_uuid(),
  uploader_id uuid references auth.users on delete set null,
  uploaded_to_pin_id uuid not null references public.pin_registry,
  raw_path text,
  storage_path text unique,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'unreferenced', 'failed', 'blocked', 'deleted')),
  blocked_reason text check (blocked_reason in ('uploader', 'admin', 'privacy_request', 'account_deleted')),
  blocked_at timestamptz,
  processing_token uuid,
  processing_lease_until timestamptz,
  upload_window_ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  -- Implementation detail for the pin_images rule "reserved only in the same
  -- transaction as the image": the top-level transaction that created the row.
  created_xact xid8 not null default pg_current_xact_id(),
  check (status <> 'active' or storage_path is not null),
  check (status <> 'blocked' or (blocked_reason is not null and blocked_at is not null))
);
create index images_uploader on public.images (uploader_id);
create index images_uploaded_to on public.images (uploaded_to_pin_id);

-- Lifecycle moves only forward (Requirement 19.1); rows are never deleted (19.2).
create function private.images_forward_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'image rows are never deleted' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending' and new.status in ('active', 'failed', 'blocked'))
    or (old.status = 'active' and new.status in ('unreferenced', 'blocked'))
    or (old.status in ('failed', 'unreferenced', 'blocked') and new.status = 'deleted')) then
    raise exception 'invalid image status transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  if new.image_id is distinct from old.image_id or new.uploader_id is distinct from old.uploader_id and new.uploader_id is not null
     or new.uploaded_to_pin_id is distinct from old.uploaded_to_pin_id or new.created_xact is distinct from old.created_xact then
    raise exception 'immutable image column' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger images_forward_only before update or delete on public.images
  for each row execute function private.images_forward_only();

-- The seven image slots of a pin (Baseline 4.3).
create table public.pin_images (
  pin_id uuid not null references public.pins on delete cascade,
  image_id uuid not null references public.images on delete cascade,
  sort_order smallint not null check (sort_order between 0 and 6),
  slot_state text not null check (slot_state in ('reserved', 'active')),
  created_at timestamptz not null default now(),
  primary key (pin_id, image_id),
  unique (pin_id, sort_order) deferrable initially deferred
);
create index pin_images_image on public.pin_images (image_id);

-- Slot rules (Baseline 4.3): reserved only for a pending image uploaded to this
-- pin by its owner in the same transaction; active only for an active image;
-- the only state change is reserved -> active, by activate_image (step E).
create function private.pin_images_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_img record;
begin
  select i.status, i.uploaded_to_pin_id, i.uploader_id, i.created_xact
    into v_img from public.images i where i.image_id = new.image_id;
  if tg_op = 'INSERT' then
    if new.slot_state = 'reserved' then
      if v_img.status <> 'pending' or v_img.uploaded_to_pin_id <> new.pin_id
         or v_img.created_xact <> pg_current_xact_id()
         or not exists (select 1 from public.pins p where p.pin_id = new.pin_id and p.owner_id = v_img.uploader_id) then
        raise exception 'invalid reserved slot' using errcode = '23514';
      end if;
    elsif v_img.status is distinct from 'active' then
      perform private.raise_error('image_unavailable');
    end if;
    return new;
  end if;
  if new.pin_id <> old.pin_id or new.image_id <> old.image_id or new.created_at <> old.created_at then
    raise exception 'immutable slot column' using errcode = '42501';
  end if;
  if new.slot_state <> old.slot_state then
    if not (old.slot_state = 'reserved' and new.slot_state = 'active'
            and v_img.status = 'active'
            and current_setting('fiskekartan.activating_image', true) = new.image_id::text) then
      raise exception 'invalid slot transition' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger pin_images_rules before insert or update on public.pin_images
  for each row execute function private.pin_images_rules();

-- Deletion queue (Baseline 4.3, 6.6).
create table public.storage_deletion_queue (
  job_id bigint generated always as identity primary key,
  image_id uuid not null references public.images,
  job_type text not null check (job_type in ('raw_cleanup', 'image_purge', 'artifact_cleanup')),
  object_path text,
  reason text not null check (reason in ('sanitized', 'unreferenced', 'uploader', 'admin', 'privacy_request',
                                          'account_deleted', 'processing_failed', 'orphan')),
  enqueued_at timestamptz not null default now(),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  final_pass_after timestamptz not null default now(),
  done_at timestamptz,
  check ((job_type = 'artifact_cleanup') = (object_path is not null))
);
create unique index storage_deletion_queue_open_job on public.storage_deletion_queue (image_id, job_type)
  where done_at is null and job_type <> 'artifact_cleanup';
create unique index storage_deletion_queue_open_artifact on public.storage_deletion_queue (job_type, object_path)
  where done_at is null and job_type = 'artifact_cleanup';

-- Enqueues one open job per image and type; final pass after the upload window
-- and any processing lease (Baseline 6.6, Requirement 20.3).
create function private.enqueue_image_job(p_image_id uuid, p_job_type text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.storage_deletion_queue (image_id, job_type, reason, final_pass_after)
  select i.image_id, p_job_type, p_reason,
         greatest(now(), i.upload_window_ends_at, coalesce(i.processing_lease_until, now()))
    from public.images i where i.image_id = p_image_id
  on conflict (image_id, job_type) where done_at is null and job_type <> 'artifact_cleanup' do nothing;
end $$;

-- One retirement mechanism (Baseline 6.5, Requirement 19.13).
--   p_mode 'reference': the caller already removed one slot; if none remain the
--     image becomes unreferenced (or failed if still pending).
--   p_mode 'total': remove the image everywhere with a blocked reason.
create function private.retire_image(p_image_id uuid, p_mode text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select i.status into v_status from public.images i where i.image_id = p_image_id for update;
  if not found then
    return;
  end if;
  if p_mode = 'total' then
    if p_reason not in ('uploader', 'admin', 'privacy_request', 'account_deleted') then
      raise exception 'invalid blocked reason' using errcode = '22023';
    end if;
    delete from public.pin_images where image_id = p_image_id;
    if v_status in ('pending', 'active') then
      update public.images set status = 'blocked', blocked_reason = p_reason, blocked_at = now()
       where image_id = p_image_id;
      v_status := 'blocked';
    end if;
  elsif p_mode = 'reference' then
    if not exists (select 1 from public.pin_images s where s.image_id = p_image_id) then
      if v_status = 'active' then
        update public.images set status = 'unreferenced' where image_id = p_image_id;
        v_status := 'unreferenced';
      elsif v_status = 'pending' then
        update public.images set status = 'failed', processing_lease_until = null where image_id = p_image_id;
        v_status := 'failed';
      end if;
    end if;
  else
    raise exception 'invalid retire mode' using errcode = '22023';
  end if;
  if v_status in ('unreferenced', 'failed', 'blocked') then
    perform private.enqueue_image_job(p_image_id, 'image_purge',
      case v_status when 'blocked' then p_reason when 'failed' then 'processing_failed' else 'unreferenced' end);
  end if;
end $$;

-- RLS: slots are readable when the pin is readable, the slot is active and the
-- image is active; owners also see their own reserved slots ("processing").
alter table public.images enable row level security;
alter table public.pin_images enable row level security;
alter table public.storage_deletion_queue enable row level security;

create function public.is_active_image(p_image_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.images i where i.image_id = p_image_id and i.status = 'active')
$$;
revoke execute on function public.is_active_image(uuid) from public, anon, authenticated;
grant execute on function public.is_active_image(uuid) to anon, authenticated;

create policy pin_images_read_active on public.pin_images for select to anon, authenticated
  using (slot_state = 'active'
         and exists (select 1 from public.pins p where p.pin_id = pin_images.pin_id)
         and (select public.is_active_image(image_id)));
create policy pin_images_read_own_reserved on public.pin_images for select to authenticated
  using (slot_state = 'reserved' and (select public.is_own_pin(pin_id)));
create policy pin_images_owner_reorder on public.pin_images for update to authenticated
  using ((select public.is_own_pin(pin_id))) with check ((select public.is_own_pin(pin_id)));
grant select on public.pin_images to anon, authenticated;
grant update (sort_order) on public.pin_images to authenticated;
-- images and storage_deletion_queue: no API privileges (served through RPCs and Storage policies in step E).

-- favorite_pin (Baseline 6.2, Requirements 14.x, 13.3, 13.4) ------------------------
create function public.favorite_pin(p_original_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_orig public.pins%rowtype;
  v_design jsonb;
  v_copy uuid := gen_random_uuid();
  v_slot record;
begin
  -- FOR SHARE on the original serialises with delete_own_pin (FOR UPDATE).
  select * into v_orig from public.pins p where p.pin_id = p_original_id for share;
  if not found or v_orig.pin_type <> 'normal' or (v_orig.visibility <> 'public' and v_orig.owner_id <> v_uid) then
    raise exception 'pin_not_found' using errcode = 'P0002';
  end if;
  if v_orig.owner_id = v_uid then
    perform private.raise_error('own_pin_use_toggle');
  end if;
  if exists (select 1 from public.pins c where c.owner_id = v_uid and c.original_pin_id = p_original_id and c.pin_type = 'favorite') then
    raise exception 'already_favorited' using errcode = '23505';
  end if;
  perform private.consume_quota(v_uid, 'create_favorite');
  select d.design_data into v_design from public.user_pin_designs d where d.user_id = v_orig.owner_id;

  insert into public.pin_registry (pin_id, pin_kind, owner_id) values (v_copy, 'favorite', v_uid);
  insert into public.pins (pin_id, owner_id, pin_type, original_pin_id, visibility, name, latitude, longitude,
                           permit_required, permit_info, description, pin_design_snapshot)
  values (v_copy, v_uid, 'favorite', p_original_id, 'private', v_orig.name, v_orig.latitude, v_orig.longitude,
          v_orig.permit_required, v_orig.permit_info, v_orig.description, v_design);
  insert into public.pin_species (pin_id, species_id, sort_order)
    select v_copy, s.species_id, s.sort_order from public.pin_species s where s.pin_id = p_original_id;

  -- Copy only active slots of active images, keeping sort order (Requirement 14.3).
  for v_slot in
    select s.image_id, s.sort_order from public.pin_images s
     where s.pin_id = p_original_id and s.slot_state = 'active' order by s.sort_order
  loop
    perform 1 from public.images i where i.image_id = v_slot.image_id and i.status = 'active' for share;
    if found then
      insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
        values (v_copy, v_slot.image_id, v_slot.sort_order, 'active');
    end if;
  end loop;
  return v_copy;
end $$;

-- toggle_own_favorite (Baseline 6.3): no copy, no quota, no counter change.
create function public.toggle_own_favorite(p_pin_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_result boolean;
begin
  update public.pins set is_favorite = not is_favorite
   where pin_id = p_pin_id and owner_id = v_uid and pin_type = 'normal'
  returning is_favorite into v_result;
  if not found then
    perform private.raise_error('not_owner');
  end if;
  return v_result;
end $$;

-- delete_own_pin, full version (Requirements 9.8, 9.10, 14.10, 16.1, 18.6).
-- Removes a normal pin or a favourite copy. With p_delete_images_everywhere the
-- caller's own photos on this pin are removed everywhere (total removal).
create or replace function public.delete_own_pin(p_pin_id uuid, p_delete_images_everywhere boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
  v_images uuid[];
  v_image uuid;
begin
  select p.owner_id into v_owner from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  if p_delete_images_everywhere then
    for v_image in
      select s.image_id from public.pin_images s join public.images i on i.image_id = s.image_id
       where s.pin_id = p_pin_id and i.uploader_id = v_uid
    loop
      perform private.retire_image(v_image, 'total', 'uploader');
    end loop;
  end if;
  select coalesce(array_agg(s.image_id), '{}') into v_images from public.pin_images s where s.pin_id = p_pin_id;
  delete from public.pins where pin_id = p_pin_id;
  foreach v_image in array v_images loop
    perform private.retire_image(v_image, 'reference');
  end loop;
end $$;

revoke execute on function public.favorite_pin(uuid) from public, anon, authenticated;
revoke execute on function public.toggle_own_favorite(uuid) from public, anon, authenticated;
revoke execute on function public.delete_own_pin(uuid, boolean) from public, anon, authenticated;
grant execute on function public.favorite_pin(uuid) to authenticated;
grant execute on function public.toggle_own_favorite(uuid) to authenticated;
grant execute on function public.delete_own_pin(uuid, boolean) to authenticated;