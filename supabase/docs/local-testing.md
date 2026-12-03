# Local testing notes

## Creating users

The sign-up trigger `private.handle_new_user` requires a username in the user metadata (`raw_user_meta_data.username`, 3 to 20 characters from `A-Z a-z 0-9 _`, unique ignoring case). An invalid or missing username aborts the registration on purpose (Requirements 3.1 to 3.5).

- **Supabase Studio "Add user" does not work.** The form only sends email and password, so the trigger rejects it and Studio shows "Failed to create user: API error happened while trying to communicate with the server". This is expected and the rule is not relaxed for Studio.
- **Use the Auth API instead**, with `data.username`:

  ```powershell
  $body = '{"email":"you@example.test","password":"a-long-password","data":{"username":"your_name"}}'
  Invoke-RestMethod -Method Post -Uri http://127.0.0.1:54321/auth/v1/signup `
    -Headers @{ apikey = '<publishable key from npx supabase status>' } -ContentType 'application/json' -Body $body
  ```

  The confirmation email arrives in the local mailbox at http://127.0.0.1:54324, and its link opens the web client at http://localhost:5173.
- In tests, use `tests.create_user(email, confirmed, username)` (pgTAP) or `createUser(tx, email, confirmed, username)` (`npm run test:db`).
- The web client's registration form must send the username as `options.data.username` in `supabase.auth.signUp` (task 26.1).

## Network exposure

Supabase CLI publishes ports 54321 to 54324 on all interfaces, and Docker Desktop's `"ip"` engine setting has no effect on Windows with WSL 2. A Windows Firewall rule "Fiskekartan: block LAN access to local Supabase" blocks inbound TCP 54321 to 54324 from other devices; local access through 127.0.0.1 is unaffected. Keep the rule while the local stack is used.
## Storage worker (deletion queue)

The Edge Function `storage-worker` deletes files for the deletion queue. `pg_cron` calls it every minute through `pg_net` (`private.storage_worker_tick`), but only when a job is due **and** two Vault secrets exist: `storage_worker_url` and `storage_worker_service_key`. Without them the tick does nothing.

Local setup (after `npm run db:start` and after every `supabase db reset`, which empties the vault):

```powershell
./scripts/setup-local-storage-worker.ps1
```

The script reads the **secret key** (`SECRET_KEY`, `sb_secret_...`) from `npx supabase status -o env` at run time and pipes it to `psql` over stdin. The tick sends it on the `apikey` header; the worker rejects the legacy `SERVICE_ROLE_KEY` JWT, the publishable key and any key on `Authorization`. After pulling the migration `20261202090000_storage_worker_apikey.sql` apply it (`npx supabase migration up`) and run the script again, because an older Vault value holds the legacy JWT. It never writes the key to a file. The function URL inside the Docker network is `http://kong:8000/functions/v1/storage-worker`.

If the edge runtime does not see a new function directory, run `npx supabase stop` and `npm run db:start`. `docker restart supabase_edge_runtime_Fishingproject` restarts the worker.

Hosted project: store the project's function URL and its default secret key (`sb_secret_...`) in the Vault under the same two names (SQL editor: `select vault.create_secret('<value>', 'storage_worker_service_key')`; see the launch runbook, sections 4.6 and 4.7). The function rejects every other key with 401.

Authentication tests (disposable stack only, created with `scripts/New-FL5TestStack.ps1`): set `FL5_TEST_DB_URL` to `postgresql://postgres:postgres@127.0.0.1:55322/postgres` and `FL5_TEST_STACK` to the test directory, then run `npx vitest run --config vitest.db.config.ts supabase/tests/property/storageWorkerAuth.test.ts`. The test reads the keys at run time and never writes them to a file.

