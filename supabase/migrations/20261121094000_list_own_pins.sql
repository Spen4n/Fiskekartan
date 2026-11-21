-- list_own_pins: the caller's own pins (normal and Favorite_Copies), public and private.
-- Needed because pins.owner_id is not granted to API roles, so a client cannot filter "own"
-- by column, and plain select only returns own PRIVATE pins reliably (public pins of other
-- users are visible too). Closes the documented gap in the Web_Client listOwnPins.
--
-- Returns no other user's data. Deleted and administrator-removed pins are excluded (they have
-- no pins row or a registry mark). Keyset pagination by pin_id (same as list_profile_pins):
-- pass the last pin_id of the previous page as p_after. p_limit is clamped to 1..500.
create function public.list_own_pins(p_limit int default 200, p_after uuid default null)
returns table (pin_id uuid, pin_type text, visibility text, name text,
               latitude double precision, longitude double precision,
               permit_required text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := private.assert_user();
begin
  return query
    select p.pin_id, p.pin_type, p.visibility, p.name, p.latitude, p.longitude, p.permit_required, p.created_at
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
     where p.owner_id = v_uid
       and r.deleted_at is null and r.admin_removed_at is null
       and (p_after is null or p.pin_id > p_after)
     order by p.pin_id
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;

revoke execute on function public.list_own_pins(int, uuid) from public, anon, authenticated;
grant execute on function public.list_own_pins(int, uuid) to authenticated;
