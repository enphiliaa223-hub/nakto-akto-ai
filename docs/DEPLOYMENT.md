# Deployment runbook

This is the production checklist for AKTO AI on Supabase + Vercel. Commands assume PowerShell on Windows; use npm equivalents on other platforms.

The deployment below is **live** at `https://895-07-10-9023.vercel.app` in project `reiutarou/895-07-10-9023`. Both Supabase migrations are applied, the owner account exists, and password login has been verified in production. What remains is adding a provider API key and verifying a live model call.

The free Vercel hostname is `https://895-07-10-9023.vercel.app`. Vercel project names do not support dots, and `895.07.10.9023.app` requires ownership of `9023.app` plus DNS access. `/varcel` is a path, not part of the hostname.

---

## 0. Before you start

You need:

- A Supabase project (owner/admin access)
- A Vercel account connected to GitHub
- A GitHub repository containing this source
- At least one provider API key for live verification
- A domain, or the generated `*.vercel.app` hostname

Keep a password manager available for the owner password and the encryption key. Neither is recoverable from this repository.

---

## 1. Create the Supabase project

1. Create a project at <https://supabase.com/dashboard>.
2. Wait for the database to finish provisioning.
3. From **Project Settings → API**, copy:
   - Project URL
   - `anon` public key
   - `service_role` secret key

Never put the service-role key in a `VITE_` variable or in client code.

### Apply the schema in order

Open **SQL Editor** and run both migrations **in this exact order**:

1. `supabase/migrations/20261022000000_initial_schema.sql`
2. `supabase/migrations/20261023000000_password_auth.sql`

The first migration is additive and creates:

- `profiles`, `provider_configs`, `conversations`, `messages`, `user_preferences`
- RLS policies and browser grants
- the profile/preferences trigger and `set_updated_at()`
- `search_conversations` and the conversation-touch trigger
- `pgcrypto` and `pg_trgm`

The second migration depends on `public.set_updated_at()` and adds:

- `owner_credentials` — server-only scrypt verifier and encrypted internal Supabase password
- `owner_sessions` — server-only opaque sessions with encrypted Supabase tokens
- `login_attempts` — server-only throttling records keyed by a hashed client address

Verify in the SQL editor:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

All eight tables should show `rowsecurity = true`. Browser roles must have no access to `provider_configs`, `owner_credentials`, `owner_sessions`, or `login_attempts`.

If you use the Supabase CLI:

```powershell
supabase link --project-ref <project-ref>
supabase db push
```

Do not run destructive SQL and do not drop existing tables.

### Authentication settings

In **Authentication → Providers → Email**:

- **Keep Email enabled.** Supabase Auth is still the internal identity provider; the server signs in with the owner's internal email and a random password that is stored encrypted and never shown.
- **Disable “Allow new users to sign up.”** There is no public registration in AKTO, and this closes Supabase's public signup endpoint.
- Email confirmation is not required for the owner. `scripts/create-owner.mjs` creates a confirmed user.
- Password reset emails are **not used**. Password changes happen in **Settings → Account** or with `npm run password:set`.

In **Authentication → URL Configuration**:

- **Site URL:** `https://<your-production-domain>`
- No `/reset-password` redirect is needed.

The owner's internal email is never displayed on the AKTO login page.

---

## 2. Prepare environment values

Create `.env.local` from `.env.example`:

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

Generate the encryption key:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Set the public Supabase values and the server-only values. Keep the encryption key in a password manager: losing it makes every stored provider credential and the owner's internal Supabase password unreadable.

### Create the owner and set the initial password

Apply both migrations first. Then set the password as a secret and run the provisioning script:

```powershell
$env:OWNER_PASSWORD = "<a long unique password>"
npm run owner:create -- --email internal@your-domain.example --write-env
Remove-Item Env:OWNER_PASSWORD
```

Or pipe the password from a secret manager:

```powershell
get-secret akto-owner | npm run owner:create -- --email internal@your-domain.example --write-env --password-stdin
```

The script:

- finds an existing auth user by internal email or creates a confirmed one
- reuses the existing user ID, so repeated runs are stable
- provisions `profiles` and `user_preferences` if missing
- stores a scrypt verifier in `owner_credentials`
- rotates the internal Supabase password to a random value and encrypts it; the value is never printed
- revokes existing owner sessions
- writes `OWNER_USER_ID` to `.env.local` with `--write-env`

