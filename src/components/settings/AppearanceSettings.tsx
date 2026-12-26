import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Image as ImageIcon,
  Monitor,
  Moon,
  Palette,
  Sparkles,
  Stars,
  Trash2,
  Upload,
} from "lucide-react";
import type { BackgroundStyle } from "../../../shared/types";
import { usePreferences, useSavePreferences } from "../../hooks/queries";
import { useToast } from "../../context/ToastContext";
import { friendlyError } from "../../lib/errors";
import {
  backgroundUrl,
  fileToBackgroundDataUrl,
  removeBackground,
  uploadBackground,
} from "../../lib/background";
import { Spinner } from "../ui/Loading";
import {
  SettingsNotice,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

const STYLES: Array<{
  id: BackgroundStyle;
  label: string;
  description: string;
  icon: typeof Moon;
  preview: string;
}> = [
  {
    id: "graphite",
    label: "Graphite",
    description: "Default layered dark surface.",
    icon: Moon,
    preview:
      "radial-gradient(120% 120% at 15% 0%, #16202f 0%, #0a0f17 55%, #06080d 100%)",
  },
  {
    id: "oled",
    label: "OLED black",
    description: "Pure black, no decoration.",
    icon: Monitor,
    preview: "#000000",
  },
  {
    id: "aurora",
    label: "Aurora",
    description: "Slow drifting blue and violet light.",
    icon: Sparkles,
    preview:
      "radial-gradient(60% 80% at 20% 15%, rgba(77,130,255,0.75), transparent 65%), radial-gradient(55% 70% at 80% 20%, rgba(139,92,246,0.65), transparent 70%), radial-gradient(70% 80% at 50% 95%, rgba(45,212,191,0.40), transparent 70%), #06080d",
  },
  {
    id: "nebula",
    label: "Nebula",
    description: "Star field with depth and colour glow.",
    icon: Stars,
    preview:
      "radial-gradient(60% 70% at 12% 8%, rgba(56,89,199,0.55), transparent 66%), radial-gradient(50% 60% at 90% 90%, rgba(124,58,237,0.45), transparent 68%), radial-gradient(1.4px 1.4px at 22% 32%, #cfe0ff, transparent 60%), radial-gradient(1.2px 1.2px at 68% 22%, #bfd2ff, transparent 60%), radial-gradient(1.6px 1.6px at 44% 74%, #e2e8ff, transparent 60%), #04060b",
  },
  {
    id: "custom",
    label: "Your photo",
    description: "Upload your own image.",
    icon: ImageIcon,
    preview: "",
  },
];

export function AppearanceSettings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const preferencesQuery = usePreferences();
  const savePreferences = useSavePreferences();
  const fileInput = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);

  const preferences = preferencesQuery.data;
  const current = preferences?.backgroundStyle ?? "graphite";
  const version = preferences?.backgroundVersion ?? null;
  const hasPhoto = version !== null;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["preferences"] });
  };

  const chooseStyle = (style: BackgroundStyle) => {
    if (style === "custom" && !hasPhoto) {
      fileInput.current?.click();
      return;
    }
    savePreferences.mutate(
      { backgroundStyle: style },
      {
        onSuccess: () => {
          toast.success(
            "Background updated",
            "The new look is saved for every device you sign in from.",
          );
        },
        onError: (error) => {
          toast.error("Could not save the background", friendlyError(error));
        },
      },
    );
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await fileToBackgroundDataUrl(file);
      await uploadBackground(dataUrl);
      await refresh();
      toast.success(
        "Photo uploaded",
        "It is stored privately and only shown to you.",
      );
    } catch (error) {
      toast.error("Could not upload the photo", friendlyError(error));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await removeBackground();
      await refresh();
      toast.success(
        "Photo removed",
        "You are back to the built-in dark surfaces.",
      );
    } catch (error) {
      toast.error("Could not remove the photo", friendlyError(error));
    } finally {
      setRemoving(false);
    }
  };

  const busy = uploading || removing || savePreferences.isPending;

  return (
    <SettingsStack>
      <SettingsSection
        title="Background"
        description="Pick a built-in backdrop or use one of your own photos. The choice follows your account, so it appears on every device."
        icon={<Palette size={15} />}
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {STYLES.map((style) => {
            const Icon = style.icon;
            const active = current === style.id;
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => chooseStyle(style.id)}
                disabled={busy}
                aria-pressed={active}
                className={`group relative overflow-hidden rounded-lg border text-left transition-all disabled:opacity-60 ${
                  active
                    ? "border-azure-400/50 ring-2 ring-azure-500/20"
                    : "border-white/[0.08] hover:border-white/[0.18]"
                }`}
              >
                <span
                  className="block h-[74px] w-full"
                  style={{
                    backgroundImage:
                      style.id === "custom" && hasPhoto
                        ? undefined
                        : style.preview || undefined,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }}
                >
                  {style.id === "custom" && hasPhoto ? (
                    <img
                      src={backgroundUrl(version)}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                  {style.id === "custom" && !hasPhoto ? (
                    <span className="flex h-full w-full items-center justify-center bg-ink-800 text-mist-500">
                      <Upload size={16} />
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-1.5 border-t border-white/[0.06] bg-ink-900/80 px-2.5 py-2">
                  <Icon
                    size={12}
                    className={active ? "text-azure-300" : "text-mist-500"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-semibold text-mist-200">
                      {style.label}
                    </span>
                    <span className="block truncate text-[9.5px] text-mist-600">
                      {style.description}
                    </span>
                  </span>
                  {active ? (
                    <Check size={12} className="shrink-0 text-azure-300" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
          >
            {uploading ? <Spinner size={14} /> : <Upload size={14} />}
            {hasPhoto ? "Replace photo" : "Upload photo"}
          </button>
          {hasPhoto ? (
            <button
              type="button"
              className="btn-ghost text-red-300 hover:bg-red-500/[0.08]"
              onClick={() => void handleRemove()}
              disabled={busy}
            >
              {removing ? <Spinner size={14} /> : <Trash2 size={14} />}
              Remove photo
            </button>
          ) : null}
          <span className="text-[10.5px] text-mist-600">
            JPEG, PNG, or WebP. Resized in the browser before upload.
          </span>
        </div>
      </SettingsSection>

      <SettingsNotice tone="info" icon={<Palette size={14} />} title="How it is stored">
        Your photo lives in a private storage bucket. No public link exists: the
        app streams it through the server only for your signed-in session, and
        the image is never shared with a third party.
      </SettingsNotice>
    </SettingsStack>
  );
}
