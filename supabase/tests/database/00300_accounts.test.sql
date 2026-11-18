-- Step B tests (tasks 4.6, 4.7, 4.9 to 4.13): sign-up, design validation with the
-- shared fixtures, username rules, profile privacy and the privilege matrix.
begin;
select plan(70);

-- Shared fixtures (src/pin-design/fixtures): SQL agrees with the TypeScript validator.
create temp table fixtures (kind text, name text, doc jsonb);
insert into fixtures values
  ('invalid', 'bad-shape', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"star","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'bad-size', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"XL","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'color-48', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":48,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'color-fraction', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":1.5,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'color-string', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":"1","size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'four-shapes', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0},{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0},{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0},{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'gap-3', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":3}]}'),
  ('invalid', 'not-object', '[1,2,3]'),
  ('invalid', 'null', 'null'),
  ('invalid', 'palette-version-2', '{"schemaVersion":1,"paletteVersion":2,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'position', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"gapAbove":0,"y":1}]}'),
  ('invalid', 'rotation-360', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":360,"gapAbove":0}]}'),
  ('invalid', 'rotation-negative', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":-15,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'rotation-step', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":10,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'rotz', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"rotZ":15,"gapAbove":0}]}'),
  ('invalid', 'schema-version-2', '{"schemaVersion":2,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('invalid', 'unknown-key', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"gapAbove":0}],"name":"x"}'),
  ('invalid', 'unknown-shape-key', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"gapAbove":0,"glow":true}]}'),
  ('invalid', 'zero-shapes', '{"schemaVersion":1,"paletteVersion":1,"shapes":[]}'),
  ('valid', 'flotet', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"gapAbove":0},{"shape":"sphere","color":9,"size":"M","rotX":0,"rotY":0,"gapAbove":0},{"shape":"cylinder","color":15,"size":"S","rotX":0,"rotY":0,"gapAbove":0}]}'),
  ('valid', 'key-order', '{"shapes":[{"gapAbove":0,"rotY":90,"rotX":45,"size":"S","color":12,"shape":"octahedron"}],"paletteVersion":1,"schemaVersion":1}'),
  ('valid', 'max-values', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"heart","color":47,"size":"L","rotX":345,"rotY":345,"gapAbove":2},{"shape":"torus","color":46,"size":"S","rotX":15,"rotY":330,"gapAbove":1}]}'),
  ('valid', 'single-shape', '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"cone","color":0,"size":"M","rotX":180,"rotY":0,"gapAbove":0}]}');
select is(public.is_valid_pin_design(doc), false, 'invalid fixture bad-shape') from fixtures where kind = 'invalid' and name = 'bad-shape';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture bad-size') from fixtures where kind = 'invalid' and name = 'bad-size';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture color-48') from fixtures where kind = 'invalid' and name = 'color-48';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture color-fraction') from fixtures where kind = 'invalid' and name = 'color-fraction';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture color-string') from fixtures where kind = 'invalid' and name = 'color-string';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture four-shapes') from fixtures where kind = 'invalid' and name = 'four-shapes';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture gap-3') from fixtures where kind = 'invalid' and name = 'gap-3';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture not-object') from fixtures where kind = 'invalid' and name = 'not-object';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture null') from fixtures where kind = 'invalid' and name = 'null';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture palette-version-2') from fixtures where kind = 'invalid' and name = 'palette-version-2';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture position') from fixtures where kind = 'invalid' and name = 'position';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture rotation-360') from fixtures where kind = 'invalid' and name = 'rotation-360';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture rotation-negative') from fixtures where kind = 'invalid' and name = 'rotation-negative';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture rotation-step') from fixtures where kind = 'invalid' and name = 'rotation-step';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture rotz') from fixtures where kind = 'invalid' and name = 'rotz';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture schema-version-2') from fixtures where kind = 'invalid' and name = 'schema-version-2';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture unknown-key') from fixtures where kind = 'invalid' and name = 'unknown-key';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture unknown-shape-key') from fixtures where kind = 'invalid' and name = 'unknown-shape-key';
select is(public.is_valid_pin_design(doc), false, 'invalid fixture zero-shapes') from fixtures where kind = 'invalid' and name = 'zero-shapes';
select is(public.is_valid_pin_design(doc), true, 'valid fixture flotet') from fixtures where kind = 'valid' and name = 'flotet';
select is(public.is_valid_pin_design(doc), true, 'valid fixture key-order') from fixtures where kind = 'valid' and name = 'key-order';
select is(public.is_valid_pin_design(doc), true, 'valid fixture max-values') from fixtures where kind = 'valid' and name = 'max-values';
select is(public.is_valid_pin_design(doc), true, 'valid fixture single-shape') from fixtures where kind = 'valid' and name = 'single-shape';
-- Sign-up creates profile, settings and a copy of the active default design.
select tests.create_user('alice@example.test', true, 'Alice_1') as alice \gset
select tests.create_user('bob@example.test', true, 'bob') as bob \gset
select tests.create_user('carol@example.test', false, 'carol') as carol \gset
select tests.create_user('admin@example.test', true, 'admin_user') as adm \gset
select tests.make_admin(:'adm');