The password must be at least 12 characters. The script refuses `--password` so the value does not land in shell history; use `OWNER_PASSWORD` or `--password-stdin`.

`OWNER_PASSWORD` is a **provisioning-only** variable. Do not add it to Vercel runtime settings; the running application never reads it.

### Change the password later

From the signed-in app: **Settings → Account → Password**. This verifies the current password, rotates the internal Supabase password, deletes every owner session, and signs out all devices.

Operator reset (if the password is lost):

```powershell
$env:OWNER_PASSWORD = "<new long unique password>"
npm run password:set
Remove-Item Env:OWNER_PASSWORD
```

`npm run password:set` requires `OWNER_USER_ID`, the Supabase service-role key, and `CREDENTIAL_ENCRYPTION_KEY`.

Then disable public signups in Supabase as described above.

---

## 3. Verify locally

```powershell
npm test
npm run lint
npm run typecheck
npm run build
npm run dev
```

Open `http://localhost:5173`:

1. `/api/health` should return `"status":"ok"` and `"database":"ok"`.
2. `/login` shows exactly one password field, a show/hide control, and no email field.
3. Sign in with the owner password. In browser devtools, confirm:
   - the `akto_session` cookie is `HttpOnly`, `SameSite=Strict`, and `Secure` when served over HTTPS
   - no password or Supabase token is stored in `localStorage` or `sessionStorage`
4. Reload the page; the session is restored from the cookie via `/api/auth/session`.
5. Change the password in **Settings → Account**; all sessions should end and the new password should work.
6. Sign in again and use **Sign out everywhere**; the old cookie should no longer restore.
7. Add a provider in **Settings → AI Providers**.
8. Run **Test connection**, **Refresh models**, and **Test model**.
9. Send a chat message, stop mid-stream, retry, and regenerate.
10. Reload in a second browser profile and confirm history/search persists.
11. Change the theme and defaults, then reload.

Only continue once these pass against your live Supabase project. This workspace could not perform them without credentials.

---

## 4. Push to GitHub

```powershell
git init
git add .
git commit -m "AKTO AI with password-only owner login"
git branch -M main
git remote add origin https://github.com/<owner>/<repo>.git
git push -u origin main
```

Before the first push, confirm secrets are not staged:

```powershell
git status --short
git check-ignore -v .env.local
```

`.env.local`, `.env.*`, `node_modules`, `dist`, and `.vercel` are ignored. `.env.example` is intentionally tracked.

---

## 5. Import into Vercel

1. In Vercel, **Add New → Project**, import the GitHub repository.
2. Framework preset: **Vite**. Build command and output directory come from `vercel.json`.
3. Add environment variables for **Production** and **Preview**:

| Name | Value | Sensitive |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL | No |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon key | No |
| `VITE_APP_VERSION` | e.g. `1.0.0` | No |
| `SUPABASE_URL` | same project URL | No |
| `SUPABASE_ANON_KEY` | same anon key | No |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role key | **Yes** |
| `OWNER_USER_ID` | owner `auth.users.id` | **Yes** |
| `CREDENTIAL_ENCRYPTION_KEY` | 32-byte base64/64-hex key | **Yes** |
| `APP_ORIGIN` | `https://<your-domain>` | No |

Do **not** add `OWNER_PASSWORD` to Vercel. It is used only by the local provisioning scripts.

Notes:

- `VITE_` values are required at **build** time. Changing them requires a new deployment.
- Do not add `ALLOW_INSECURE_PROVIDER_URLS` or `ALLOW_PRIVATE_PROVIDER_HOSTS` in production unless you explicitly need a trusted private gateway.
- Mark secrets as sensitive in Vercel so they cannot be read back from the dashboard.

4. Deploy.
5. Set the production domain under **Settings → Domains**, then update `APP_ORIGIN` and the Supabase Site URL to match the final origin. Redeploy if `VITE_` values or `APP_ORIGIN` changed.

`vercel.json` sets the catch-all function to 60 seconds and 1 GB memory, rewrites non-API routes to `index.html`, and adds security headers. If your plan allows longer streaming, raise `maxDuration` deliberately and test the provider's timeout behavior.

---

## 6. Post-deploy verification

Run these in order:

1. `https://<domain>/api/health`
   - expect `configured: true`, `database: "ok"`, `status: "ok"`
   - `missing` must be empty
