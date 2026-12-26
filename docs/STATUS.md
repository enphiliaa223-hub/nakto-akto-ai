# Status AKTO AI

Tanggal: 2026-10-27

## Update 27 Oktober 2026

### Super hemat + kategori token + keamanan tambahan

- **Budget token keras**: server menghitung pemakaian nyata dari `messages.usage` dan menolak request sebelum memanggil provider jika budget harian/bulanan tidak cukup. Default super hemat: **30.000 token/hari** dan **400.000 token/bulan**. Bisa diubah di **Settings → Token** setelah migrasi baru dijalankan; tanpa migrasi, batas default tetap berlaku.
- **Kategori token**: Auto, Chat, Kode, Analisis, Dokumen, Gambar. Auto dipilih lokal di browser tanpa memanggil model. Kategori menentukan berapa riwayat yang dikirim dan berapa output maksimum.
- **Dashboard usage**: total hari ini/bulan ini, sisa budget, grafik 7 hari, rincian per kategori, dan per model di **Settings → Token**. Semua perhitungan memakai usage yang dilaporkan provider; kalau gateway tidak melaporkan usage, server menyimpan estimasi dan menandainya `usageEstimated`.
- **File lebih hemat**: total teks file dibatasi 20.000 karakter per pesan (bukan 20.000 per file), dan file/foto lama tidak dikirim ulang.
- **Keamanan**: cookie sesi produksi memakai prefix `__Host-akto_session` (HttpOnly, Secure, SameSite=Strict, Path=/, tanpa Domain), route data mutasi memakai pemeriksaan origin, CSP diperketat, dan API mengirim `X-Robots-Tag: noindex`.
- **Verifikasi**: typecheck, lint, build produksi, dan **113 test di 16 file** lulus. Belum ada klaim pengujian live provider karena workspace belum berisi API key.

### Verifikasi produksi 27 Oktober 2026

