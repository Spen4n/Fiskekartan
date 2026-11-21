-- get_profile_favorite_total: return no row for a non-visitable or unknown profile (as before),
-- so the answer does not differ from "no such profile" (D-34). A plain aggregate always returns one row.
create or replace function public.get_profile_favorite_total(p_user_id uuid)
returns table (favorite_total int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.visitable_owner(p_user_id) is null then
    return;
  end if;
  return query
    select coalesce(sum(r.favorite_count), 0)::int
      from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
     where p.owner_id = p_user_id and p.pin_type = 'normal' and p.visibility = 'public'
       and r.deleted_at is null and r.admin_removed_at is null;
end $$;
