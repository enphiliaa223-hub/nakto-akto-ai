-- AKTO AI appearance backgrounds + extra owner verification
-- Additive migration. Apply after 20261023000000_password_auth.sql.

-- ---------------------------------------------------------------------------
-- Background preference
--
-- `background_style` selects a built-in backdrop. `custom` means the owner
-- uploaded an image, which is stored in the private `akto-backgrounds` bucket
-- and streamed through the API so no public URL exists.
-- ---------------------------------------------------------------------------
alter table public.user_preferences
  add column if not exists background_style text not null default 'graphite';

alter table public.user_preferences
  drop constraint if exists user_preferences_background_style_check;

alter table public.user_preferences
  add constraint user_preferences_background_style_check
  check (background_style in ('graphite', 'oled', 'aurora', 'nebula', 'custom'));

alter table public.user_preferences
  add column if not exists background_path text;

alter table public.user_preferences
  add column if not exists background_updated_at timestamptz;

-- ---------------------------------------------------------------------------
-- Additional verification for password changes
--
-- A second factor the owner chose (for example a date only the owner knows).
-- Only a scrypt verifier is stored; the plaintext answer never reaches the
-- database or the repository. `null` disables the extra check.
-- ---------------------------------------------------------------------------
alter table public.owner_credentials
  add column if not exists verification_hash text;

-- ---------------------------------------------------------------------------
-- Private bucket for owner-uploaded backgrounds.
--
-- No policies are created for anon/authenticated: the browser never talks to
-- Storage directly. The server uses the service role, which bypasses RLS, and
-- only ever streams the caller's own object.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'akto-backgrounds',
  'akto-backgrounds',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