- Deployment produksi `https://895-07-10-9023.vercel.app` berstatus **READY**.
- Sudah dicek: `/api/health` → `200` dengan database `ok`; `/api/usage` dan `/api/auth/session` tanpa sesi → `401`; password salah → `401` tanpa `Set-Cookie`; login tanpa header CSRF atau dari origin lain → `403`; halaman login memuat tanpa error JavaScript.
- Header produksi sudah aktif: CSP ketat, `Permissions-Policy`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy`, dan `Cross-Origin-Resource-Policy`.
- Environment production Vercel sudah dicek: `OWNER_PASSWORD` **tidak ada**; `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIAL_ENCRYPTION_KEY`, `OWNER_USER_ID`, dan `APP_ORIGIN` tersimpan sebagai Secret.
- **Belum diverifikasi** karena butuh password owner/API key: cookie `__Host-akto_session` setelah login, dashboard usage terautentikasi, RPC `token_usage_summary`, chat/file/foto, dan angka token provider nyata. Jangan anggap bagian ini sudah teruji sampai owner melakukannya.

### Batas per kategori (cap maksimum)

| Kategori | Riwayat input maks | Output maks | Cocok untuk |
| --- | --- | --- | --- |
| Chat | 1.800 token | 512 token | Tanya jawab singkat |
| Kode | 4.000 token | 1.536 token | Debug, refactor, tulis kode |
| Analisis | 7.000 token | 1.536 token | Penjelasan, perbandingan, riset |
| Dokumen | 7.000 token | 1.024 token | Pertanyaan tentang file teks |
| Gambar | 3.500 token | 768 token | Analisis foto (token vision tetap dihitung provider) |

Preset reasoning `LOW`/`HIGH`/`MAX` tetap berlaku dan **selalu menang jika lebih kecil**. Contoh: kategori Analisis dengan preset LOW hanya memakai 2.500 token riwayat dan 768 output. Batas input sudah termasuk pesan baru dan teks file, jadi pesan/lampiran yang terlalu besar ditolak sebelum disimpan.

Budget harian/bulanan juga menghitung perkiraan request berikutnya, sehingga satu request besar tidak bisa melewati batas tanpa peringatan. Kalau budget habis, server mengembalikan `429 token_budget_exceeded` dengan waktu reset.

### Cara mengaktifkan budget yang bisa diubah

Jalankan migrasi baru di **Supabase → SQL Editor**:

`supabase/migrations/20261027000000_token_budgets.sql`

Migrasi ini menambah kolom budget di `user_preferences` dan fungsi agregasi `token_usage_summary`. Tanpa migrasi, aplikasi tetap aman dan hemat dengan batas default, tetapi input budget di Settings dinonaktifkan.

## Update 26 Oktober 2026

### Perbaikan file, template, dan tampilan kode

- **File teks benar-benar sampai ke model.** Sebelumnya schema API membuang field `text`, jadi model hanya menerima penanda file kosong. Sekarang isi file ikut di giliran terbaru dan tidak dikirim ulang di giliran lama.
- **Foto tidak lagi dikirim ke model text-only.** Model vision terdeteksi dari katalog provider; kalau tidak mendukung gambar, pengiriman diblokir dengan saran model vision. Gateway `openai-compatible` diberi peringatan, bukan diblokir, karena katalognya tidak selalu akurat.
- **Template prompt lokal** (12 bawaan + custom) tanpa token untuk dilihat/diisi.
- **Blok kode** dengan Copy, Wrap, Save, label bahasa, dan jumlah baris.
- **Hemat token tambahan**: riwayat dan batas jawaban diturunkan (lihat tabel di bawah), plus estimasi token lokal di composer.
- **Verifikasi tanggal lahir** sekarang bisa diaktifkan dari **Settings → Account**, dan ganti password ditolak sampai verifier aktif.

### Hemat token (sudah live)

Sebelumnya setiap pesan mengirim sampai **140.000 karakter riwayat** (± 39.000 token) dan panjang jawaban tidak dibatasi. Sekarang:

| Pengaturan | LOW | HIGH | MAX |
| --- | --- | --- | --- |
| Riwayat yang dikirim | ± 2.500 token | ± 5.000 token | ± 10.000 token |
| Batas jawaban | 768 token | 1.536 token | 3.072 token |

- Riwayat lama dipotong dari yang paling tua, bukan dari yang terbaru.
- Pesan terbaru selalu ikut, dan pesan yang terlalu panjang dipotong di tengah dengan penanda.
- Foto **hanya dikirim ulang pada giliran terbaru**. Foto lama diganti keterangan singkat, jadi tidak dibayar berkali-kali.
- `MAX` tetap lebih mahal karena memang meminta reasoning lebih dalam, tetapi sekarang ada batasnya.

### Kirim foto dan file

Tombol paperclip di composer menerima maksimal **4 lampiran** per pesan:

- **Foto** (JPEG/PNG/WebP/GIF): diperkecil di browser ke sisi terpanjang 1.400 px sebelum dikirim, total ± 1,5 MB.
- **File teks** (txt, md, csv, json, yaml, kode, log, dll.): dibaca di browser, total teks semua lampiran dibatasi 20.000 karakter supaya tidak membengkak.
- PDF dan Word belum didukung karena butuh parser tambahan; lebih jujur ditolak daripada dikirim sebagai teks rusak.

Pesan dengan foto butuh model yang mendukung vision (GPT-4o/4.1/5, Claude, Gemini, dan sebagian model OpenRouter). Kalau model yang dipilih text-only, tombol kirim diblokir dan muncul saran untuk mengganti model — jadi tidak ada lagi foto yang dikirim lalu dijawab “saya tidak bisa melihat gambar”.

### Template prompt (0 token untuk melihat)

Tombol **buku** di composer membuka pustaka template: Coding, Debug, Keamanan, Tulisan, Belajar, Produk, dan Data. Ada 12 template bawaan, pencarian, dan template buatan sendiri yang disimpan di perangkat (`localStorage`), bukan di server.

Melihat, mencari, dan memasukkan template **tidak memanggil model dan tidak memakai token**. Token baru terpakai saat kamu menekan **Send**. Template juga tidak menambah system prompt, jadi tidak ada biaya tersembunyi.

### Tampilan kode

Blok kode punya label bahasa, jumlah baris, tombol **Copy** (dengan fallback kalau clipboard diblokir), **Wrap** untuk baris panjang, dan **Save** untuk mengunduh snippet. Semua diproses lokal di browser.

### Tampilan (Appearance)

Tab baru **Settings → Appearance**: Graphite, OLED, Aurora (animasi lembut), Nebula (star field canvas), atau foto sendiri. Foto disimpan di bucket privat dan hanya dialirkan lewat server untuk sesi owner — tidak ada URL publik.

### Verifikasi tanggal lahir untuk ganti password

Verifikasi ini **aktif lewat UI**: buka **Settings → Account → Birth-date verification**, masukkan password saat ini, lalu isi tanggal lahir. Setelah aktif, setiap ganti password wajib menyertakan **password lama + tanggal lahir**. Jika verifier belum diset, server **menolak** ganti password, jadi gate ini tidak bisa dilewati.

Tanggal lahir hanya disimpan sebagai hash scrypt di `owner_credentials.verification_hash`; plaintext tidak pernah dikirim balik ke browser, ditulis ke log, atau disimpan di repo. Rotasi jawaban juga memerlukan password lama + jawaban lama.

Kalau migrasi `20261024000000_appearance_and_verification.sql` belum dijalankan, halaman akan menampilkan error yang jelas. Operator juga bisa memakai `npm run verification:set` (jawaban dibaca dari stdin/env, tidak dicetak).

### Link tamu / akun sementara

Belum dibuat. Rancangannya: link sekali pakai dengan masa aktif (mis. 30 hari), password berbeda per tamu, model dikunci oleh owner, kuota pesan/hari, dan bisa dicabut kapan saja. Ini menyentuh auth dan RLS, jadi dikerjakan terpisah setelah fitur di atas terverifikasi di produksi.

## Provider AI (bebas, tidak dikunci ke OpenRouter)

Halaman **Settings → AI Providers** punya *Quick start* berisi preset endpoint siap pakai:

OpenRouter, OpenAI, Anthropic, Gemini, Groq, DeepSeek, Mistral, xAI Grok, Together, Fireworks, Cerebras, Perplexity, dan **Custom**.

- **Custom** = endpoint HTTPS apa pun yang mengikuti format OpenAI chat completions (`/chat/completions`, `Authorization: Bearer <key>`, `/models` untuk daftar model). Contoh: server Ollama yang di-*expose* publik, gateway internal, atau provider baru.
- Kalau provider tidak punya endpoint `/models`, daftar model diisi manual lewat **Models → Add manually**.
- Bisa menambah **banyak provider sekaligus**; tiap provider punya key, base URL, dan model sendiri.

Yang perlu diketahui: alamat privat/loopback (`localhost`, `127.0.0.1`, `192.168.x.x`, `10.x.x.x`, `*.local`) **ditolak** oleh proteksi SSRF. Jadi Ollama/LM Studio di komputer sendiri tidak bisa dipakai langsung dari Vercel; harus lewat tunnel publik (mis. Cloudflare Tunnel) atau provider cloud.

## Kenapa pengaturan tidak perlu diulang di tiap perangkat

Semua konfigurasi disimpan di Supabase milikmu, bukan di browser:

| Data | Lokasi |
| --- | --- |
| Provider + API key terenkripsi | tabel `provider_configs` |
| Preferensi (nama tampilan, provider/model default, reasoning) | tabel `user_preferences` |
| Riwayat percakapan dan pesan | tabel `conversations`, `messages` |

Login dari HP, laptop, atau komputer lain cukup dengan password owner yang sama — provider dan riwayat langsung muncul. Sesi berlaku 30 hari, jadi tidak perlu login setiap kali. **Tidak ada login kedua lewat Vercel**, karena Deployment Protection tetap dimatikan.

## Cara membuktikan provider benar-benar jalan

1. Masuk ke **Settings → AI Providers → Add provider**.
2. Pilih preset, tempel API key, klik **Test connection**. Tombol ini memanggil endpoint provider sungguhan dari server Vercel.
3. Kalau hasilnya *Connected*, klik **Add provider**, lalu **Fetch models**.
4. Kembali ke chat, pilih model, kirim satu pesan.

Setelah itu saya bisa memeriksa langsung di database: status tes terakhir, jumlah model yang benar-benar diambil dari provider, dan baris pesan yang tersimpan. Kalau semuanya terisi, artinya bukan mock.

## Status situs

- Link: `https://895-07-10-9023.vercel.app`
- Login **sudah aktif**. Masuk dengan password owner, lalu workspace terbuka.
- Database Supabase sudah tersambung (`/api/health` → `status: ok`).
- Akun owner sudah dibuat (`df35e55d-8546-4bc7-badd-23279c7b8574`).

