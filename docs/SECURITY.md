# Security model and runbook

AKTO AI is a single-owner workspace that stores provider credentials and private conversations. This document describes the trust boundaries, implemented controls, operator responsibilities, and known limitations.

> This is an engineering guide, not a certification. No penetration test, live RLS test, or external security review has been performed in this workspace.

---

## 1. Assets and trust boundaries

| Asset | Where it lives | Who can read it |
| --- | --- | --- |
| AKTO owner password | Never stored; verified against a scrypt hash | Nobody after provisioning |
| Scrypt verifier | `owner_credentials.password_hash` (server-only) | Service role only |
| Owner internal Supabase password | AES-256-GCM ciphertext in `owner_credentials` | Service role only |
| Opaque session token | Browser `HttpOnly` cookie | Browser transport only; not JavaScript |
| Supabase access/refresh tokens | AES-256-GCM ciphertext in `owner_sessions`; decrypted access token in browser memory | Service role; owner's browser memory |
| Provider API keys | `provider_configs.encrypted_api_key` (server-only) | Service role only |
| Encryption key | Vercel env / local `.env.local` | Deployment operators |
| Service-role key | Vercel env / local `.env.local` | Deployment operators |
| Conversations/messages | Supabase Postgres | Owner via RLS; service role |
| Provider config metadata | `provider_configs` | Service-role API only |
| Login throttling records | `login_attempts` (hashed address only) | Service role only |

Trust boundaries:

- **Browser → API:** untrusted input. Every protected provider/chat call verifies the Bearer token and owner id server-side.
- **Browser → Supabase:** untrusted but authenticated. RLS is the authority for conversation/message/preference rows.
- **API → provider:** server-side only. Decrypted keys exist briefly in function memory and are sent only to the configured provider endpoint.
- **API → Supabase service role:** bypasses RLS. Every query is explicitly scoped to `auth.user.id` (the owner) in application code.
- **Browser → Supabase Auth:** only used to apply the session minted by the AKTO server. The password verifier is never sent to Supabase Auth.

---

## 2. Authentication and authorization

### Password-only login

`POST /api/auth/login` accepts `{ "password": "..." }`.

1. Missing configuration is rejected with `503 not_configured` before touching credentials.
2. The client address is hashed with SHA-256 (`hashClientAddress`) and checked against in-memory and database throttles.
3. The scrypt verifier is loaded from `owner_credentials` for `OWNER_USER_ID`.
4. The supplied password is verified **only on the server** with `scrypt` (`N=32768, r=8, p=1`, 64-byte derived key, 16-byte random salt). The stored format is `scrypt$N$r$p$<salt>$<hash>`, base64url encoded.
5. Wrong passwords return the same generic `401 invalid_credentials` message after a deliberate delay.
6. On success the server decrypts the owner's random internal Supabase password, calls Supabase Auth `signInWithPassword` server-side, and receives a Supabase session.
7. The Supabase access and refresh tokens are encrypted with AES-256-GCM and stored in `owner_sessions`. The browser receives only an opaque random token in an `HttpOnly` cookie.

No password hash, password, internal Supabase password, or service-role key is ever returned by the login endpoint.

### Session cookie

`server/auth.ts` issues `__Host-akto_session` in secure deployments and the legacy `akto_session` only for plain-HTTP local development. The production cookie has:

- `HttpOnly` — unreadable from JavaScript
- `SameSite=Strict` — not sent on cross-site requests
- `Path=/` and **no `Domain` attribute** — required by the `__Host-` prefix
- `Max-Age=2592000` — 30 days
- `Secure` when the request is HTTPS, when `VERCEL=1`, when `NODE_ENV=production`, or when `APP_ORIGIN` is HTTPS
- `Cache-Control: no-store` on auth responses

On HTTPS, `readSessionToken` ignores the old non-`__Host-` cookie entirely, so a stale `akto_session` cannot resurrect a logged-out session. The first deploy that adds the prefix requires one fresh login.

Only `SHA-256(opaque token)` is stored as `owner_sessions.id`. A database reader cannot replay the cookie value.

### Token lifecycle in the browser

