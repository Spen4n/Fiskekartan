-- get_public_profile_by_id (M3, D-34, D-46): the same data as get_public_profile(username), keyed by the
-- stable user id so a profile can be opened from a pin's creator link without a username hint.
-- Returns one row for a visitable owner (confirmed, not deleted, no deletion request, has a design)
-- and no row otherwise. A uuid cannot be enumerated; unknown and non-visitable ids look the same.
create function public.get_public_profile_by_id(p_user_id uuid)
returns table (username text, design_data jsonb, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.username, d.design_data, p.user_id
  from public.profiles p
  join public.user_pin_designs d on d.user_id = p.user_id
  where private.visitable_owner(p_user_id) is not null
    and p.user_id = p_user_id
  limit 1
$$;
revoke execute on function public.get_public_profile_by_id(uuid) from public, anon, authenticated;
grant execute on function public.get_public_profile_by_id(uuid) to anon, authenticated;