## Kenapa sebelumnya "tidak ada tampilan"

Login di produksi selalu gagal `503`, jadi halaman berhenti di pesan error dan workspace tidak pernah terbuka. Penyebabnya dua:

1. Environment variable di Vercel kemasukan karakter **BOM** (tak terlihat) di awal nilai. Akibatnya `SUPABASE_URL` dibaca sebagai `﻿https://...` yang tidak valid, semua query database gagal, dan login ditolak.
2. File `.env.local` punya satu baris yang putusnya hanya `CR`, sehingga loader env menggabungkan dua variabel dan `SUPABASE_SERVICE_ROLE_KEY` tidak terbaca oleh skrip operator.

Keduanya sudah diperbaiki dan diverifikasi.

## Yang sudah diverifikasi di produksi

| Uji | Hasil |
| --- | --- |
| `GET /api/health` | `200`, `status: ok`, `database: ok`, `missing: []` |
| Login password benar | `200`, sesi owner dibuat |
| `GET /api/me` dengan token | `200`, `isOwner: true` |
| Restore sesi lewat cookie | `200` |
| `GET /api/providers` | `200`, `{"providers":[]}` |
| Logout semua perangkat | `200`, semua sesi dicabut |
| Login password salah | `401`, `invalid_credentials` |
| Tanpa header `X-AKTO-Request` | `403` |
| Origin asing | `403` |
| `/api/me` tanpa token | `401` |
| Halaman login | tampil, password-only, tanpa email/daftar/reset |
| Workspace setelah login | tampil normal: sidebar, "Good evening, AKTO", tombol **Configure provider** |
| Preset provider | 13 preset tampil di modal *Add provider*; memilih Groq otomatis mengisi nama `Groq` dan base URL `https://api.groq.com/openai/v1` |
| Font dan ikon | termuat (CSP `font-src 'self' data:` setelah perbaikan) |
| Type check, lint, test | lulus; 113 test di 16 file |