select is((select username from public.profiles where user_id = :'alice'), 'Alice_1', 'sign-up stores the username');
select is((select row(default_pin_visibility, map_style, background_theme)::text from public.user_settings where user_id = :'alice'),
          '(private,original,lake)', 'sign-up creates default settings');
select is((select design_data from public.user_pin_designs where user_id = :'alice'),
          (select design_data from public.pin_design_defaults where is_active), 'sign-up copies the active default design');
select is((select count(*)::int from public.pin_design_defaults where is_active), 1, 'exactly one active default');
select ok((select bool_and((s ->> 'gapAbove')::int = 0) from public.pin_design_defaults d, jsonb_array_elements(d.design_data -> 'shapes') s where d.default_version = 1),
          'Flötet has gapAbove 0 on every shape');
select throws_ok($$select tests.create_user('dup@example.test', true, 'ALICE_1')$$, 'FK011', 'username_taken', 'duplicate username ignoring case aborts sign-up');
select throws_ok($$select tests.create_user('bad@example.test', true, 'ab')$$, 'FK013', 'invalid_username', 'a 2-character username aborts sign-up');
select throws_ok($$select tests.create_user('bad2@example.test', true, 'has space')$$, 'FK013', 'invalid_username', 'a username with a space aborts sign-up');
select is((select count(*)::int from auth.users where email in ('dup@example.test', 'bad@example.test', 'bad2@example.test')), 0, 'aborted sign-ups leave no account');
select throws_ok($$insert into public.pin_design_defaults values (2, '{"schemaVersion":1}', false)$$, '23514', null, 'invalid default design is rejected');
select throws_ok($$insert into public.pin_design_defaults values (3, (select design_data from public.pin_design_defaults where default_version = 1), true)$$, '23505', null, 'a second active default is rejected');

-- Owner access and settings.
select tests.authenticate_as(:'alice');
select is((select count(*)::int from public.profiles), 1, 'a user sees only the own profile row');
select is((select count(*)::int from public.user_settings), 1, 'a user sees only the own settings row');
select is((select count(*)::int from public.user_pin_designs), 1, 'a user sees only the own design row');
select lives_ok($$update public.user_settings set map_style = 'classic', background_theme = 'deep_sea', default_pin_visibility = 'public'$$, 'owner updates own settings');
select throws_ok($$update public.user_settings set background_theme = 'coral_reef'$$, '23514', null, 'background_theme accepts only lake and deep_sea');
select throws_ok($$update public.user_settings set map_style = 'satellite'$$, '23514', null, 'map_style accepts only original and classic');
select throws_ok($$update public.user_pin_designs set design_data = '{"schemaVersion":1,"paletteVersion":1,"shapes":[]}'$$, '23514', null, 'an invalid design cannot be saved');
select lives_ok($$update public.user_pin_designs set design_data = '{"schemaVersion":1,"paletteVersion":1,"shapes":[{"shape":"heart","color":47,"size":"L","rotX":15,"rotY":30,"gapAbove":2}]}'$$, 'owner saves a valid design');
select throws_ok($$update public.profiles set username = 'renamed'$$, '42501', null, 'profiles cannot be updated directly');
select throws_ok($$update public.user_pin_designs set user_id = gen_random_uuid()$$, '42501', null, 'user_id of a design cannot be changed');
select throws_ok($$insert into public.user_settings (user_id) values (gen_random_uuid())$$, '42501', null, 'settings rows cannot be inserted through the API');
select throws_ok($$select * from public.pin_design_defaults$$, '42501', null, 'defaults are not readable through the API');
select throws_ok($$select * from public.admin_users$$, '42501', null, 'admin_users is not readable by a user');
select tests.clear_auth();
select is((select count(*)::int from public.user_settings where user_id = :'bob' and map_style = 'original'), 1, 'another user''s settings are unchanged');

