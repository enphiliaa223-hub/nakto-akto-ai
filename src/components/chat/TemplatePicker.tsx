import { useEffect, useMemo, useState } from "react";
import { BookOpen, Plus, Search, Trash2 } from "lucide-react";
import { Modal } from "../ui/Modal";
import {
  BUILTIN_TEMPLATES,
  TEMPLATE_CATEGORIES,
  loadCustomTemplates,
  makeCustomTemplate,
  saveCustomTemplates,
  type PromptTemplate,
  type TemplateCategory,
} from "../../lib/templates";

export function TemplatePicker({
  open,
  onClose,
  onSelect,
  draft,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (prompt: string) => void;
  draft: string;
}) {
  const [custom, setCustom] = useState<PromptTemplate[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategory | "all">("all");
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<TemplateCategory>("coding");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCustom(loadCustomTemplates());
    setQuery("");
    setCategory("all");
    setNewTitle("");
    setSaved(false);
  }, [open]);

  const templates = useMemo(() => {
    const all = [...custom, ...BUILTIN_TEMPLATES];
    const needle = query.trim().toLowerCase();
    return all.filter((template) => {
      if (category !== "all" && template.category !== category) return false;
      if (!needle) return true;
      return `${template.title} ${template.description} ${template.prompt}`
        .toLowerCase()
        .includes(needle);
    });
  }, [category, custom, query]);

  const saveDraft = () => {
    const title = newTitle.trim() || draft.trim().slice(0, 60);
    if (!draft.trim() || !title) return;
    const next = [
      makeCustomTemplate(title, draft, newCategory),
      ...custom,
    ].slice(0, 100);
    setCustom(next);
    saveCustomTemplates(next);
    setNewTitle("");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };

  const removeCustom = (id: string) => {
    const next = custom.filter((template) => template.id !== id);
    setCustom(next);
    saveCustomTemplates(next);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Template prompt"
      description="Pilih template, lalu edit di kolom pesan. Melihat dan memasukkan template tidak memakai token — token baru terpakai saat kamu menekan Send."
      size="lg"
    >
      <div className="space-y-4">
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mist-500"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari template…"
            className="field w-full py-2 pl-9 text-[12.5px]"
            aria-label="Cari template"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategory(item.id)}
              className={
                category === item.id
                  ? "rounded-full border border-azure-400/25 bg-azure-500/[0.1] px-2.5 py-1 text-[10px] font-semibold text-azure-200"
                  : "rounded-full border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-[10px] font-medium text-mist-400 transition-colors hover:border-white/[0.14] hover:text-mist-200"
              }
            >
              {item.label}
            </button>
          ))}
        </div>

        {templates.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-mist-500">
            Tidak ada template yang cocok.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {templates.map((template) => (
              <div
                key={template.id}
                className="group relative rounded-xl border border-white/[0.08] bg-white/[0.02] transition-colors hover:border-azure-400/25 hover:bg-white/[0.04]"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(template.prompt);
                    onClose();
                  }}
                  className="block w-full p-3 text-left"
                >
                  <span className="block text-[9px] font-semibold uppercase tracking-[0.12em] text-mist-500">
                    {TEMPLATE_CATEGORIES.find((item) => item.id === template.category)
                      ?.label ?? template.category}
                  </span>
                  <span className="mt-1 block text-[12.5px] font-semibold text-mist-100">
                    {template.title}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-mist-500">
                    {template.description}
                  </span>
                </button>
                {template.custom ? (
                  <button
                    type="button"
                    onClick={() => removeCustom(template.id)}
                    className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded text-mist-600 opacity-0 transition-opacity hover:bg-white/[0.06] hover:text-rose-300 group-hover:opacity-100"
                    aria-label={`Hapus template ${template.title}`}
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <div className="rounded-xl border border-white/[0.07] bg-ink-900/40 p-3">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-mist-300">
            <BookOpen size={13} />
            Simpan draft jadi template
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-mist-500">
            Template disimpan di perangkat ini (localStorage), bukan di server.
          </p>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value.slice(0, 80))}
              placeholder={draft.trim() ? "Nama template" : "Tulis draft dulu di kolom pesan"}
              className="field min-w-0 flex-1 py-2 text-[11.5px]"
              disabled={!draft.trim()}
            />
            <select
              value={newCategory}
              onChange={(event) =>
                setNewCategory(event.target.value as TemplateCategory)
              }
              className="field w-full py-2 text-[11.5px] sm:w-[130px]"
              disabled={!draft.trim()}
              aria-label="Kategori template baru"
            >
              {TEMPLATE_CATEGORIES.filter((item) => item.id !== "all").map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={saveDraft}
              disabled={!draft.trim()}
              className="btn-secondary shrink-0 py-2 text-[11.5px]"
            >
              <Plus size={13} />
              {saved ? "Tersimpan" : "Simpan"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
