-- Task 30.4 (D-44; Requirements 20.13, 20.21): storage_alerts.detail and
-- storage_deletion_queue.last_error contain no user ids. {image_id} stays.
--
-- Where user ids came from: the reconciler writes 'unknown image object bucket=uploads-raw
-- name={uploader_id}/{image_id}'. Raw object names start with the uploader id. Every writer
-- (raise_storage_alert, fail_deletion_job, refuse_deletion_job) already passes its text through
-- private.sanitize_alert_detail, so the redaction is added there, in one place:
--   A. uploads-raw object names: 'uploads-raw name=<uuid>/...' or 'uploads-raw/<uuid>/...'
--      become '...<user>/...'.
--   B. any '<uuid>/<uuid>' pair that is not followed by a file extension (a raw path
--      '{uploader_id}/{image_id}'; processed names '{image_id}/{token}.webp' are not touched)
--      becomes '<user>/<uuid>'.
--   C. explicit labels 'uploader_id=<uuid>', 'user_id: <uuid>', 'owner=<uuid>' and similar keep
--      the label and redact the id.
-- The reconciler's de-duplication and resolution compare sanitised text on both sides, so they
-- keep working: two raw objects of different uploaders with the same image id now share one
-- alert text. The storage-worker Edge Function logs only job id and job type.
-- Existing alert rows are not rewritten.
create or replace function private.sanitize_alert_detail(p_detail text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v text := p_detail;
  c_uuid constant text := '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
begin
  if v is null then
    return null;
  end if;
  -- User ids (D-44), first so that nothing below changes their shape
  v := regexp_replace(v, '(uploads-raw(\s+name=|/))' || c_uuid || '/', '\1<user>/', 'gi');
  v := regexp_replace(v, '\m' || c_uuid || '/(' || c_uuid || ')(?![.A-Za-z0-9])', '<user>/\1', 'g');
  v := regexp_replace(v, '\m(uploader_id|uploader|user_id|owner_id|user|owner)(\s*[=:]\s*)' || c_uuid, '\1\2<user>', 'gi');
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
