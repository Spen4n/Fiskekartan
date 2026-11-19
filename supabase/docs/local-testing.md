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

The script reads the service key from `npx supabase status -o env` at run time and pipes it to `psql` over stdin. It never writes the key to a file. The function URL inside the Docker network is `http://kong:8000/functions/v1/storage-worker`.

If the edge runtime does not see a new function directory, run `npx supabase stop` and `npm run db:start`. `docker restart supabase_edge_runtime_Fishingproject` restarts the worker.

Hosted project: store the project's function URL and the key that the function sees as `SUPABASE_SERVICE_ROLE_KEY` in the Vault under the same two names (SQL editor: `select vault.create_secret('<value>', 'storage_worker_service_key')`). The function rejects any other bearer token with 401.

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
Only private spots can be created in this version; there is no visibility choice yet. Spots appear in the list only (no pin symbols on the map yet).

### H2 test status

- Manual testing on PC: approved by the owner (right-click menu, + button, creating spots, cancel, drag guard, My Fishing Spots list, map navigation, persistence after reload, sign-out).
- Manual mobile testing: still open.
- Before own public pins are introduced, a server-side `list_own_pins` function is needed. The list currently queries `pins` with `visibility = 'private'` because `owner_id` is not granted to clients, so own public pins would not appear.
- Later improvements: pagination of My Fishing Spots (there is no explicit limit; the API row cap applies) and a review of the error message texts (restricted area, session expired, invalid input).
