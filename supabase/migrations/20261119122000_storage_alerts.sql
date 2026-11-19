-- Step E (accounts-and-pins, task 18.5): Storage_Alert table and writers
-- (design "Storage Alerts and Admin Overview", X12, D-19, D-37; Requirement 20.2, 20.7,
-- 20.11, 20.13, 20.20).
--
-- Not here: the admin RPCs (admin_list_storage_alerts, admin_mark_storage_alert_reviewed,
-- task 27.1). The design defines no dedupe key and no occurrence counter, so every
-- raise inserts one row.
--
-- Only the system sets resolved_at (D-37, Requirement 20.20): through
-- private.resolve_storage_alerts_for_job (called by finish_deletion_job, task 18.4)
-- and later the reconciler (task 18.6).

create table public.storage_alerts (
  alert_id bigint generated always as identity primary key,
  alert_type text not null check (alert_type in
    ('job_max_attempts', 'job_precondition_refused', 'unknown_image_object', 'late_write_refused', 'processing_failed')),
  created_at timestamptz not null default now(),
  image_id uuid references public.images on delete set null,
  job_id bigint references public.storage_deletion_queue on delete set null,
  detail text check (char_length(detail) <= 500),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users on delete set null,
  resolved_at timestamptz,
  check (reviewed_by is null or reviewed_at is not null)
);
create index storage_alerts_open on public.storage_alerts (created_at desc) where resolved_at is null;
alter table public.storage_alerts enable row level security;
revoke all on public.storage_alerts from anon, authenticated;

-- Sanitises free text before it is stored: redacts token-like strings, then truncates
-- to 500 characters (redaction first, so a token cut at the limit cannot survive).
create function private.sanitize_alert_detail(p_detail text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v text := p_detail;
begin
  if v is null then
    return null;
  end if;
  -- Authorization headers
  v := regexp_replace(v, 'Bearer\s+\S+', '[redacted]', 'gi');
  -- Signed URL token parameters (keep the parameter name)
  v := regexp_replace(v, '([?&;]token=)[^&\s]*', '\1[redacted]', 'gi');
  -- Supabase API keys
  v := regexp_replace(v, 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '[redacted]', 'g');
  -- JWTs (header starts with eyJ), with or without all three segments
  v := regexp_replace(v, 'eyJ[A-Za-z0-9_-]*(\.[A-Za-z0-9_-]*){0,2}', '[redacted]', 'g');
  -- Long hex strings (32 or more characters, for example hashes and raw keys)
  v := regexp_replace(v, '[0-9a-fA-F]{32,}', '[redacted]', 'g');
  -- Long base64-like strings (40 or more characters). '-' and '/' are excluded so
  -- uuid-shaped image ids and slash-separated ids are not touched.
  v := regexp_replace(v, '[A-Za-z0-9+_]{40,}={0,2}', '[redacted]', 'g');
  return left(v, 500);
end $$;

-- The only writer of storage_alerts (Requirement 20.13). Returns the new alert id.
create function private.raise_storage_alert(p_type text, p_image_id uuid, p_job_id bigint, p_detail text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  insert into public.storage_alerts (alert_type, image_id, job_id, detail)
  values (p_type,
          (select i.image_id from public.images i where i.image_id = p_image_id),
          (select q.job_id from public.storage_deletion_queue q where q.job_id = p_job_id),
          private.sanitize_alert_detail(p_detail))
  returning alert_id into v_id;
  return v_id;
end $$;

-- Resolves the open alerts of a finished job. System only (D-37). Returns the count.
-- Called by finish_deletion_job when the job completes (task 18.4).
create function private.resolve_storage_alerts_for_job(p_job_id bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  update public.storage_alerts set resolved_at = now()
   where job_id = p_job_id and resolved_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function private.sanitize_alert_detail(text) from public, anon, authenticated;
revoke execute on function private.raise_storage_alert(text, uuid, bigint, text) from public, anon, authenticated;
revoke execute on function private.resolve_storage_alerts_for_job(bigint) from public, anon, authenticated;

-- activate_image: now raises late_write_refused (Requirement 20.12) -------------------
-- Identical to the version in 20261119121000_upload_pipeline.sql except that the
-- refused branch records a Storage_Alert. The alert is written without raising, so
-- it commits together with the 'refused' result. Detail holds no token or path.
create or replace function public.activate_image(p_image_id uuid, p_token uuid, p_storage_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
  v_reason text;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_img.status = 'active' and v_img.storage_path is not distinct from p_storage_path then
    return jsonb_build_object('result', 'already_active', 'image_id', p_image_id);
  end if;
  if v_img.status <> 'pending'
     or p_token is null or v_img.processing_token is distinct from p_token
     or v_img.processing_lease_until is null or v_img.processing_lease_until <= now()
     or p_storage_path is distinct from p_image_id::text || '/' || p_token::text || '.webp' then
    v_reason := case
      when v_img.status <> 'pending' then 'image status is ' || v_img.status
      when p_token is null or v_img.processing_token is distinct from p_token then 'processing token is not current'
      when v_img.processing_lease_until is null or v_img.processing_lease_until <= now() then 'processing lease expired'
      else 'storage path does not match the token'
    end;
    perform private.raise_storage_alert('late_write_refused', p_image_id, null, 'activate_image refused: ' || v_reason);
    return jsonb_build_object('result', 'refused', 'status', v_img.status);
  end if;
  if not exists (select 1 from public.pin_images s where s.image_id = p_image_id and s.slot_state = 'reserved') then
    update public.images set status = 'failed' where image_id = p_image_id;
    perform private.enqueue_image_job(p_image_id, 'image_purge', 'processing_failed');
    return jsonb_build_object('result', 'slot_gone');
  end if;
  perform set_config('fiskekartan.activating_image', p_image_id::text, true);
  update public.images set status = 'active', storage_path = p_storage_path where image_id = p_image_id;
  update public.pin_images set slot_state = 'active' where image_id = p_image_id and slot_state = 'reserved';
  perform set_config('fiskekartan.activating_image', '', true);
  perform private.enqueue_image_job(p_image_id, 'raw_cleanup', 'sanitized');
  return jsonb_build_object('result', 'activated', 'image_id', p_image_id);
end $$;