## Try sign-in in the web app
1. Start the local stack: `npm run db:start`.
2. Create `.env` in the project root (git-ignored, never committed) with two lines. Take the value from `npx supabase status -o env`: use `PUBLISHABLE_KEY` (or the legacy `ANON_KEY`). Never use `SECRET_KEY` or `SERVICE_ROLE_KEY` in the web client.
   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY value>
   ```
3. `npm run dev`, then open http://localhost:5173 (`site_url` and the redirect list in `supabase/config.toml` cover both `localhost` and `127.0.0.1` on port 5173).
4. Select **My Profile**, choose **Sign up**, enter a username (3 to 20 letters, digits or `_`), email and password (at least 6 characters). The app shows "Check your email to confirm your account."
5. Open Mailpit at http://127.0.0.1:54324, open the message and follow the confirmation link. The web app opens and you are signed in.
6. Select **My Profile** again: it shows "Signed in as <username>" and a **Sign out** button.
Without `.env` the map still works and My Profile shows "Sign-in is not configured."

## Try fishing spots (H2)
Prerequisite: the steps in "Try sign-in in the web app" (local stack running, `.env` set, `npm run dev`).
1. Zoom into the map until the sidebar has slid away. A round **+** button and, once you are signed in, a **My Fishing Spots** button appear at the lower right. Below zoom 7 the **+** is dimmed and shows "Zoom in to place a fishing spot".
2. Signed out: press **+** (at zoom 7 or higher). The app says "Sign in to add a fishing spot" and offers **Sign in**, which opens the same panel as **My Profile**. Sign in.
3. Zoom to 7 or higher. On a computer, right-click the map: a menu with **Add Fishing Spot** appears. Choose it. (Press Escape to close the menu instead.)
4. The form shows the clicked position (read-only). Enter a place name (1 to 80 characters), choose **Yes**, **No** or **Don't know** for the fishing permit, then **Save fishing spot**. The form shows "Fishing spot saved."
5. On a computer or a phone: press **+**. The banner "Tap the map to place your fishing spot" appears and the cursor becomes a crosshair. Drag the map: nothing is created. Click or tap once: the form opens at that point. **Cancel** or Escape leaves placement mode. Zooming out below 7 also ends it.
6. Press **My Fishing Spots**. The spots you saved are listed, newest first. Select one: the map flies to it (zoom 12) and the list closes.
7. Open **My Profile** and sign out. The list and any open form disappear at once. Sign in as a second user: the first user's spots are not shown.
8. Optional: save more than 30 spots within 24 hours. The form then says "You have reached the limit for new fishing spots. Try again later."
Only private spots can be created in this version; there is no visibility choice yet. Since H3, saved spots also appear as 3D pins on the map (see the next section).

## Try 3D pins (H3)
Prerequisite: the steps in "Try sign-in in the web app" (local stack running, `.env` set, `npm run dev`). The pin look is the spike S1 test design (every pin uses the default "Flötet" shapes plus a padlock, because all spots are private). It is not the final design.
1. Sign in and zoom to 7 or higher. Create a spot (**+**, then click the map, or right-click). After **Save fishing spot** the 3D pin appears at that point.
2. Pan, zoom and rotate the map: the pin stays on its spot and the map still pans and zooms when you drag over a pin.
3. Click (computer) or tap (phone) the pin: a card shows the place name and "Fishing permit: Yes / No / Don't know". Close it with **Close**, Escape, a click on an empty map area, or by moving the map. On a computer the cursor becomes a pointer over a pin.
4. Press **+** (placement mode) and click on an existing pin: the create form opens, not the pin card. Right-click is unchanged.
5. Zoom out below 7: the pins disappear at once. Zoom back to 7 or higher: they return.
6. Create more than 20 spots in view (or zoom out so many are in view): at most 20 pins are drawn, the ones nearest to the screen centre. They change as you pan.
7. Sign out: the pins disappear. Sign in as another user: the first user's pins are not shown.

### On a phone
- Start the dev server so the LAN can reach it: `npm run dev -- --host`, then open the printed Network URL on the phone (same Wi-Fi).
- The phone also needs the Supabase API. The Windows Firewall rule "Fiskekartan: block LAN access to local Supabase" blocks inbound TCP 54321 to 54324 on purpose, so `http://<PC-address>:54321` does not work from the phone. Do not weaken that rule for testing without the owner's approval.
- **Recommended (no firewall change): USB port forwarding with `adb reverse`.** Enable USB debugging on the phone, connect it by USB, and run `adb reverse tcp:5173 tcp:5173` and `adb reverse tcp:54321 tcp:54321`. Then open `http://localhost:5173` on the phone (Chrome remote devices, `chrome://inspect/#devices`, shows it too). With `VITE_SUPABASE_URL=http://127.0.0.1:54321` in `.env` (the usual local value) the phone reaches the API through the reverse tunnel, so no `--host` is needed in this case.
- Alternative: a temporary firewall exception for the phone's address, only with the owner's explicit approval, removed after the test.

### H3 test status

