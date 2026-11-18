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