The app deliberately disables Supabase persistence:

```ts
createClient(url, anonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});
```

`src/lib/session.ts` holds the Supabase access/refresh tokens in module memory only and calls `supabase.auth.setSession()` for RLS queries. It never writes to `localStorage` or `sessionStorage`.

- On page load, `/api/auth/session` reads the `HttpOnly` cookie, validates the server-side session row, and returns fresh tokens.
- The client refreshes about five minutes before the access token expires by calling the same endpoint. The server refreshes the Supabase session when the stored access token is within two minutes of expiry, updates the encrypted tokens, and handles concurrent refresh races by re-reading the row.
- If the refresh token is invalid or the session row is missing/expired, the cookie is cleared and the app returns to `/login`.
- Access tokens are short-lived Supabase JWTs. The refresh token remains server-side except for the in-memory copy needed by `supabase-js`.

**Residual risk:** any JavaScript running in the page (XSS, malicious browser extension, compromised dependency) can read the access and refresh tokens while the tab is open. The `HttpOnly` cookie protects the long-lived credential at rest and from script access, but it does not make a live tab immune to script execution. Mitigations are a strict CSP, no raw HTML rendering, no third-party scripts, short token lifetimes, server-side refresh rotation, and immediate revocation on password change. See [Known gaps](#11-known-gaps).

### CSRF posture

Data-mutating app APIs (`/api/providers/*`, `/api/chat`) authenticate with `Authorization: Bearer`, not cookies, so classic ambient-credential CSRF does not apply.

Cookie-sensitive endpoints add explicit protections:

- `POST /api/auth/login` requires `X-AKTO-Request: 1` and a same-origin `Origin` (when an Origin is present).
- `POST /api/auth/logout` requires `X-AKTO-Request: 1` and a same-origin `Origin`.
- `POST /api/auth/password`, `POST /api/auth/verification`, and `POST /api/auth/logout-all` require a Bearer token, an owner check, `X-AKTO-Request: 1`, and a same-origin `Origin`.
- `GET /api/auth/session` is read-only and returns a `no-store` JSON body; cross-origin reads are blocked by the same-origin policy/CORS.
- `POST /api/chat`, `/api/providers/*`, and background mutations also require Bearer authentication and now run the same-origin check as defence in depth. A Bearer token cannot be attached cross-origin without a CORS preflight, but the extra check catches misconfigured clients.
- `SameSite=Strict` provides defense in depth for the cookie itself.

`assertSameOrigin` compares the `Origin` header against `APP_ORIGIN` and the request host. Requests without an `Origin` (CLI clients) are allowed, but they still need the custom header or Bearer token.

### Brute-force protection

Login is throttled by `server/auth.ts` using both:

- an in-memory limiter: 8 attempts per hashed address per 15 minutes
- a database-backed failure count in `login_attempts`: 8 failures per hashed address per 15 minutes, plus a 200-failure global window

The raw IP address is never stored or logged. Failed attempts get a uniform response and a delay. Rate-limited responses include `Retry-After`. Password changes are limited to 5 attempts per owner per 15 minutes.

The database check is shared across serverless instances. The in-memory check is an additional per-instance backstop. Neither protects against a compromised owner session or a distributed attack that stays under the global threshold.

### Session revocation

- `POST /api/auth/logout` deletes the current `owner_sessions` row and clears the cookie.
- `POST /api/auth/logout-all` deletes every session for the owner and calls Supabase `signOut(..., "global")` best-effort.
- Changing the password verifies the current password, replaces the scrypt hash, rotates the internal Supabase password, deletes every owner session, clears the cookie, and calls global sign-out.
- Operator resets through `npm run password:set` rotate the internal Supabase password and delete every opaque session. They do not mint a user access token for Supabase's global sign-out call, so any already-issued access JWT remains valid until its short expiry; the refresh path and AKTO sessions are revoked.

### Owner verification

`server/supabase.ts`:

1. Extracts the `Authorization: Bearer` token.
2. Calls `admin.auth.getUser(token)` to validate it with Supabase.
3. Compares `user.id` with `OWNER_USER_ID`.
4. `requireOwner` rejects non-owners with `403 forbidden`.

`/api/me` returns only `authenticated`, `isOwner`, and `userId`. It does not return the internal email. The app shell renders only when `isOwner` is true. Hiding UI is not the access control; `requireOwner` is.

### Password-change verification

`owner_credentials.verification_hash` stores a scrypt verifier for the owner's birth date. It can be activated or rotated in **Settings → Account → Birth-date verification**, or by the operator with `npm run verification:set`. The plaintext is never returned by the API.

- First activation requires the current password. Rotating an existing verifier requires the current password **and** the previous answer.
- `/api/auth/password` requires the current password **and** the answer. If no verifier exists, the password change is rejected with `verification_not_configured` instead of silently skipping the second gate.
- The answer is normalized (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`), hashed, and compared server-side.
- A wrong answer gets the same deliberate delay as a wrong password and counts toward the existing password-change limiter (5 attempts / 15 minutes).
- This is a second gate, not a recovery mechanism: it does not weaken the password requirement, and losing the answer does not grant a bypass.
- `/api/auth/verification` is same-origin, requires `X-AKTO-Request: 1`, an owner session, and the current password (plus the old answer when rotating).

### No public registration or email reset

- The app has `/login`, `/`, and `/settings`; there is no signup form or reset-password route.
- There is no bootstrap/admin API endpoint.
- Owner creation/provisioning runs locally with the service-role key.
- Email-based Supabase password reset is intentionally not used: it would update the Supabase password without updating the AKTO scrypt verifier and would create an alternate path around the password gate.
- **Operator action required:** disable “Allow new users to sign up” in Supabase Auth.

---

## 3. Database and RLS

The migrations create eight tables and enable RLS on all of them.

### Browser-accessible tables

`conversations`, `messages`, `profiles`, `user_preferences` grant only the operations the app needs to `authenticated` and revoke `anon`. Policies require:

- `auth.uid() = user_id` for the row's owner column
- for messages, the parent conversation must also belong to `auth.uid()`

Search uses `search_conversations`, a `security invoker` SQL function, so RLS still applies. It caps results at 50 and escapes `%`, `_`, and `\` in the query.

### Server-only tables

`provider_configs`, `owner_credentials`, `owner_sessions`, `login_attempts`:

- RLS enabled
- `anon` and `authenticated` privileges revoked
- no browser-facing policies
- accessed only with the service-role key

Never add a select policy or grant to these tables. The browser must receive only `ProviderSummary` objects, which contain a masked `apiKeyHint`, never the ciphertext or plaintext.

### Service-role discipline

Every service-role query that touches owner data must include `.eq("user_id", ownerId)` or an equivalent ownership check. Provider lookups use `getProviderRecord(ownerId, providerId)`. Chat verifies conversation ownership before inserting messages. When adding features, preserve this rule and add a test.

---

## 4. Credential encryption

`server/crypto.ts`:

- Algorithm: AES-256-GCM
- Key: exactly 32 bytes, base64 or 64-character hex
- IV: 12 random bytes per encryption
- Tag: 16 bytes
- Storage format: `akto:v1:<base64(iv || tag || ciphertext)>`
- Key fingerprint: first 12 hex characters of `SHA-256(key)`, stored per provider
- Domain-separated AAD:
  - `akto-ai:provider-credential:v1` for provider keys
  - `akto-ai:owner-internal-password:v1` for the internal Supabase password
  - `akto-ai:session-token:v1` for Supabase access/refresh tokens

Properties and limits:

- GCM detects ciphertext tampering, wrong keys, and cross-purpose reuse.
- A fresh IV is generated for every save; never reuse an IV with the same key.
- AAD separation prevents a session ciphertext from being decrypted as a provider credential.
- An attacker with database write access could still swap encrypted blobs between rows of the same purpose; RLS and service-role discipline are the control for database integrity.
- Key fingerprints are not secret and are used to detect mismatched keys during rotation.
- Plaintext keys and passwords are never logged, returned in API responses, or written to the database.
- The masked hint (`••••••••••abcd`) is intentionally low entropy and safe to display.

### Key generation

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Store the key in a password manager and in Vercel as a sensitive variable. Losing it makes stored provider credentials and the owner's internal Supabase password unrecoverable. There is no key escrow.

### Rotation

Use `scripts/rotate-credentials.mjs`:

```powershell
$env:OLD_CREDENTIAL_ENCRYPTION_KEY = "<old>"
$env:NEW_CREDENTIAL_ENCRYPTION_KEY = "<new>"
npm run keys:rotate             # dry run, no writes
npm run keys:rotate -- --apply
```

The script:

- validates both keys and refuses identical keys
- checks each row's stored fingerprint against the old key
- decrypts with the old key before writing anything for that row
- re-encrypts provider credentials and `owner_credentials.internal_password_encrypted` with fresh IVs and the new key
- updates conditionally on the old ciphertext to avoid clobbering concurrent changes
- deletes all `owner_sessions` after applying, because their ciphertext used the old key
- prints statuses, never plaintext

After applying, update `CREDENTIAL_ENCRYPTION_KEY` in Vercel and redeploy immediately. Sign in again and test every provider. If rotation fails partway through, some rows use the old key and some use the new key. Recover by restoring the old deployment key, fixing the failed rows, and completing the rotation; do not mix keys in one deployment. There is currently no dual-key read path.

---

## 5. Provider requests and SSRF

Provider endpoints are user-supplied base URLs. `server/providers/url.ts` enforces:

- absolute URL parsing
- no embedded username/password
- HTTPS required for remote endpoints
- HTTP allowed only for `localhost`/`127.0.0.1` and only with `ALLOW_INSECURE_PROVIDER_URLS=true`
- loopback, RFC1918, link-local, IPv6 ULA/link-local, `.local`, and `metadata.*` hostnames blocked
- `ALLOW_PRIVATE_PROVIDER_HOSTS=true` as an explicit, non-default bypass
- query strings and fragments stripped

Provider-specific behavior:

- OpenRouter and OpenAI use `Authorization: Bearer`.
- Anthropic uses `x-api-key`.
- Google Gemini uses `x-goog-api-key`.
- OpenAI-compatible endpoints are treated as OpenAI-format but are not assumed to support every OpenAI feature; model discovery and reasoning are capability-gated.

Known limitations:

- The hostname pre-check plus the connect-time `undici` lookup guard block DNS rebinding for direct provider requests; redirects are rejected so the guard cannot be bypassed by a 30x response. A malicious resolver that changes answers _after_ the socket is opened is outside this control.
- Provider responses are untrusted and size-limited, but a malicious gateway could still return adversarial content. It is rendered as Markdown with raw HTML disabled.
- The server sends credentials to whatever endpoint the owner configures. Only add gateways you trust.
- For stronger isolation, deploy behind an egress proxy/firewall that denies private ranges and metadata endpoints, and keep the private-host opt-ins unset in production.

---

## 6. Input handling and output rendering

- Request bodies use Zod schemas with length caps (`content` 24k characters, message rows 500k, provider fields bounded, login/password bodies capped at 1,024 characters).
- Chat attachments are capped at four per message. Images must match a `data:image/(jpeg|png|webp);base64` shape and total about 1.5 MB; the server checks the MIME type and byte size before storing. Text attachments are plain strings capped at 20k characters.
- Older images and file bodies are not re-sent on every turn; they are replaced with a short placeholder, which is both a cost and a data-minimisation measure.
- JSON bodies are read with byte limits; oversized bodies return `413`.
- Chat verifies provider and conversation ownership before streaming.
- Client request ids make chat writes idempotent per conversation/role.
- Markdown is rendered with `react-markdown` + `remark-gfm` + `rehype-highlight`, with `skipHtml` and no `rehype-raw`. Raw HTML in model output is not executed.
- Links open with `rel="noopener noreferrer nofollow"`.
- Code copy uses the clipboard API and does not evaluate content.
- API responses use `Cache-Control: no-store`, `X-Robots-Tag: noindex`, a restrictive `default-src 'none'` CSP, and the same hardening headers as the app.
- Production static responses use a CSP (`vercel.json`) allowing only same-origin scripts/styles/fonts, Supabase connections, and no framing. `script-src-attr 'none'`, `frame-src 'none'`, `child-src 'none'`, `worker-src 'self'`, and `manifest-src 'self'` are explicit. `style-src` includes `'unsafe-inline'` because React sets inline style attributes. Adjust `connect-src` if you use a custom Supabase domain.

No DOMPurify pass is applied because raw HTML is skipped rather than sanitized. Keep it that way; do not enable `rehype-raw` without a sanitizer.

### Token budget and spend caps

Cost control is treated as a security boundary, not just a UI preference:

- Every assistant row stores provider-reported `usage` (`promptTokens`, `completionTokens`, `totalTokens`). If a gateway omits usage, the server stores a local estimate and marks the message metadata `usageEstimated: true`, so spend cannot silently escape accounting.
- The server aggregates the current UTC month and day before a request. It rejects with `429 token_budget_exceeded` when the remaining daily/monthly budget cannot cover a conservative estimate of the request (category history cap + output cap). The check runs **before** message rows are written.
- Defaults are 30,000 tokens/day and 400,000 tokens/month. They are enforced even when the budget migration is missing. The owner can change them only through `user_preferences` after applying `20261027000000_token_budgets.sql`.
- Categories (`chat`, `code`, `analysis`, `document`, `image`) cap total input (including the newest message and file text) and output. `auto` classification is local string/attachment inspection and makes no provider call.
- `GET /api/usage` is owner-only and aggregates via `token_usage_summary`, a `SECURITY INVOKER` SQL function with an explicit `auth.uid()` filter. If the RPC is unavailable, the server falls back to paged reads of the owner's `messages` rows.
- Logout and budget checks do not depend on client-provided totals. A modified browser can only ask for a request; the server still applies the same cap.

Residual risk: concurrent requests can race between the aggregation and the write, and provider-side hidden reasoning tokens may differ from local estimates. The cap is a strong spend guard, not a byte-exact billing system.

---

## 7. Logging and error handling

`server/redact.ts`:

- masks common key formats (`sk-`, `sk-ant-`, `AIza`, bearer tokens, `api_key=`, `token:`, `secret=`)
- collapses whitespace and caps log strings
- `safeLog` replaces values whose field name looks sensitive
- API errors return a generic message plus a request id; provider error details are normalized and bounded

Auth-specific behavior:

- The login endpoint never logs the request body, password, password hash, or internal Supabase password.
- Internal Supabase failures log only an error code/name.
- Invalid credentials return a generic `Incorrect password.`; configuration problems return a generic `not_configured`/`auth_not_configured` message.
- Session tokens are not included in error messages.

Do not add logging of request headers, raw provider responses, decrypted keys, passwords, or full chat bodies. If debugging requires a body, log a length or hash, not content.

Vercel/Supabase platform logs are outside the app's control. Avoid pasting them into public issues; they can contain emails, URLs, or request ids.

---

## 8. Rate limiting and abuse

- **Login:** DB-backed per hashed address plus global failure window; in-memory backstop. See above.
- **Password change:** 5 attempts per owner per 15 minutes (in-memory).
- **Provider creation/mutation:** 20 requests/minute per owner (in-memory).
- **Connection tests/model discovery:** 20 requests/minute per owner (in-memory).
- **Chat:** 30 requests/minute per owner (in-memory), plus the server-enforced daily/monthly token budget.

Limitations:

- Non-login limits are per function instance; Vercel may run multiple instances and recycle them.
- They do not protect against a compromised owner token or runaway provider spend.
- They are not a substitute for provider-side budgets and alerts.

For stricter global limits, add a shared store (for example Upstash Redis) and keep the same keys. Do not key limits on unauthenticated input.

---

## 9. Secrets checklist

Before every production deploy:

- [ ] `.env.local` is untracked (`git check-ignore -v .env.local`)
- [ ] No secret is prefixed with `VITE_`
- [ ] `SUPABASE_SERVICE_ROLE_KEY`, `OWNER_USER_ID`, and `CREDENTIAL_ENCRYPTION_KEY` are marked sensitive in Vercel
- [ ] `OWNER_PASSWORD` is **not** present in Vercel runtime settings
- [ ] Supabase signups are disabled
- [ ] Both migrations have been applied in order
- [ ] `owner_credentials` has exactly one row for `OWNER_USER_ID`
- [ ] The internal Supabase password was rotated by the provisioning script
- [ ] Site URL uses the final HTTPS origin
- [ ] `ALLOW_PRIVATE_PROVIDER_HOSTS` / `ALLOW_INSECURE_PROVIDER_URLS` are unset unless required
- [ ] Supabase backups are enabled
- [ ] The encryption key is backed up separately from the database
- [ ] Provider keys are scoped to the minimum permissions/budget available
- [ ] No password reset email/redirect path exists in Supabase URL settings

---

## 10. Incident response

### Suspected password exposure

1. Immediately run `npm run password:set` with a new password, or change it in **Settings → Account** if still signed in.
2. This revokes AKTO sessions and rotates the internal Supabase password.
3. Review Supabase Auth/Postgres logs and Vercel logs for the exposure window.
4. Rotate provider keys if unauthorized provider usage is possible.

### Suspected session-cookie theft

1. Change the owner password (revokes all opaque sessions).
2. Use **Sign out everywhere** if still signed in.
3. Review provider usage and conversations for unexpected activity.
4. Because access JWTs are short-lived, wait for expiry or change the password and global sign-out to revoke refresh paths.

### Suspected provider key exposure

1. Revoke/rotate the key at the provider immediately.
2. Update the provider in **Settings → AI Providers** (or delete and recreate it).
3. Review provider usage/billing for unexpected requests.
4. Check Vercel and Supabase logs for the exposure window.
5. If the database may be compromised, rotate `CREDENTIAL_ENCRYPTION_KEY` as well.

### Suspected service-role or encryption key exposure

1. Rotate the Supabase service-role key in Supabase, update Vercel, and redeploy.
2. Rotate the encryption key with `npm run keys:rotate` and update Vercel.
3. Review Supabase Auth/Postgres logs and Vercel function logs.
4. Invalidate sessions (password change / sign out all devices).
5. Treat all stored provider credentials as compromised and rotate them at each provider.

### Suspected owner account compromise

1. Reset the password with `npm run password:set` (not email reset).
2. Sign out all sessions.
3. Review conversations for unexpected activity and provider usage for unexpected spend.
4. Rotate provider keys.
5. Confirm `OWNER_USER_ID` still points to the intended account, `owner_credentials` has one row, and no extra auth users were created.

### Malicious/compromised provider endpoint

1. Disable or delete the provider in Settings.
2. Rotate its API key.
3. Review recent conversations for prompt-injection or data-exfiltration content.
4. If a private endpoint was configured, remove the private-host env opt-in.

---

## 11. Known gaps

These are deliberate scope limits or items requiring live verification:

- No external security audit or penetration test.
- No live RLS, migration, login, provider, or deployment test in this workspace.
- Access and refresh tokens are exposed to JavaScript memory while the tab is open; the `HttpOnly` cookie protects the long-lived credential, not a compromised page.
- No MFA/WebAuthn UI. Adding it would require an AAL-aware flow and is intentionally out of scope.
- No CSRF token is needed for Bearer-authenticated APIs; cookie-sensitive endpoints rely on `SameSite=Strict`, same-origin checks, and `X-AKTO-Request`. If cookie authentication is ever added to data APIs, add a full CSRF token scheme.
- DNS rebinding/private-IP resolution is not blocked after hostname validation.
- Non-login rate limits are per-instance, not global.
- No per-provider spend caps or token budgets.
- No audit-log table for owner actions.
- Provider keys are visible to the application server in plaintext during a request; a server compromise exposes them.
- Supabase Auth still requires an internal email for the owner; it is hidden from the AKTO UI but visible to Supabase administrators.
- The CSP is set at the Vercel layer only; other hosting targets must reproduce it.
- `login_attempts` rows are pruned opportunistically after 24 hours; long-idle deployments may retain older rows until the next login.