- Manual testing on PC: approved by the owner (3D pins at correct positions, pan/zoom, info cards, new pins appear after saving, persistence after reload, pins disappear on sign-out).
- Manual mobile testing on Samsung Galaxy S22 (Chrome via USB and `adb reverse`): approved. Covered the mobile menu in portrait and landscape, globe proportions, map navigation, 3D pins and info cards.
- Note: after a USB disconnect, run the `adb reverse` commands again. Saving after a reconnect without that was not investigated further and is not established as an app bug.
- Still open in task 19.4: `renderPreview` for the Pin Creator, flames for popular pins, extraction of `computePinLayout` (task 19.1), and the user's own pin design (all pins use Flötet for now).

### H2 test status

- Manual testing on PC: approved by the owner (right-click menu, + button, creating spots, cancel, drag guard, My Fishing Spots list, map navigation, persistence after reload, sign-out).
- Manual mobile testing: placement and the list were covered during the H3 mobile test on the Samsung Galaxy S22, where the owner approved the mobile UI in general.
- Resolved (task 26.6, stage 1): the list now calls the `list_own_pins` RPC (migration `20261121094000_list_own_pins.sql`), so own public pins stay in My Fishing Spots and on the map. The client reads it in pages of 500 (keyset on `pin_id`) and sorts newest first.
- Later improvements: a review of the error message texts (restricted area, session expired, invalid input).

