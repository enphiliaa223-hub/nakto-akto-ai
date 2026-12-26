<div align="center">

**Bahasa Indonesia** | [English](README.md)

![AKTO AI banner](assets/banner.svg)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white) ![React](https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white) ![Node.js](https://img.shields.io/badge/Nodejs-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white) ![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white) ![SQL](https://img.shields.io/badge/SQL-4479A1?style=for-the-badge&logo=postgresql&logoColor=white) ![CSS](https://img.shields.io/badge/CSS-1572B6?style=for-the-badge&logo=css3&logoColor=white)

</div>

## Tentang Proyek

AKTO AI adalah ruang kerja AI pribadi (single-owner) yang dibangun dengan React + TypeScript + Vite, Vercel API functions, dan Supabase. Aplikasi mendukung banyak provider (OpenRouter, OpenAI, OpenAI-compatible, Anthropic, Google Gemini) dengan kunci terenkripsi, streaming chat, preset reasoning, riwayat percakapan persisten, token budget, dan kontrol akses khusus pemilik.

## Fitur Utama

- Akses khusus pemilik: tidak ada registrasi publik; setiap request API memeriksa `OWNER_USER_ID`.
- Provider dinamis (OpenRouter, OpenAI, Anthropic, Gemini) dengan API key terenkripsi sebelum disimpan.
- Streaming chat (SSE), markdown aman, syntax highlighting, stop/retry/regenerate, dan pemulihan respons parsial.
- Token budget per preset, reasoning preset LOW/HIGH/MAX sesuai parameter provider.
- Lampiran hingga 4 gambar atau file teks per pesan; gambar diperkecil di browser.
- Riwayat percakapan di Supabase dengan RLS, pencarian judul/pesan, dan preferensi tampilan lintas perangkat.

## Teknologi & Bahasa yang Digunakan

| Bahasa / Teknologi | Peran |
|---|---|
| React, TypeScript, Vite | Antarmuka chat & pengaturan |
| Vercel API Functions | Gateway provider, autentikasi, owner check |
| Supabase (Postgres + RLS) | Profil, percakapan, pesan, preferensi |
| CSS | Tema gelap, OLED, aurora/nebula |

## Pratinjau

![Pratinjau AKTO AI](assets/preview.svg)


## Struktur Proyek

```text
src/                 Aplikasi React + Vite
api/                 Vercel API functions (auth, chat, providers)
server/              Logika server (token, password, enkripsi)
shared/              Tipe & util bersama
supabase/migrations/ Migration database + RLS
docs/                Deployment, keamanan, status, verifikasi
tests/               Unit test (crypto, redaksi, token budget)
```

## Menjalankan Secara Lokal

```bash
npm install
cp .env.example .env.local   # isi kunci & konfigurasi lokal
npm run dev
npm test
npm run typecheck
```

## Keamanan & Konfigurasi

File `.env.local` dan `.vercel/.env.production.local` tidak disertakan. Skrip bantuan ada di `scripts/` (owner, password, rotasi kunci). Jangan pernah commit kunci API asli.

## Download

- **Source code (zip / tar.gz):** buka tab [Releases](../../releases) → pilih rilis terbaru → unduh **Source code (zip)** atau **Source code (tar.gz)**.
- **Clone repositori:**
  ```bash
  git clone https://github.com/enphiliaa223-hub/nakto-akto-ai.git
  ```
- **Arsip rilis:** setiap rilis menyediakan berkas zip siap unduh sebagai lampiran.

## Metadata

| Keterangan | Detail |
|---|---|
| Dibuat | 22 Oktober 2026 (perkiraan dari metadata file) |
| Snapshot backup | 26 Desember 2026 |
| Pembuat | Muhammad Reinaldi ([@enphiliaa223-hub](https://github.com/enphiliaa223-hub)) |
| Status | Aktif — sumber lulus build/test; deployment live belum terverifikasi |
| Visibilitas | Private |
| Lisensi | Belum ditentukan — hubungi pembuat sebelum menggunakan |

---

<div align="center"><sub>Dibuat oleh Muhammad Reinaldi · 26 Desember 2026</sub></div>
