-- PV-9 / D-23 (task 2.8): email change is unavailable in v1, also for direct
-- Supabase Auth API calls. Auth records a requested change in
-- auth.users.email_change and a confirmed change in auth.users.email; this
-- guard rejects both, so the API request fails and no change is stored.
-- Account deletion and email confirmation do not touch these columns.
create function private.block_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email
     or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change) then
    raise exception 'email_change_disabled' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function private.block_email_change() from public, anon, authenticated;

create trigger block_email_change
  before update of email, email_change on auth.users
  for each row execute function private.block_email_change();