## Try Pin Creator (v1)
Prerequisite: the steps in "Try sign-in in the web app" (local stack running, `.env` set, `npm run dev`).
1. Sign in, then open **My Profile** and press **Edit Pin Design**. The Pin Creator opens as a panel (a full-screen sheet on a phone). It starts with your saved design (new accounts: "Flötet").
2. The preview shows the pin in 3D. Drag it to turn it around; it also turns slowly by itself unless your system asks for reduced motion.
3. Under **Layers, top to bottom** select a layer: it gets a light outline in the preview. Change its shape (9 choices), colour (48 swatches), size (Small, Medium, Large), **Rotation X** and **Rotation Y** (15° steps, no Z) and **Gap above**.
4. **Add layer** (up to 3) and the ✕ button (at least 1 stays). The ▲ and ▼ buttons change the stacking order.
5. **Reset to default** sets the editor back to Flötet. It is only a draft until you save.
6. After any change the header shows "Unsaved changes" and **Save pin design** becomes available. Press it: "Pin design saved."
7. Press **Close** with unsaved changes: "Discard changes?" appears. **Keep editing** stays; **Discard** closes and your saved design is not touched. Escape works the same way.
8. Zoom the map to 7 or higher: all your spots now show the new design (spots that are copies of other users' pins would keep the default; none can exist yet).
9. Reload the page and sign in again: the design is still there. Sign in as a second user: they have their own design (Flötet) and cannot read or change yours.
If your browser cannot create a WebGL context, the preview shows "3D preview unavailable" and the editor still works and saves.

## Pin Creator on mobile (layout)

Open the Pin Creator on a phone (see "On a phone" above) and check:
1. Portrait: the title and **Close** stay at the top, the 3D preview sits directly below and does not scroll, and the whole pin is visible in it.
2. Portrait: only the area under the preview scrolls (layers and settings). The page behind does not scroll.
3. Portrait: **Save pin design** and its message are pinned at the bottom and always reachable.
4. Dragging a finger on the preview rotates the pin; dragging elsewhere scrolls the settings.
5. Rotate to landscape (no reload): header and footer merge into one top toolbar with the title, a dot and "Unsaved" after a change, **Save**, **Close** and a collapse button. There is no bottom Save panel.
6. Landscape: preview on the left stays fixed, settings on the right scroll. "Pin design saved." appears in the toolbar after saving.
7. Landscape: the collapse button shrinks the toolbar to a thin bar with **Show toolbar** and the unsaved dot. Expanding brings Save and Close back. Collapsing never changes the design or marks it unsaved.
8. Escape (or Close) with unsaved changes shows "Discard changes?" above everything, also while collapsed, and both buttons work in landscape. Rotating back to portrait shows the normal header and footer.

Tap-to-select (task 19.5):
1. There is no "Drag the preview to rotate it..." text any more. Dragging the preview still rotates the pin and the selected layer still has a light outline.
2. Tap a shape in the 3D preview: that layer is selected in the list and its values show in the open settings group. Tapping the empty background changes nothing, and a drag (even one that starts on a shape) rotates without selecting. Selecting never marks the design as unsaved.

### Global fullscreen
One fullscreen button for the whole app sits in the top-right corner on desktop and phones (only where the browser supports fullscreen). The Pin Creator has no fullscreen button of its own. Check on a phone:
1. On the map, tap **Enter fullscreen**: the whole app fills the screen and the button becomes **Exit fullscreen**.
2. Open the Pin Creator: the page stays fullscreen. The button stays visible and tappable, and it does not cover Close or Save.
3. Close the Pin Creator: the page is still fullscreen.
4. Rotate between portrait and landscape: the page stays fullscreen and the layout fits.
5. Leave fullscreen with the button, enter again and leave with the system back gesture: the button label follows each time.
6. In fullscreen, all map and editing functions still work (pan, zoom, pins, menus, Pin Creator editing and saving). With unsaved changes, Escape (or back) leaves fullscreen first and does not discard anything. A second Escape asks "Discard changes?".

### Pin Creator v1 test status
- PC: the owner approved the Pin Creator layout and functions (accordion, simplified layer list, saving, propagation to map pins).
- Samsung Galaxy S22 (Chrome via USB and `adb reverse`): the owner approved the portrait and landscape layout, the fixed preview while scrolling, the compact toolbar with Save and Close, the collapsible toolbar, fullscreen mode and the removed hint text. Saving works. An earlier save error was caused by a loose USB cable breaking the connection to the local Supabase server, not by the app.
- Accepted: the bottom shape can be partly outside the preview frame.
- Selecting a layer by tapping/clicking its 3D shape is covered by automated tests. Full manual verification has not yet been explicitly reported by the owner.
- Still open:
  - No UI for changing the layer order. The up/down arrows were removed by owner decision; the internal reorder support remains. Drag-and-drop is a possible future solution.
  - Direct rotation of individual shapes by dragging is not implemented.
  - Popularity flames and the remaining parts of task 19.4.


## Map 3D pins (style C)
Style C is the permanent look of map pins (owner decision; the temporary `?pinStyle` switch is removed):
- Each pin is tilted 25° toward the viewer, pivoting at its base, and spins slowly (about 25°/s) around its own vertical axis. Only the pin overlay is redrawn (about 12 fps while the map is idle); the map itself is never repainted for it.
- Private pins show a small static padlock icon (bronze and ivory, dark outline) at the upper right of the pin. It is a flat screen-facing icon: it does not spin and does not change the clickable area.
- Map pins use softer lighting (lighter undersides). The Pin Creator preview lighting is unchanged.
- The spin stops when the tab is hidden, below zoom 7, or when the system asks for reduced motion (pins then stay tilted and still).

Visual check on the PC and on the Galaxy S22 (sign in, have a few spots including at least one private, zoom to 7 or higher; on the phone use the PC's LAN address instead of `localhost`):
1. The pins lean toward you and turn slowly, and they stay anchored to their spots while you pan and zoom.
2. Undersides and dark colours are readable, black stays black and light colours do not look blown out.
3. Private pins show the padlock at the upper right; it stays upright and does not turn with the pin.
4. Tapping or clicking a pin (also near the padlock) opens its card; dragging over a pin still pans the map.
5. Leave the map idle for a minute or two: battery and heat are acceptable on the phone.
6. Switch to another tab or turn on reduced motion in the system: the spin stops (pins stay tilted and still); zoom out below 7 and the pins disappear.

## Try Fish Compendium and species
Prerequisite: the steps in "Try sign-in in the web app" (local stack running, `.env` set, `npm run dev`; for a phone, see "On a phone"). The species register has 27 approved species. Illustrations and facts come later: the detail view shows a placeholder fish and "Information coming later."

1. **Signed out:** open **Fish Compendium** in the menu (sidebar on PC, hamburger menu on a phone). The list shows all species (English name and scientific name in italics). Type `gadd`, `pike` or `esox`: the list filters. Select **Northern pike**: the detail shows the name, the scientific name, "Swedish name: Gädda" and "Information coming later." **Back to list** returns to the list. Escape or **Close** closes the panel. On a phone the panel fills the screen and the fullscreen button stays reachable.
2. **Species on a spot:** sign in, zoom to 7 or higher, place a spot (**+**). In **Fish species (optional)** type `abb` and wait a moment: select **European perch**. Add **Northern pike** and **Arctic char** the same way. The chips keep the order; use the **‹** and **›** buttons to move a species earlier or later, and **×** to remove one. Save the spot.
3. **Read back:** click or tap the new pin. The small card shows the species in the saved order. Select one: the Fish Compendium opens on that species, and **Back to list** shows the full list.
4. **Limit:** add species until there are 15. The search box is then disabled and the form says "You can add up to 15 species." Remove one to continue.
5. **Privacy (optional):** sign out or sign in as another user: the spot (and its species) is not shown. The Fish Compendium itself stays available.


## Try the pin popup

Prerequisite: the steps in "Try sign-in in the web app" (local stack running, `.env` set, `npm run dev`; for a phone see "On a phone"). Create a spot with a note and photos first if you want to see them.

On the PC:
1. Sign in, zoom to 7 or higher. Hover a pin for about a quarter of a second: a small preview (name, permit, thumbnails, fish) appears. Move away: it disappears.
2. Click the pin: the large popup opens. Left: your animated 3D pin (drag to rotate). Right: name, permit, description, your private note (owner only), photos with **View gallery**, and the fish cards at the bottom.
3. **View gallery** opens all photos (Previous/Next). Escape closes the viewer first, a second Escape closes the popup. The **X** also closes it.
4. Select a fish card: the same panel shows the species page; **Back to fishing spot** returns.
5. Use **Make public** or **Make private** in the popup (the publication notice appears first).
6. Press the bin (bottom right): the confirmation says the spot and its photos are removed permanently. **Cancel** changes nothing. **Delete permanently** removes the spot, its pin disappears from the map and the popup closes.
7. The fullscreen button (top right) stays usable while the popup is open. There is no edit pencil, no favourite button and no report button yet (see `src/pins/popup/README.md`).

On a Samsung Galaxy S22 (Chrome):
1. Tap a pin: the small preview appears. Tap empty map: it closes. Tap the pin again and then **Open** (or tap the preview itself): the popup opens.
2. Portrait: the popup is stacked (pin, text, fish row) and scrolls. Landscape: two columns, compact; the X stays at the top right.
3. Check that all buttons are easy to hit, the bin is bottom right, and the turntable stops if "Remove animations" is on in Android settings.

## Try My Profile (M3)

Prerequisite: the local stack is running, the new migration is applied (`npx supabase migration up`), `.env` is set and `npm run dev` is running (phone: see "On a phone"). To see popular spots, make a few of your spots public; for another user's profile use a second account that has public spots.

On the PC:
1. As a guest, choose **My Profile**: the sign-in panel opens. Sign in: it switches to your profile at once.
2. Your profile: left, your animated 3D pin (drag to rotate). Right: your name, the favourites received (heart and number, 0 is shown), **Most popular spots** (up to three cards; missing ones are dimmed "No spot yet" boxes that do nothing), then **My favourites**, **Photos** and **More about <you>** as dashed "Coming soon" boxes (not buttons). Each card has a grey map-glyph box where the mini-map will go later.
3. **Edit Pin Design** opens the Pin Creator on top of the profile. **Sign out** signs out and closes the profile.
4. **Show more** opens the list of all your spots, oldest published first, with a filter **All / Private / Public** and **Load more** (six at a time).
5. Click a card: the pin popup opens above the profile. In the popup, **View on Map** closes both and flies to the spot. Double-clicking a card does the same (a single click waits a quarter of a second).
6. Open another user's pin (a public spot): **Created by <name>** is now a link. It opens that profile (also when signed out): public spots only, no filter, no favourites box. **Back** returns to the previous profile, **×** or Escape closes.
7. The fullscreen button (top right) stays usable.

On a Samsung Galaxy S22 (Chrome):
1. Open the menu, tap **My Profile**. Portrait: a full-screen sheet with the pin on top, everything stacked; scroll to see all sections. Landscape: two columns (pin left).
2. Check that **Back**, **×**, the cards, **Show more** and the filter are easy to hit (at least 44 px), that the fullscreen button is not covered, and that the turntable stops with "Remove animations" on.
## Try 100 species in pins
The species picker, saved order and compact species view in pin and area panels work with the 27 species in the current local database. All 100 species are available only after `20261201090000_species_register_100.sql` is applied (owner approval and a backup first) or in a disposable stack (`scripts/New-FL5TestStack.ps1`). Steps, review mode (`npm run dev:compendium`), limitations and test results: `docs/pins-compendium-100-delivery.md`.
