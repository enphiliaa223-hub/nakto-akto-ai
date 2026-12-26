import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";

type ToastTone = "success" | "error" | "info";

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (input: { title: string; description?: string; tone?: ToastTone }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const toast = useCallback(
    (input: { title: string; description?: string; tone?: ToastTone }) => {
      const id = ++idRef.current;
      const tone = input.tone ?? "info";
      setItems((current) => [...current.slice(-2), { id, tone, ...input }]);
      const timer = window.setTimeout(() => dismiss(id), tone === "error" ? 7000 : 4200);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const currentTimers = timers.current;
    return () => {
      currentTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (title, description) => toast({ title, description, tone: "success" }),
      error: (title, description) => toast({ title, description, tone: "error" }),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex flex-col items-center gap-2 px-3 sm:items-end sm:pr-5"
          aria-live="polite"
        >
          {items.map((item) => (
            <div
              key={item.id}
              className={clsx(
                "pointer-events-auto flex w-full max-w-sm animate-scale-in items-start gap-3 rounded-xl border bg-ink-800/95 p-3.5 shadow-lift backdrop-blur-xl",
                item.tone === "error"
                  ? "border-red-400/20"
                  : item.tone === "success"
                    ? "border-emerald-400/15"
                    : "border-white/[0.09]",
              )}
              role="status"
            >
              <div
                className={clsx(
                  "mt-0.5 shrink-0",
                  item.tone === "error"
                    ? "text-red-400"
                    : item.tone === "success"
                      ? "text-emerald-400"
                      : "text-azure-400",
                )}
              >
                {item.tone === "error" ? (
                  <TriangleAlert size={16} />
                ) : item.tone === "success" ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <Info size={16} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-mist-100">{item.title}</p>
                {item.description ? (
                  <p className="mt-0.5 text-[12px] leading-relaxed text-mist-400">
                    {item.description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="-mr-1 -mt-1 rounded p-1 text-mist-500 transition-colors hover:bg-white/5 hover:text-mist-200"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider.");
  return context;
}
