import { useState } from "react";
import { Plus, Trash2, Wrench } from "lucide-react";
import type { ProviderSummary } from "../../../shared/types";
import { apiRequest } from "../../lib/api";
import { friendlyError } from "../../lib/errors";
import { useToast } from "../../context/ToastContext";
import { Modal } from "../ui/Modal";
import { Spinner } from "../ui/Loading";

export function ManualModelsModal({
  open,
  provider,
  onClose,
  onSaved,
}: {
  open: boolean;
  provider: ProviderSummary;
  onClose: () => void;
  onSaved: (provider: ProviderSummary) => void;
}) {
  const toast = useToast();
  const [models, setModels] = useState<string[]>(provider.manualModels);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addModel = () => {
    const value = draft.trim();
    if (!value) return;
    if (value.length > 200) {
      setError("Model IDs must be 200 characters or fewer.");
      return;
    }
    if (models.includes(value)) {
      setError("That model ID is already in the manual list.");
      return;
    }
    setModels((current) => [...current, value]);
    setDraft("");
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await apiRequest<{ provider: ProviderSummary }>(
        `/providers/${provider.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ manualModels: models }),
        },
      );
      toast.success("Manual models saved", "They will appear with the fetched catalog.");
      onSaved(response.provider);
    } catch (saveError) {
      setError(friendlyError(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Manual models · ${provider.name}`}
      description="Add model IDs that a provider catalog does not return. Capabilities use safe provider-level heuristics until a model test verifies access."
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? <Spinner size={13} /> : null}
            Save model list
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-3">
          <div className="flex gap-2.5">
            <Wrench size={14} className="mt-0.5 shrink-0 text-mist-400" />
            <p className="text-[11px] leading-relaxed text-mist-500">
              Manual IDs are passed to the provider exactly as written. Use the exact
              identifier from the provider documentation, including any vendor prefix.
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="manual-model-id" className="label">
            Model ID
          </label>
          <div className="flex gap-2">
            <input
              id="manual-model-id"
              className="field font-mono text-[12px]"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addModel();
                }
              }}
              placeholder="e.g. vendor/model-id"
              spellCheck={false}
              data-autofocus
            />
            <button type="button" className="btn-secondary shrink-0" onClick={addModel}>
              <Plus size={13} />
              Add
            </button>
          </div>
        </div>

        {models.length === 0 ? (
          <p className="rounded-lg border border-dashed border-white/[0.08] px-3.5 py-6 text-center text-[11.5px] text-mist-500">
            No manual models. The provider catalog is used as-is.
          </p>
        ) : (
          <div className="space-y-1.5">
            {models.map((model) => (
              <div
                key={model}
                className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-ink-950/40 px-3 py-2"
              >
                <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-mist-200">
                  {model}
                </code>
                <button
                  type="button"
                  className="icon-button h-7 w-7 text-mist-500 hover:text-red-300"
                  onClick={() =>
                    setModels((current) => current.filter((item) => item !== model))
                  }
                  aria-label={`Remove ${model}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-400/15 bg-red-500/[0.06] px-3.5 py-2.5 text-[11.5px] text-red-300"
          >
            {error}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
