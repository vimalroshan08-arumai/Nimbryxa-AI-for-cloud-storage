# Admin access and security setup

The admin overview is denied unless both checks pass on the Cloudflare Worker:

- The authenticated Supabase user ID exactly matches `ADMIN_USER_IDS`.
- The validated Supabase access token has `aal2`, which means the session completed multi-factor authentication.

The browser never grants admin rights by email, user metadata, local storage, or a client-side role flag. The admin API only returns aggregate counts and service configuration states; it does not return account emails, file names, or file contents. The SQL summary function is executable only by `service_role` and uses a fixed empty search path.

## Enable the owner account

1. In Supabase Auth, enable a multi-factor method (TOTP is supported) and enroll the owner account. Confirm that the app session has an MFA-verified level (`aal2`).
2. Find the owner's immutable Auth user UUID in **Supabase Dashboard → Authentication → Users**.
3. Set the Cloudflare Worker secret to that UUID (replace the placeholder locally; do not commit the value):

   ```powershell
   npx wrangler secret put ADMIN_USER_IDS
   ```

   The setting accepts comma-separated UUIDs for an explicitly approved small admin allowlist. For this single-owner setup, enter only the owner's UUID.
4. Ensure the existing `SUPABASE_SERVICE_ROLE_KEY` Worker secret is configured. It must never be added to a `VITE_*` variable or shipped to the browser.
5. Apply the Supabase migration `20261219170000_admin_dashboard_security.sql`, then deploy the Worker and frontend together.

If the allowlist or MFA is missing, admin access stays closed. Rotating an account or changing its email does not grant access; update the server-side UUID allowlist deliberately.
