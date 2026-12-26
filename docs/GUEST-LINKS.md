# Rancangan link tamu (guest link)

Status: **belum diimplementasikan**. Dokumen ini adalah rancangan yang perlu disetujui dulu, karena menyentuh auth, RLS, dan biaya provider.

## Tujuan

Owner bisa meminjamkan akses sementara ke teman tanpa memberikan password owner:

- Satu link per tamu, dengan password berbeda.
- Masa aktif ditentukan (contoh 30 hari); setelah lewat, link mati sendiri.
- Model AI dikunci oleh owner; tamu tidak bisa mengganti model atau pengaturan.
- Kuota pesan bisa diatur dan dicabut kapan saja.
- Tamu tidak bisa melihat percakapan owner atau tamu lain.

## Alur pemakaian

1. Owner membuka **Settings → Guest links → Create link**.
2. Owner mengisi:
   - nama/label tamu (mis. "Budi"),
   - password tamu (diketik owner atau dibuat otomatis),
   - masa aktif (1 / 7 / 30 / 90 hari),
   - provider + model yang dipakai,
   - kuota pesan total dan per hari.
3. Aplikasi menampilkan link sekali: `https://895-07-10-9023.vercel.app/g/<token>`.
   Token asli hanya ditampilkan sekali; database hanya menyimpan hash-nya.
4. Owner mengirim link + password lewat chat pribadi (bukan di tempat publik).
5. Tamu membuka link, melihat nama link dan sisa masa aktif, lalu memasukkan password.
6. Tamu masuk ke tampilan chat sederhana: tanpa Settings, tanpa daftar provider, tanpa pemilih model.
7. Owner bisa **Revoke** kapan saja; permintaan berikutnya langsung ditolak.

## Yang dilihat tamu

- Halaman chat sendiri (percakapan tamu terpisah per link).
- Nama model terkunci, sisa kuota, dan tanggal berakhir.
- Tombol keluar.
- **Tidak** ada akses ke: Settings, provider/key, percakapan owner, halaman akun, atau API owner.

## Keamanan

- Password tamu di-hash scrypt (parameter sama dengan password owner), bukan plaintext.
- Token link 32 byte acak, disimpan sebagai SHA-256; bocor database ≠ bocor link.
- Cookie tamu `akto_guest`, `HttpOnly`, `SameSite=Strict`, `Secure`, umur mengikuti masa aktif link (maksimum 12 jam per sesi, diperbarui saat dipakai).
- Semua request tamu divalidasi server: link belum kedaluwarsa, belum dicabut, password cocok, kuota tersisa.
- Model dan preset reasoning **diabaikan dari body request**; server memakai nilai dari baris link.
- Kuota dikonsumsi secara atomik lewat fungsi SQL `consume_guest_message(link_id)` (`select ... for update`), jadi dua request bersamaan tidak bisa melewati batas.
- Rate limit login tamu: 10 percobaan / 15 menit per IP (hash), plus batas global.
- Tamu tidak memakai Supabase Auth dan tidak mendapat token Supabase. Server memakai service role yang dibatasi `guest_link_id` dari sesi tamu.
- RLS tetap menolak akses langsung dari browser ke tabel tamu; semua lewat API.
- Audit: `last_used_at`, jumlah pesan terpakai, dan IP hash disimpan untuk owner.

## Skema database (rencana)

```sql
create table public.guest_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  token_hash text not null unique,
  password_hash text not null,
  provider_id uuid not null references public.provider_configs(id) on delete cascade,
  model_id text not null,
  reasoning_preset text not null default 'low'
    check (reasoning_preset in ('low', 'high')),
  expires_at timestamptz not null,
  max_messages integer not null default 50,
  messages_used integer not null default 0,
  max_messages_per_day integer not null default 20,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.guest_links(id) on delete cascade,
  token_hash text not null unique,
  ip_hash text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.guest_daily_usage (
  link_id uuid not null references public.guest_links(id) on delete cascade,
  day date not null,
  messages integer not null default 0,
  primary key (link_id, day)
);

alter table public.conversations
  add column if not exists guest_link_id uuid
    references public.guest_links(id) on delete cascade;
```

## Batas biaya

Tamu selalu memakai preset **LOW** (riwayat ± 3.000 token, jawaban maksimum 1.024 token), kecuali owner secara sadar memilih HIGH. MAX tidak tersedia untuk tamu. Ini menjaga agar satu link tidak menghabiskan saldo provider.

## Pertanyaan yang perlu dijawab owner

1. **Kuota default**: berapa pesan total per link, dan berapa per hari? (usulan: 50 total, 20/hari)
2. **Foto**: tamu boleh mengirim foto? (usulan: tidak, teks saja — foto mahal dan sulit dibatasi)
3. **Riwayat**: tamu boleh melihat percakapan lamanya sendiri setelah keluar-masuk? (usulan: ya, selama link yang sama masih aktif)
4. **Jumlah link aktif**: dibatasi berapa? (usulan: 5 link aktif sekaligus)
