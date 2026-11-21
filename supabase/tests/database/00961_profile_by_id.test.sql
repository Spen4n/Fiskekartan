-- get_public_profile_by_id (M3): same semantics as get_public_profile, keyed by user id.
begin;
select no_plan();

select tests.create_user('pid_a@example.test', true, 'pid_a') as a \gset
select tests.create_user('pid_u@example.test', false, 'pid_u') as u \gset

select tests.as_anon();
select is((select username from public.get_public_profile_by_id(:'a')), 'pid_a', 'anon reads a visitable profile by id');
select is((select user_id from public.get_public_profile_by_id(:'a')), :'a'::uuid, 'returns the user id');
select ok((select design_data is not null from public.get_public_profile_by_id(:'a')), 'returns the design');
select is((select design_data from public.get_public_profile_by_id(:'a')), (select design_data from public.get_public_profile('pid_a')), 'same design as get_public_profile');
select is_empty($$select * from public.get_public_profile_by_id(gen_random_uuid())$$, 'unknown id returns no row');
select is_empty(format('select * from public.get_public_profile_by_id(%L)', :'u'), 'unconfirmed account returns no row');
select is_empty($$select * from public.get_public_profile_by_id(null)$$, 'null id returns no row');

select tests.clear_auth();
update public.profiles set deletion_requested_at = now() where user_id = :'a';
select tests.as_anon();
select is_empty(format('select * from public.get_public_profile_by_id(%L)', :'a'), 'deletion-requested account returns no row');

select tests.clear_auth();
select * from finish();
rollback;
