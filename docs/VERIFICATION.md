# Verification log

Date: 2026-10-22  
Environment: Windows, Node.js v24.19.0, npm 11.17.0  
Working directory: `C:\Users\Lenovo\Documents\nakto akto ai`

This log separates what was actually executed from what requires external credentials. It is intentionally conservative: passing unit tests do not prove that a live Supabase migration, RLS policy, provider integration, or Vercel deployment works.

---

## Deployment preparation status

Updated 2026-10-24 after the Supabase migrations were applied, the owner was provisioned, and production login was verified end to end.

| Check | Result |
| --- | --- |
| Supabase Auth health without a key | `401` |
| Supabase Auth health with the supplied publishable key | `200` |
| Supabase secret key validation | Auth admin endpoint `200`; PostgREST root `200`; the key is accepted as the `apikey` header |
| Supabase migrations | Both migrations applied in the SQL Editor (`Success. No rows returned`) |
| Supabase table access with the secret key | `profiles`, `provider_configs`, `owner_credentials`, `owner_sessions`, `login_attempts`, `user_preferences`, `conversations`, `messages` all `200` after the grant fix |
| Missing grants | New public tables were not exposed to the Data API roles; the second migration now grants `anon`, `authenticated`, and `service_role`, then revokes `owner_credentials` from `anon`/`authenticated` |
| Supabase CLI project visibility | The project `ssiekfyuqprjoaamoczx` is not visible to the logged-in CLI account; API-key access returns `403` |
| Supabase secret key in Vercel | Added to Production as a sensitive secret |
| Vercel project | `reiutarou/895-07-10-9023` created and linked |
| Vercel production variables | Public Supabase values, `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIAL_ENCRYPTION_KEY`, `OWNER_USER_ID`, and `APP_ORIGIN` set |
| Vercel deployment protection | `ssoProtection` was removed with `PATCH /v9/projects/...`; the public URL no longer asks for a Vercel login |
| Production URL | `https://895-07-10-9023.vercel.app` → `200`, aliased to the latest production deployment |
| Domain request | `895.07.10.9023.app` is not a Vercel-assigned hostname; `9023.app` is already registered and has its own DNS. `/varcel` is a path, not part of a domain |
| Local environment | `.env.local` is gitignored and contains real local values, including `OWNER_USER_ID`; one lone `CR` line break merged two variables and was normalized to `CRLF` |
| Local health with the current `.env.local` | `200`, `status: ok`, `database: ok`, `missing: []`; dev server stopped and port `5173` closed afterward |
| Owner provisioning | `npm run owner:create` created `df35e55d-8546-4bc7-badd-23279c7b8574` and wrote `OWNER_USER_ID` to `.env.local` |
| Production build with the current `.env.local` | Passed in 9.87 s; the full service-role key, owner password, and encryption key were not found in `dist` |
| Vercel function fix | Runtime failed with `ERR_MODULE_NOT_FOUND` for `shared/types`; `server/**` and `shared/**` are now uploaded with the function and local relative imports carry explicit `.js` extensions |
| Production API routing | `/api/*` only reached the catch-all function after adding an explicit `/api/:path*` rewrite; the implicit mapping returned `404` |
| BOM in Vercel variables | Values added through stdin began with `U+FEFF`, so `SUPABASE_URL` resolved to `\uFEFFhttps://...`; every runtime variable was rewritten without a BOM |
| Production health | `GET /api/health` → `200`, `status: ok`, `database: ok`, `missing: []` |
| Production login | Correct password → `200` with owner session; wrong password → `401 invalid_credentials`; missing `X-AKTO-Request` → `403`; cross-site Origin → `403` |
| Production session | `GET /api/me` with the Bearer token → `200`, `isOwner: true`; cookie restore via `/api/auth/session` → `200`; `logout-all` → `200` and sessions revoked |
| Production providers API | `GET /api/providers` → `200`, `{"providers":[]}` |
| Production login page | Password-only form renders; no email, signup, or reset control |
| Production workspace after login | Sidebar, owner identity, and the "Connect your first AI provider" empty state with a **Configure provider** button render normally; no blank screen |
| CSP font policy | `data:` fonts were blocked by `font-src 'self'`; the policy now allows `data:`, and the page loads with zero console errors |
| Production headers | CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none`, and `Cache-Control: no-store` present on both page and API responses |

Not yet verified: RLS behaviour for a non-owner Supabase token, and live provider calls. Both need a real provider API key, which is not in this workspace.

---

## Final local checks

These were run with no `.env.local` or `.env` present.

| Check | Command | Result |
| --- | --- | --- |
| Unit/UI tests | `npm test` | **84 passed**, 13 files |
| Lint | `npm run lint` | **0 errors, 0 warnings** |
| Type check | `npm run typecheck` | **Passed** |
| Production build | `npm run build` | **Passed** in 18.80 s (2,182 modules) |

### Test files

- `tests/authz.test.ts` — missing/malformed bearer tokens, invalid Supabase sessions, owner acceptance, non-owner rejection.
- `tests/crypto.test.ts` — AES-256-GCM round trips, base64/hex keys, wrong-key failure, tamper detection, fingerprints, masking.
- `tests/login-page.test.tsx` — password-only form, submit flow, show/hide control, error state.
- `tests/login-surface.test.ts` — no email/signup/reset surface on the login page.
- `tests/password.test.ts` — scrypt format, verification, salts, policy, server/script compatibility.
- `tests/provider-security.test.ts` — no ciphertext/full key in summaries, masked hints, manual-model handling.
- `tests/providers.test.ts` — catalog normalization, error/status mapping, SSE parsing, OpenAI streaming, usage extraction.
- `tests/reasoning.test.ts` — LOW/HIGH/MAX mapping and unsupported-model behavior.
- `tests/redact.test.ts` — provider key formats, labeled values, bearer headers, whitespace/NUL handling, length cap.
- `tests/script-crypto.test.ts` — script/server encryption compatibility and AAD separation.
- `tests/session.test.ts` — cookie attributes, clearing, parsing, secure detection, address hashing, JWT expiry, origin/header guards.
- `tests/title.test.ts` — title generation and fallbacks.
- `tests/url.test.ts` — provider defaults, HTTPS enforcement, private/loopback rejection, opt-ins, URL cleanup.

### Build output

Main chunks from the production build:

| Chunk | Raw | Gzip |
| --- | --- | --- |
| `index` (JS) | 363.14 kB | 105.34 kB |
| `markdown` | 337.10 kB | 102.53 kB |
| `supabase` | 223.81 kB | 58.67 kB |
| `react-vendor` | 88.16 kB | 28.53 kB |
| `ui` | 15.37 kB | 5.41 kB |
| `index` (CSS) | 65.01 kB | 16.36 kB |

Source maps are enabled by the Vite configuration.

---

## Clean smoke test

The development server was started with no environment file and bound to `127.0.0.1:5173`.

| Request | Status | Actual result |
| --- | --- | --- |
| `GET /` | `200` | Vite HTML shell with `<title>AKTO AI</title>` |
| `GET /api/health` | `200` | `configured:false`, `status:"degraded"`, `database:"not_configured"` |
| `GET /api/me` (no Bearer) | `401` | `code:"unauthorized"` |
| `POST /api/auth/login` (valid JSON, no config) | `503` | `code:"not_configured"` |
| `POST /api/auth/login` (missing `X-AKTO-Request`) | `403` | `code:"invalid_request"` |
| `POST /api/auth/login` (cross-site Origin) | `403` | `code:"invalid_origin"` |
| `GET /api/auth/session` (no cookie, no config) | `503` | `code:"not_configured"` |

The unconfigured health response was:

```json
{
  "status": "degraded",
  "configured": false,
  "database": "not_configured",
  "missing": [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "OWNER_USER_ID",
    "CREDENTIAL_ENCRYPTION_KEY"
  ],
  "service": "akto-ai",
  "version": "1.0.0"
}
```

The unconfigured login response was:

```json
{
  "error": {
    "code": "not_configured",
    "message": "This deployment is not fully configured yet.",
    "retryable": false
  }
}
```

The response had no `Set-Cookie` header. It did not contain the submitted test password, a JWT, a service-role key, or any configured value. The request body used UTF-8 without a BOM; a deliberately BOM-prefixed body was rejected as `400 invalid_json`, which is expected strict JSON behavior.

API responses also included `Cache-Control: no-store, max-age=0`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and the restrictive `Permissions-Policy` header.

After the test:

- the dev server process was stopped;
- port `5173` had no listener;
- the temporary request-body file was deleted;
- only `.env.example` remained among `.env*` files;
- no live database or provider was contacted.

---

## Authentication and security review

Reviewed against the current source, not assumed from the UI.

| Control | What was verified | Evidence |
| --- | --- | --- |
| Server-side password check | Browser sends only the password to `/api/auth/login`; scrypt verification happens in `server/auth.ts` | Code audit; `password.test.ts`, login tests |
| scrypt parameters | `N=32768`, `r=8`, `p=1`, 64-byte key, 16-byte random salt | `server/password.ts`; password tests |
| Password storage | Only `scrypt$N$r$p$salt$hash` is stored; plaintext is never persisted | Code audit; password tests |
| Session cookie | `HttpOnly`, `SameSite=Strict`, `Path=/`, 30-day max age; `Secure` on HTTPS/Vercel/production | `session.test.ts`; code audit |
| Browser token storage | Supabase client uses `persistSession:false`, `autoRefreshToken:false`; tokens are module memory only | `src/lib/supabase.ts`, `src/lib/session.ts`; grep check |
| Login throttling | 8 failed attempts per hashed address per 15 minutes in the database, 200 global failures, per-instance backstop | Code audit; address-hash test |
| Password-change throttling | 5 attempts per owner per 15 minutes | Code audit |
| CSRF/origin | Login/logout/password/logout-all require the custom header and same-origin Origin; data APIs use Bearer tokens | `session.test.ts`; live smoke `403` checks |
| Password change | Verifies current password, rejects reuse, rotates internal Supabase password, deletes all opaque sessions, clears cookie; database failure attempts to restore the previous internal password | Code audit |
| Logout | Deletes the current opaque session and clears the cookie | Code audit |
| Logout all | Requires owner Bearer token, custom header, and same-origin Origin; deletes every owner session | Code audit |
| Owner authorization | `/api/me`, providers, and chat validate the Supabase user server-side; non-owners receive `403` | `authz.test.ts`; chat owner check |
| Non-disclosing errors | Invalid passwords return one generic message; configuration errors do not include values; logs use redaction | Code audit; smoke response |
| Token exposure | Long-lived credential is an opaque HttpOnly cookie; access/refresh tokens are encrypted in `owner_sessions` and held in page memory | Code audit; documented residual XSS risk |

### Token lifecycle

- Login creates a random opaque token, stores only its SHA-256 hash in `owner_sessions`, and sets it as `akto_session`.
- Supabase access and refresh tokens are AES-256-GCM encrypted with domain-separated AAD (`akto-ai:session-token:v1`).
- The browser restores tokens from `/api/auth/session`; nothing is written to `localStorage` or `sessionStorage` by the app.
- The server refreshes a Supabase session when the stored access token is within two minutes of expiry. The client proactively refreshes about five minutes before expiry.
- Expired, revoked, undecryptable, or wrong-owner session rows are deleted and the cookie is cleared.
- Changing the password deletes every owner session. The current Supabase access JWT remains valid until its short expiry, but the refresh path and opaque sessions are gone.

### Provider management

- Provider API keys are encrypted with AES-256-GCM; only a masked hint is returned.
- Every provider read/update/delete/test/discovery query includes the owner id.
- Connection tests, model tests, catalog refreshes, and provider mutations are throttled per owner.
- OpenRouter and OpenAI use bearer authorization; Anthropic and Google use their native key headers; OpenAI-compatible endpoints use the OpenAI format with manual model IDs when discovery is unavailable.
- Error text is bounded and passed through redaction; plaintext keys are not returned or logged.
- These behaviors are covered by unit tests but were **not** exercised against a live provider because no API keys are available.

---

## Not executed — blocked by missing credentials/access

The following remain **unverified** in this workspace:

### Supabase, migrations, and RLS

- Applying `20261022000000_initial_schema.sql` or `20261023000000_password_auth.sql` to a live project.
- Confirming all eight tables have RLS enabled and that browser roles have no access to `provider_configs`, `owner_credentials`, `owner_sessions`, or `login_attempts`.
- Cross-user isolation for conversations, messages, and preferences.
- The `search_conversations` RPC, `pg_trgm` indexes, and snippet/ranking behavior.
- Profile/preferences trigger behavior on new auth users.
- Owner provisioning with real Supabase credentials.
- Live login, logout, logout-all, session refresh, throttling, and password-change behavior.

### Providers and chat

- OpenRouter, OpenAI, OpenAI-compatible, Anthropic, or Google connection tests.
- Model catalog refresh against any live provider.
- Manual-model test requests.
- Streaming chat, stop, retry, regenerate, partial-response recovery, usage metadata, title generation, and reasoning parameters against live APIs.
- Provider 401/403/429/5xx handling against real services.

### Deployment and operations

- GitHub repository creation/push.
- Vercel import, environment configuration, build, function execution, SSE duration, rewrites, headers, and CSP.
- Custom domain/TLS/HSTS behavior.
- Post-deploy health, login, provider, and chat verification.
- Live cookie flags (`Secure` in particular) over the deployed HTTPS origin.
- Encryption-key rotation against live encrypted rows.
- Multi-instance rate-limit behavior.

### Security review

- External penetration test or security audit.
- Live CSP/header verification on Vercel.
- DNS-rebinding/SSRF testing beyond the implemented hostname checks.
- Browser-extension/XSS threat modeling against a deployed origin.

---

## How to close the gaps

Follow [DEPLOYMENT.md](DEPLOYMENT.md) in order:

1. Create the Supabase project and apply both migrations in order.
2. Set `.env.local`, run `npm run owner:create`, and disable public Supabase signups.
3. Run the local browser checklist in section 3.
4. Deploy to Vercel and run the post-deploy checklist in section 6.
5. Record actual results here, including failures and request ids. Do not mark an item verified until it was performed against the real service.

Do not add `OWNER_PASSWORD` to Vercel. It is read only by the provisioning/password scripts.