2. Open `/` while signed out → redirected to `/login`.
3. Confirm `/login` has no email field and no public registration link.
4. Sign in with the owner password → app shell loads.
5. Confirm the session cookie is `HttpOnly`, `SameSite=Strict`, and `Secure`; confirm no token or password appears in `localStorage`/`sessionStorage`.
6. Request `/api/providers` without a Bearer token → `401`. Request it with a non-owner token → `403`.
7. Add a provider, test it, refresh models, test a model.
8. Send a streaming message with each reasoning preset you intend to use.
9. Confirm provider keys are absent from:
   - browser network responses (only masked hints should appear)
   - browser storage
   - Vercel function logs
10. Change the password in **Settings → Account**, then sign in with the new password. Confirm old sessions no longer restore.
11. Use **Sign out everywhere** and confirm every device is signed out.
12. Test history search across a title and a message body.
13. Confirm `/api/health` and other API responses include `Cache-Control: no-store`.
14. Confirm the deployed CSP allows only the expected Supabase and same-origin connections.

Record failures with the request id from the JSON error body. Do not paste keys, passwords, or tokens into issues.

---

## 7. Rotation and rollback

### Deploying a new version

Vercel keeps immutable deployments. Use **Instant Rollback** to return to a known-good deployment. Database migrations are additive, so an app rollback does not remove tables. Do not run destructive SQL as part of a routine rollback.

### Rotating the owner password

- Signed in: **Settings → Account → Password**.
- Locked out: `npm run password:set` with a new `OWNER_PASSWORD`.

Both paths replace the scrypt verifier, rotate the internal Supabase password, and revoke owner sessions. Never reuse an old password.

### Rotating the encryption key

1. Announce a short maintenance window; provider requests will fail between the database rewrite and the env update.
2. Set `OLD_CREDENTIAL_ENCRYPTION_KEY` and `NEW_CREDENTIAL_ENCRYPTION_KEY` locally.
3. Run `npm run keys:rotate` (dry run). Resolve any fingerprint or decryption failures before continuing.
4. Run `npm run keys:rotate -- --apply`.
5. Update `CREDENTIAL_ENCRYPTION_KEY` in Vercel to the new key and redeploy immediately.
6. Sign in again (sessions are revoked), then test every provider connection and one chat per provider.
7. Remove the old key from local shell history/password manager only after verification.

The rotation script re-encrypts both provider credentials and the owner's internal Supabase password, then deletes owner sessions. If step 4 succeeds but step 5 cannot be completed, restore the old key in Vercel; the previous ciphertext is gone, so the only recovery is completing the rotation with the new key.

### Rotating provider API keys

Use **Settings → AI Providers → Edit**, enter the new key, save, and run **Test connection**. The old key is overwritten in the encrypted row. Revoke the old key at the provider afterward.

### Changing the owner

1. Create/provision the new internal auth user with `npm run owner:create -- --email <new-internal-email> --write-env`.
2. Update `OWNER_USER_ID` in Vercel to the new user ID.
3. Redeploy.
4. Sign in with the new owner password and re-create provider credentials intentionally.
5. Delete or disable the old auth user in Supabase.

Provider configurations and conversations are owner-scoped; do not expect them to transfer automatically.

---

## 8. Operational checks

- **Vercel logs:** function errors include a request id but should never include passwords, provider keys, or bearer tokens.
- **Supabase logs:** check Auth and Postgres logs after failed sign-ins or RLS errors.
- **Login throttling:** failures are recorded in `login_attempts` by hashed client address. The raw IP is not stored.
- **Usage:** monitor provider spend in each provider dashboard. AKTO does not enforce per-provider budgets.
- **Backups:** enable Supabase backups appropriate to your plan. The encryption key is not stored in the database; back it up separately.
- **Uptime:** monitor `/api/health` externally, but treat it as a shallow check: it verifies config and a `profiles` query, not provider availability.

---

## 9. Known deployment limits

- Vercel function duration caps long streams. `vercel.json` uses 60 seconds.
- Login throttling is DB-backed and therefore shared across instances; other API rate limits are in-memory per function instance.
- SSE behavior depends on the Vercel runtime and any proxy in front of the domain; verify streaming after adding a CDN or custom proxy.
- The app is intentionally single-owner. Multi-user workspaces are out of scope.
- Supabase Auth still requires an internal email for the owner; it is hidden from the UI but visible to Supabase administrators.
- Public Supabase signup must be disabled separately; AKTO has no signup route.
- Live migrations, RLS, password login, provider calls, and Vercel deployment remain unverified until performed with real credentials.