-- change_username: validation, uniqueness, 30-day rule.
select tests.authenticate_as(:'bob');
select throws_ok($$select public.change_username('x')$$, 'FK013', 'invalid_username', 'change_username rejects an invalid name');
select throws_ok($$select public.change_username('alice_1')$$, 'FK011', 'username_taken', 'change_username rejects a taken name ignoring case');
select lives_ok($$select public.change_username('Bob_2')$$, 'first change succeeds');
select tests.clear_auth();
select ok((select username = 'Bob_2' and username_changed_at > now() - interval '1 minute' from public.profiles where user_id = :'bob'), 'change records name and time');
select tests.authenticate_as(:'bob');
select throws_ok($$select public.change_username('Bob_3')$$, 'FK012', 'username_change_too_soon', 'a second change within 30 days is rejected');
select tests.clear_auth();
update public.profiles set username_changed_at = now() - interval '30 days 1 second' where user_id = :'bob';
select tests.authenticate_as(:'bob');
select lives_ok($$select public.change_username('Bob_3')$$, 'a change after 30 days succeeds');

-- Unverified accounts are treated like Guests.
select tests.authenticate_as(:'carol');
select throws_ok($$select public.change_username('carol_2')$$, '28000', 'not_authenticated', 'an unverified account cannot use account functions');

-- Public profile: exact key, username and design only, no enumeration.
select tests.as_anon();
select is((select array_agg(username) from public.get_public_profile('alice_1')), array['Alice_1'], 'anon reads a profile case-insensitively');
select ok((select design_data is not null from public.get_public_profile('Alice_1')), 'profile returns the design for a user without public pins');
select is_empty($$select * from public.get_public_profile('carol')$$, 'unconfirmed account is not visitable');
select is_empty($$select * from public.get_public_profile('nobody_here')$$, 'unknown name returns nothing');
select is_empty($$select * from public.get_public_profile('%')$$, 'malformed or pattern name returns nothing');
select is_empty($$select * from public.get_public_profile('Ali')$$, 'prefixes do not match');
select throws_ok($$select * from public.profiles$$, '42501', null, 'anon cannot read profiles directly');
select throws_ok($$select * from public.user_pin_designs$$, '42501', null, 'anon cannot read designs directly');
select tests.clear_auth();
update public.profiles set deletion_requested_at = now() where user_id = :'alice';
select tests.as_anon();
select is_empty($$select * from public.get_public_profile('Alice_1')$$, 'deletion-requested account is not visitable');
select tests.clear_auth();

-- Admins get no extra access to account tables, with or without MFA.
select tests.authenticate_as(:'adm', 'aal2');
select is((select count(*)::int from public.profiles), 1, 'admin with aal2 sees only the own profile');
select is((select count(*)::int from public.user_settings), 1, 'admin with aal2 sees only the own settings');
select is((select count(*)::int from public.user_pin_designs), 1, 'admin with aal2 sees only the own design');
select throws_ok($$select * from public.admin_users$$, '42501', null, 'admin with aal2 cannot read admin_users through the API');
select tests.authenticate_as(:'adm', 'aal1');
select is((select count(*)::int from public.profiles), 1, 'admin with aal1 sees only the own profile');
select is((select count(*)::int from public.user_settings where user_id <> :'adm'), 0, 'admin with aal1 sees no other settings');
select tests.clear_auth();

select * from finish();
rollback;