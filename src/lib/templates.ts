/**
 * Prompt templates are a local library: browsing, searching and inserting a
 * template never calls a model and never spends tokens. Tokens are only used
 * after the owner edits the prompt and presses Send.
 */

export type TemplateCategory =
  | "coding"
  | "debug"
  | "security"
  | "writing"
  | "learning"
  | "product"
  | "data";

export interface PromptTemplate {
  id: string;
  title: string;
  description: string;
  prompt: string;
  category: TemplateCategory;
  custom?: boolean;
}

export const TEMPLATE_CATEGORIES: Array<{
  id: TemplateCategory | "all";
  label: string;
}> = [
  { id: "all", label: "Semua" },
  { id: "coding", label: "Coding" },
  { id: "debug", label: "Debug" },
  { id: "security", label: "Keamanan" },
  { id: "writing", label: "Tulisan" },
  { id: "learning", label: "Belajar" },
  { id: "product", label: "Produk" },
  { id: "data", label: "Data" },
];

export const BUILTIN_TEMPLATES: PromptTemplate[] = [
  {
    id: "builtin-build-feature",
    title: "Bangun fitur dari nol",
    description: "Rencana file, implementasi lengkap, dan test.",
    category: "coding",
    prompt:
      "Kamu adalah senior engineer. Bangun fitur berikut untuk proyek saya:\n\n[jelaskan fitur, stack, dan batasannya]\n\nBalas dengan: (1) file yang perlu diubah, (2) kode lengkap per file, (3) test penting, (4) risiko dan cara verifikasi. Jangan mengarang API yang tidak ada.",
  },
  {
    id: "builtin-review-code",
    title: "Review kode ini",
    description: "Cari bug, race condition, dan masalah performa.",
    category: "coding",
    prompt:
      "Review kode berikut seperti reviewer senior. Fokus pada bug nyata, race condition, error handling, performa, dan kemudahan perawatan. Untuk setiap temuan: jelaskan dampaknya, tunjukkan baris yang bermasalah, lalu beri patch minimal.\n\n```\n[tempel kode di sini]\n```",
  },
  {
    id: "builtin-debug-error",
    title: "Bedah error ini",
    description: "Akar masalah, reproduksi, perbaikan, verifikasi.",
    category: "debug",
    prompt:
      "Saya mengalami error ini:\n\n```\n[tempel pesan error dan stack trace]\n```\n\nKonteks: [stack, langkah yang sudah dicoba, perubahan terakhir].\n\nJelaskan akar masalahnya, langkah reproduksi tersingkat, perbaikan paling kecil, dan cara memastikan sudah benar. Jika ada beberapa kemungkinan, urutkan dari yang paling mungkin.",
  },
  {
    id: "builtin-security-audit",
    title: "Audit keamanan",
    description: "Auth, IDOR, SSRF, XSS, RLS, secret, rate limit.",
    category: "security",
    prompt:
      "Lakukan audit keamanan pada kode/arsitektur berikut. Periksa: autentikasi dan otorisasi, IDOR, SSRF, XSS, injeksi, RLS/policy database, penanganan secret, rate limiting, dan kebocoran data di error/log. Untuk setiap temuan beri tingkat keparahan, skenario eksploitasi, dan patch konkret. Jangan menyarankan melemahkan keamanan demi test lulus.\n\n[tempel kode atau arsitektur]",
  },
  {
    id: "builtin-threat-model",
    title: "Threat model singkat",
    description: "Peta aset, penyerang, dan mitigasi.",
    category: "security",
    prompt:
      "Buat threat model ringkas untuk sistem berikut:\n\n[deskripsi sistem, pengguna, data yang disimpan, dan deployment]\n\nHasilkan tabel: aset berharga, aktor penyerang, jalur serangan, dampak, mitigasi, dan cara mengujinya. Prioritaskan risiko yang bisa menyebabkan kebocoran data, kehilangan data, atau biaya tak terduga.",
  },
  {
    id: "builtin-write-sql",
    title: "Tulis SQL yang aman",
    description: "Query benar, index, dan pencegahan injeksi.",
    category: "data",
    prompt:
      "Tulis query SQL untuk kebutuhan berikut:\n\n[jelaskan data dan hasil yang diinginkan]\n\nSertakan skema yang diasumsikan, query dengan parameter (bukan concat string), index yang diperlukan, dan catatan performa. Tunjukkan juga versi yang aman terhadap injeksi.",
  },
  {
    id: "builtin-explain-code",
    title: "Jelaskan kode ini",
    description: "Alur, bagian penting, dan jebakan.",
    category: "learning",
    prompt:
      "Jelaskan kode berikut untuk developer yang belum mengenalnya. Mulai dari tujuan besarnya, lalu alur eksekusi, bagian paling penting, jebakan/edge case, dan cara mengetesnya. Gunakan bahasa sederhana dan contoh konkret.\n\n```\n[tempel kode]\n```",
  },
  {
    id: "builtin-explain-concept",
    title: "Jelaskan dari nol",
    description: "Konsep sulit dengan analogi dan contoh.",
    category: "learning",
    prompt:
      "Jelaskan konsep berikut dari prinsip dasar: [konsep]. Beri analogi singkat, contoh nyata, kesalahpahaman umum, dan satu latihan kecil yang bisa saya coba. Akhiri dengan ringkasan 3 poin.",
  },
  {
    id: "builtin-architecture",
    title: "Rancang arsitektur",
    description: "Data flow, failure mode, dan trade-off.",
    category: "product",
    prompt:
      "Rancang arsitektur untuk produk berikut:\n\n[deskripsi produk dan batasan]\n\nBahas: komponen utama, alur data, penyimpanan, autentikasi, failure mode, biaya operasional, dan trade-off. Beri satu rekomendasi paling sederhana yang tetap aman, bukan arsitektur berlebihan.",
  },
  {
    id: "builtin-7-day-plan",
    title: "Rencana 7 hari",
    description: "Pecah tujuan besar menjadi langkah harian.",
    category: "product",
    prompt:
      "Saya ingin mencapai tujuan ini dalam 7 hari: [tujuan]. Kondisi awal: [skill/waktu/aset yang saya punya]. Buat rencana harian yang realistis, masing-masing dengan output yang bisa diperiksa, risiko utama, dan cara mengejar ketinggalan jika tertinggal satu hari.",
  },
  {
    id: "builtin-polish-writing",
    title: "Rapikan tulisan",
    description: "Lebih jelas dan langsung tanpa menghilangkan suara.",
    category: "writing",
    prompt:
      "Edit tulisan berikut agar lebih jelas, langsung, dan enak dibaca tanpa mengubah suara penulis. Pertahankan makna. Tandai bagian yang dipotong dan jelaskan alasannya secara singkat.\n\n[tempel tulisan]",
  },
  {
    id: "builtin-translate",
    title: "Terjemahkan dengan nada",
    description: "Terjemahan natural, bukan kata per kata.",
    category: "writing",
    prompt:
      "Terjemahkan teks berikut ke [bahasa target]. Pertahankan nada [formal/santai/teknis], istilah teknis yang lazim, dan format aslinya. Setelah terjemahan, sebutkan 2-3 istilah yang sulit dan pilihan padanannya.\n\n[tempel teks]",
  },
];

const STORAGE_KEY = "akto:prompt-templates:v1";

function isTemplate(value: unknown): value is PromptTemplate {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<PromptTemplate>;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    typeof item.prompt === "string" &&
    typeof item.category === "string"
  );
}

export function loadCustomTemplates(): PromptTemplate[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isTemplate).slice(0, 100).map((item) => ({
      ...item,
      custom: true,
    }));
  } catch {
    return [];
  }
}

export function saveCustomTemplates(items: PromptTemplate[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Storage can be full or blocked; the in-memory list still works.
  }
}

export function makeCustomTemplate(
  title: string,
  prompt: string,
  category: TemplateCategory,
): PromptTemplate {
  return {
    id: `custom-${crypto.randomUUID()}`,
    title: title.trim().slice(0, 80),
    description: "Template tersimpan di perangkat ini.",
    prompt: prompt.trim().slice(0, 8_000),
    category,
    custom: true,
  };
}
