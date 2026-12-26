-- AKTO AI chat attachments
-- Apply after 20261024000000_appearance_and_verification.sql.
--
-- Images are stored as small, browser-downscaled data URLs so a private file
-- bucket and a second signed-URL surface are not needed. The row still belongs
-- to the owner and is protected by the existing messages RLS policies.

alter table public.messages
  add column if not exists attachments jsonb;

comment on column public.messages.attachments is
  'Optional message attachments: [{id, kind, name, mimeType, size, dataUrl?}]';