## Catatan keamanan

- `SUPABASE_SERVICE_ROLE_KEY` dan `CREDENTIAL_ENCRYPTION_KEY` hanya ada di server Vercel sebagai *secret*; tidak masuk bundle browser.
- Password owner disimpan sebagai hash scrypt, bukan teks biasa.
- Sesi browser memakai cookie `__Host-akto_session` di HTTPS (HttpOnly, Secure, SameSite=Strict, Path=/, tanpa Domain); token Supabase hanya di memori halaman. Nama lama `akto_session` hanya dibaca di HTTP lokal.
- `.env.local` tidak ikut git. Catatan: nilai `OWNER_PASSWORD` di file itu **sudah tidak cocok** dengan hash di database (sisa percobaan ganti password). Kalau kamu masih ingat password yang sekarang dipakai, tidak masalah; kalau lupa, reset dengan `npm run password:set`. Setelah itu hapus baris `OWNER_PASSWORD` dan simpan password hanya di password manager.

## Langkah berikutnya (kamu)

1. Jalankan migrasi di **Supabase → SQL Editor**, satu per satu, urut:
   - `supabase/migrations/20261024000000_appearance_and_verification.sql`
   - `supabase/migrations/20261025000000_chat_attachments.sql`
   - `supabase/migrations/20261027000000_token_budgets.sql`
2. Buka `https://895-07-10-9023.vercel.app`, masuk dengan password owner. Sesi lama akan diminta login sekali lagi karena cookie sekarang memakai prefix `__Host-`.
3. Buka **Settings → Account → Birth-date verification**, masukkan password saat ini dan tanggal lahir. Setelah tersimpan, ganti password wajib memakai password lama + tanggal lahir.
4. Buka **Settings → Providers**, tambahkan satu provider (OpenRouter/OpenAI/Anthropic/Gemini/compatible) beserta API key. Key dienkripsi AES-256-GCM di server dan tidak pernah dikirim balik ke browser.
5. Buka **Settings → Token**, pilih preset Super hemat/Seimbang/Intensif atau isi budget sendiri.
6. Uji chat biasa, lalu kirim satu foto dengan model vision dan satu file `.txt`. Cek dashboard **Settings → Token** untuk melihat kategori dan pemakaian per model.
7. Setelah itu baru fitur link tamu dikerjakan (lihat rancangan di atas).

## Domain

`895.07.10.9023.app/varcel` tidak bisa dipakai: `9023.app` sudah milik pihak lain, dan `/varcel` hanya alamat halaman, bukan domain. URL yang dipakai: `https://895-07-10-9023.vercel.app` (`/varcel` dialihkan ke halaman utama).
