<!-- ENRICHED-HEADER-START -->
<div align="center">

**English** | [Bahasa Indonesia](README.id.md)

![AKTO AI banner](assets/banner.svg)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white) ![React](https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white) ![Node.js](https://img.shields.io/badge/Nodejs-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white) ![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white) ![SQL](https://img.shields.io/badge/SQL-4479A1?style=for-the-badge&logo=postgresql&logoColor=white) ![CSS](https://img.shields.io/badge/CSS-1572B6?style=for-the-badge&logo=css3&logoColor=white)

</div>

## Overview

AKTO AI is a private single-owner AI workspace built with React + TypeScript + Vite, Vercel API functions, and Supabase. It supports many providers (OpenRouter, OpenAI, OpenAI-compatible, Anthropic, Google Gemini) with encrypted keys, streaming chat, reasoning presets, persistent conversation history, token budgets, and strict owner-only access.

| Detail | Information |
|---|---|
| Created | 22 October 2026 (estimated from file metadata) |
| Backup snapshot | 26 December 2026 |
| Author | Muhammad Reinaldi ([@enphiliaa223-hub](https://github.com/enphiliaa223-hub)) |
| Languages & tech | TypeScript, React, Vite, Node.js, Supabase, SQL, CSS |
| Status | Active — source builds and tests pass; live deployment unverified |
| License | Not specified — contact the author before use |

**Download:** source code is available in the [Releases](../../releases) tab (zip/tar.gz) or clone `https://github.com/enphiliaa223-hub/nakto-akto-ai.git`. A visual preview lives at `assets/preview.svg`; the Indonesian version is in [README.id.md](README.id.md).

---

<!-- ENRICHED-HEADER-END -->

# AKTO AI

A private, single-owner AI workspace for talking to many model providers from one polished interface. It ships as a React application with Vercel API functions and Supabase for authentication, persistence, and row-level security. Provider API keys are encrypted with AES-256-GCM and never leave the server after they are saved.

> **Verification status:** the source builds, the automated unit/UI tests pass, and the unconfigured API smoke test passes. Live Supabase migrations, real provider calls, and a Vercel deployment have **not** been executed because this workspace has no project credentials. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for exactly what was and was not tested.

---

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Provider setup](#provider-setup)
- [Reasoning presets](#reasoning-presets)
- [Owner-only access](#owner-only-access)
- [Available scripts](#available-scripts)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)
- [Guest links (planned)](docs/GUEST-LINKS.md)
- [Troubleshooting](#troubleshooting)

---

## Features

- **Private by design.** No public registration. Every protected API request re-checks the authenticated user against a stable `OWNER_USER_ID`, and the browser only reaches the app after `/api/me` confirms owner access.
- **Dynamic providers.** Add OpenRouter, OpenAI, OpenAI-compatible, Anthropic, and Google Gemini providers from Settings. Keys are encrypted before storage.
- **Model discovery.** Refresh remote catalogs, search models, test a model with a tiny request, or add model IDs manually for endpoints without a `/models` route.
- **Streaming chat.** Server-sent events with live markdown, syntax highlighting, code copy, stop, retry, regenerate, and partial-response recovery.
- **Token-efficient by default.** History is trimmed to a per-preset token budget, output length is capped per preset, and photos are only re-sent with the newest turn instead of on every message.
- **Photos and files.** Attach up to four images or text-based files per message. Images are downscaled in the browser and text files are capped, so a large upload cannot silently burn tokens.
- **Reasoning presets.** `LOW`, `HIGH`, and `MAX` map only to documented provider parameters. Unsupported models get no parameter and a visible explanation.
- **Persistent history.** Conversations and messages live in Supabase, scoped by RLS, available across devices, with title/message search through a SQL RPC.
- **Required settings tabs.** General, AI Providers, Models, Account, and Application, including health diagnostics that expose variable names but never values.
- **Two themes.** Dark and true-black OLED, plus responsive desktop/mobile layouts.
- **Appearance.** Graphite, OLED, animated Aurora, animated Nebula (canvas star field), or a private uploaded photo. The choice is stored server-side and follows the owner across devices.
- **Safe rendering.** Markdown is rendered without raw HTML, with GFM tables/task lists and highlighted code blocks.

---

## Architecture

```text
Browser (React + Vite)
├── /login  → password only (no email field)
├── /api/auth/* (password gate, HttpOnly cookie, server-minted session)
├── Supabase Postgres via RLS (memory-only Supabase access token)
│   ├── profiles
│   ├── conversations
│   ├── messages
│   └── user_preferences
└── /api/* (Vercel function, owner-checked)
    ├── server-side Supabase service client
    │   ├── provider_configs (encrypted keys, no browser grants)
    │   ├── owner_credentials (scrypt verifier + encrypted internal password)
    │   ├── owner_sessions (opaque sessions, encrypted Supabase tokens)
    │   └── login_attempts (hashed-IP throttling)
    ├── provider adapters (OpenRouter, OpenAI-compatible, Anthropic, Google)
    └── SSE chat stream
```

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, Lucide, React Markdown.
- **Backend:** one catch-all function at `api/[...route].ts` plus shared modules in `server/`. The same handler runs in Vite during local development through `server/vite-api-plugin.ts`.
- **Database:** `supabase/migrations/20261022000000_initial_schema.sql`, `20261023000000_password_auth.sql`, `20261024000000_appearance_and_verification.sql`, and `20261025000000_chat_attachments.sql`.
- **No always-on server:** the only backend is the Vercel function and Supabase.

### Repository layout

```text
api/[...route].ts                  Vercel catch-all API
server/
  auth.ts                          password login, sessions, cookies, throttling
  password.ts                      scrypt hashing and verification
  chat.ts                          streaming chat pipeline and persistence
  crypto.ts                        AES-256-GCM credentials and session tokens
  providers/                       adapters, model catalog, reasoning, CRUD
  supabase.ts                      auth verification + admin/user/anon clients
  env.ts, http.ts, redact.ts       config, HTTP helpers, log redaction
src/
  components/auth|chat|layout|settings|ui
  context/                         auth and toast providers
  hooks/                           queries and chat session state
  lib/                             session manager, Supabase client, config
supabase/migrations/               schema, password auth, RLS, search RPC
scripts/                           owner/password provisioning and key rotation
tests/                             Vitest unit/UI tests
```

### API surface

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Config/database health, missing variable names, version |
| `POST` | `/api/auth/login` | Verify the owner password; set the HttpOnly session cookie |
| `GET` | `/api/auth/session` | Restore/refresh the in-memory session from the cookie |
| `POST` | `/api/auth/logout` | Revoke the current opaque session |
| `POST` | `/api/auth/logout-all` | Revoke every owner session (Bearer + owner check) |
| `POST` | `/api/auth/password` | Change the password (Bearer + current password) |
| `GET` | `/api/me` | Owner status (no email address) |
| `GET` / `POST` | `/api/providers` | List / create encrypted providers |
| `GET` / `PATCH` / `DELETE` | `/api/providers/:id` | Read summary / update / delete |
| `POST` | `/api/providers/test-draft` | Test credentials before saving |
| `POST` | `/api/providers/:id/test` | Test a saved connection |
| `POST` | `/api/providers/:id/test-model` | Tiny completion against one model |
| `GET` | `/api/providers/:id/models?refresh=1` | Cached or refreshed model catalog |
| `POST` | `/api/chat` | Owner-checked SSE chat stream |

Conversation and message CRUD/search use the Supabase browser client under RLS; provider credentials and chat never touch the browser directly. The Supabase access token is held in memory only. The long-lived credential is an opaque `HttpOnly` cookie.

---

## Quick start

### Prerequisites

- Node.js **20.19+** and npm
- A Supabase project (free tier is enough)
- At least one provider API key for live chat

### 1. Install

```powershell
npm install
```

### 2. Create the database objects

Open the Supabase SQL editor and run both migrations **in order**:

```text
supabase/migrations/20261022000000_initial_schema.sql
supabase/migrations/20261023000000_password_auth.sql
```

Or, with the Supabase CLI linked to your project:

```powershell
supabase db push
```

The first migration is additive and enables `pgcrypto`, `pg_trgm`, RLS policies, the owner profile/preferences trigger, and the `search_conversations` RPC. The second adds the server-only password verifier, opaque session table, and login throttling. It depends on `public.set_updated_at()` from the first migration.

### 3. Configure environment variables

```powershell
Copy-Item .env.example .env.local
```

Fill in the Supabase URL, anon key, and service-role key. Generate an encryption key:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Put the result in `CREDENTIAL_ENCRYPTION_KEY`. Keep `.env.local` out of git; it is already ignored.

### 4. Create the owner account and password

Set the initial password in the shell as a secret, then run the provisioning script:

```powershell
$env:OWNER_PASSWORD = "<a long unique password>"
npm run owner:create -- --email internal@your-domain.example --write-env
Remove-Item Env:OWNER_PASSWORD
```

Or pipe it from a secret manager instead of putting it in shell history:

```powershell
get-secret akto-owner | npm run owner:create -- --email internal@your-domain.example --write-env --password-stdin
```

The script creates a confirmed internal Supabase user, provisions profile/preferences, stores a scrypt hash in `owner_credentials`, rotates the internal Supabase password to a random value that is never printed, and writes `OWNER_USER_ID` to `.env.local`. The internal email is never shown on the login page.

No bootstrap API exists: an owner cannot be created or registered from the deployed site. To change the password later, use **Settings → Account** or `npm run password:set`.

### 5. Run locally

```powershell
npm run dev
```

Open `http://localhost:5173`, sign in with the owner password, then add a provider under **Settings → AI Providers**.

If Supabase variables are missing, the app shows a setup screen instead of a broken login. `/api/health` reports configuration state without revealing values.

---

## Environment variables

| Variable | Exposure | Required | Notes |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser | Yes | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Browser | Yes | Public anon key, protected by RLS |
| `VITE_APP_VERSION` | Browser | No | Version label in diagnostics |
| `SUPABASE_URL` | Server | Yes* | Falls back to `VITE_SUPABASE_URL` |
| `SUPABASE_ANON_KEY` | Server | Yes* | Falls back to `VITE_SUPABASE_ANON_KEY` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Yes | Bypasses RLS; never expose or prefix with `VITE_` |
| `OWNER_USER_ID` | Server only | Yes | Stable `auth.users.id` of the owner |
| `CREDENTIAL_ENCRYPTION_KEY` | Server only | Yes | 32-byte base64 or 64-char hex |
| `APP_ORIGIN` | Server | No | Origin used for same-origin auth checks and provider attribution headers |
| `ALLOW_INSECURE_PROVIDER_URLS` | Server | No | `true` permits HTTP only for `localhost`/`127.0.0.1` |
| `ALLOW_PRIVATE_PROVIDER_HOSTS` | Server | No | `true` permits private/loopback provider hostnames |
| `OWNER_PASSWORD` | Provisioning only | No | Read by the operator scripts to write the scrypt verifier. **Not a runtime variable; do not add it to Vercel.** |

\* Required unless the corresponding `VITE_` variable is set.

Anything prefixed with `VITE_` is embedded in the browser bundle. Never put the service-role key, encryption key, owner id, or provider keys in a `VITE_` variable.

---

## Provider setup

Open **Settings → AI Providers → Add provider**.

| Type | Default endpoint | Discovery | Credential header |
| --- | --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | `/models` | `Authorization: Bearer` |
| OpenAI | `https://api.openai.com/v1` | `/models` | `Authorization: Bearer` |
| OpenAI-compatible | required | `/models` (manual IDs if absent) | `Authorization: Bearer` |
| Anthropic | `https://api.anthropic.com` | `/v1/models` | `x-api-key` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `/models` | `x-goog-api-key` |

Base URL rules:

- HTTPS is required for remote endpoints.
- Embedded credentials, query strings, and fragments are rejected.
- Loopback and private hostnames are blocked unless the explicit environment opt-ins above are set.
- These checks reduce accidental SSRF exposure; they do not replace network-level egress controls. See [docs/SECURITY.md](docs/SECURITY.md).

After saving, use **Test connection**, **Refresh models**, and **Test model** in Settings. Manual model IDs are supported for gateways whose `/models` endpoint is missing or incomplete.

---

## Reasoning presets

`LOW`, `HIGH`, and `MAX` are UI labels, not provider parameters. The server maps them to the documented control for the selected model:

| Preset | OpenRouter | OpenAI / compatible | Anthropic thinking budget | Google thinking budget |
| --- | --- | --- | --- | --- |
| `LOW` | `effort: "low"` | `reasoning_effort: "low"` | 1,024 tokens | 1,024 tokens |
| `HIGH` | `effort: "high"` | `reasoning_effort: "medium"` | 4,096 tokens | 8,192 tokens |
| `MAX` | `effort: "max"` | `reasoning_effort: "high"` | 12,000 tokens | 24,576 tokens |

Important behavior:

- OpenRouter sends `reasoning: { effort, exclude: true }`. If the model catalog lists supported efforts and the chosen preset is absent, **no reasoning parameter is sent** and the UI explains why.
- Native OpenAI has no `max` effort; `MAX` maps to its highest documented value, `high`, and the response notes the mapping.
- OpenAI-compatible endpoints receive `reasoning_effort` only when the provider-level capability override is enabled.
- Anthropic and Google use token budgets; output `max_tokens` is raised to leave room beyond the thinking budget.
- Unsupported models receive no reasoning parameter and a visible note.

---

## Owner-only access

AKTO has one owner account and no public registration.

1. **Login is password-only.** `/login` asks for one password. There is no email field, no signup form, and no email reset flow.
2. **The server verifies the password.** `/api/auth/login` compares it with a scrypt verifier (`N=32768, r=8, p=1`, 64-byte key) stored in the server-only `owner_credentials` table. The browser never sees the hash.
3. **The server mints the Supabase session.** After a successful password check it decrypts a random internal Supabase password, signs in with it server-side, and stores the Supabase tokens encrypted in `owner_sessions`.
4. **The browser holds only an opaque cookie.** `akto_session` is `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` on HTTPS, and expires after 30 days. Only its SHA-256 hash is stored. The Supabase access token lives in memory; nothing is written to `localStorage` or `sessionStorage`.
5. **Every protected API re-checks the owner.** `requireOwner` validates the Bearer token with Supabase and compares `user.id` to `OWNER_USER_ID`.
6. **Changing the password revokes sessions.** Use **Settings → Account** or `npm run password:set`; all opaque sessions are deleted and the internal Supabase password is rotated. If `npm run verification:set` has configured a second answer, **Settings → Account** also requires it before the change is accepted.

RLS still protects the direct browser tables. `provider_configs`, `owner_credentials`, `owner_sessions`, and `login_attempts` have RLS enabled with all browser privileges revoked; only the service-role API can read them. The service-role key never reaches the client.

To change owners, create a new internal auth user, provision credentials for it, update `OWNER_USER_ID`, and redeploy. Previously stored provider credentials belong to the old owner and should be deleted or re-created intentionally.

---

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Vite dev server with the API middleware |
| `npm run build` | Type-check and build production assets to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | TypeScript project build check |
| `npm run lint` | ESLint with zero-warning policy |
| `npm test` | Vitest run |
| `npm run test:watch` | Vitest watch mode |
| `npm run owner:create -- --email <email>` | Create/locate the owner and provision the password verifier |
| `npm run password:set` | Rotate the owner password and revoke all sessions |
| `npm run verification:set` | Set or clear the extra answer required before password changes |
| `npm run keys:rotate -- --apply` | Re-encrypt provider keys and owner credentials for a new encryption key |

### Rotating credentials

```powershell
$env:OLD_CREDENTIAL_ENCRYPTION_KEY = "<current key>"
$env:NEW_CREDENTIAL_ENCRYPTION_KEY = "<new key>"
npm run keys:rotate            # dry run
npm run keys:rotate -- --apply
```

The script decrypts each provider credential and the owner's encrypted internal Supabase password with the old key, verifies the stored key fingerprint, and re-encrypts with the new key. It never prints plaintext. After `--apply`, it revokes all AKTO sessions; immediately update `CREDENTIAL_ENCRYPTION_KEY` in Vercel, redeploy, and sign in again. See [docs/SECURITY.md](docs/SECURITY.md) for the full runbook.

---

## Testing

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

The suite covers AES-GCM round trips and tamper detection, key parsing/fingerprints, log redaction, provider URL rules, reasoning mapping, title generation, catalog normalization, provider error/test-status mapping, usage/SSE parsing, OpenAI streaming, server-side owner authorization, scrypt hashing, password-only login UI, cookie flags, throttling inputs, origin/header guards, and provider response safety.

Live tests that require external accounts are documented as blocked in [docs/VERIFICATION.md](docs/VERIFICATION.md). Do not treat the unit suite as proof that a real provider key or deployment works.

---

## Deployment

The short version:

1. Push the repository to GitHub.
2. Import it into Vercel (framework preset: Vite).
3. Add the server environment variables from `.env.example` to Production and Preview. Add the public `VITE_` values too.
4. Set `APP_ORIGIN` to the production origin.
5. Deploy, open `/api/health`, then sign in as the owner.

`vercel.json` pins the build, rewrites non-API routes to `index.html`, sets the function duration to 60 seconds, and adds security headers. Streaming requires a platform/runtime that supports SSE and a duration long enough for the selected model.

Full instructions, domain setup, verification steps, and rollback: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Security

- Provider keys are encrypted at rest with AES-256-GCM (random 12-byte IV, 16-byte auth tag, domain-separated AAD) and a versioned ciphertext format.
- The owner password is verified only on the server against a scrypt hash (`N=32768, r=8, p=1`). Login and throttling state are stored in server-only tables.
- The browser receives an opaque `HttpOnly`, `SameSite=Strict` session cookie; Supabase tokens are encrypted in `owner_sessions` and the access token is held in memory only.
- A truncated SHA-256 fingerprint of the encryption key detects decrypting with the wrong key.
- API responses return a masked hint only; plaintext provider keys are never returned after save.
- Provider keys, service-role keys, passwords, and session tokens are excluded from logs; error strings pass through redaction.
- API responses set no-store, frame-deny, no-referrer, nosniff, and restrictive permissions headers.
- Login is throttled per hashed IP and globally (DB-backed); provider mutations/tests and chat also have in-memory per-instance limits.
- Chat requests are idempotent per client request id and verify conversation ownership before writing.

Read the full threat model, RLS notes, and incident response guide in [docs/SECURITY.md](docs/SECURITY.md).

---

## Troubleshooting

**The app shows “Setup required”.** `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing at build time. Vite embeds these values during build; redeploy after changing them.

**`/api/health` says degraded.** The `missing` array names the absent server variables. Set them in Vercel (not only `.env.local`) and redeploy.

**Sign-in succeeds but access is denied.** `OWNER_USER_ID` does not match the signed-in user. Run `npm run owner:create -- --email ... --write-env` or copy the id from Supabase Auth.

**Provider test fails with 401/403.** The key is wrong, lacks model-list permission, or the account has no credit. Use **Test connection** before saving, and check the provider dashboard.

**Model list is empty.** Some compatible gateways do not expose `/models`. Add the model ID manually under **Settings → Models**.

**Chat stops at 60 seconds on Vercel.** The function duration is capped at 60 seconds in `vercel.json`. Shorten the request, choose a faster model, or raise the limit on a plan that supports it.

**Credentials fail after changing the encryption key.** Restore the previous `CREDENTIAL_ENCRYPTION_KEY` or finish `npm run keys:rotate`. The fingerprint mismatch is intentional.

**History search returns nothing.** Confirm the migration ran and `pg_trgm` is enabled; the RPC uses `ILIKE` patterns over conversation titles and message content.
