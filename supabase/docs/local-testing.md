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
