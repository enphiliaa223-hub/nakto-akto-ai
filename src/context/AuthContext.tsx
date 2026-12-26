import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { MeResponse, OwnerIdentity } from "../../shared/types";
import { apiRequest } from "../lib/api";
import { ApiClientError } from "../lib/errors";
import { appConfig } from "../lib/config";
import {
  changePassword as changePasswordRequest,
  getSessionTokens,
  login,
  logout,
  logoutEverywhere,
  refreshSession,
  restoreSession,
  setVerificationAnswer,
  subscribeSession,
} from "../lib/session";

export type OwnerStatus =
  | "unconfigured"
  | "booting"
  | "signed_out"
  | "verifying"
  | "owner"
  | "denied"
  | "error";

interface AuthContextValue {
  user: OwnerIdentity | null;
  status: OwnerStatus;
  isOwner: boolean;
  verifyError: string | null;
  signIn: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
    verification: string,
  ) => Promise<void>;
  setVerification: (
    currentPassword: string,
    answer: string,
    currentAnswer?: string,
  ) => Promise<void>;
  verifyAccess: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REFRESH_AHEAD_MS = 5 * 60 * 1000;
const MAX_REFRESH_DELAY_MS = 30 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<OwnerIdentity | null>(null);
  const [status, setStatus] = useState<OwnerStatus>(
    appConfig.isConfigured ? "booting" : "unconfigured",
  );
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const verifyAccess = useCallback(async () => {
    if (!appConfig.isConfigured) {
      setStatus("unconfigured");
      return;
    }
    setStatus("verifying");
    setVerifyError(null);
    try {
      const me = await apiRequest<MeResponse>("/me");
      setStatus(me.isOwner ? "owner" : "denied");
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setUser(null);
        setStatus("signed_out");
        return;
      }
      if (error instanceof ApiClientError && error.code === "not_configured") {
        setUser(null);
        setStatus("signed_out");
        return;
      }
      setVerifyError(
        error instanceof Error
          ? error.message
          : "Could not verify access with the AKTO server.",
      );
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (!appConfig.isConfigured) return;
    let active = true;

    const bootstrap = async () => {
      try {
        const payload = await restoreSession();
        if (!active) return;
        if (!payload) {
          setStatus("signed_out");
          return;
        }
        setUser(payload.user);
        await verifyAccess();
      } catch (error) {
        if (!active) return;
        setVerifyError(
          error instanceof Error
            ? error.message
            : "Could not restore your session.",
        );
        setStatus("error");
      }
    };

    void bootstrap();

    let timer: number | undefined;
    let activeRefresh = false;

    const refresh = () => {
      if (activeRefresh) return;
      activeRefresh = true;
      void refreshSession()
        .then((payload) => {
          if (!active) return;
          if (!payload) {
            setUser(null);
            setStatus("signed_out");
          }
        })
        .catch(() => {
          // Keep the current session on transient network failures.
        })
        .finally(() => {
          activeRefresh = false;
        });
    };

    const schedule = (payload: ReturnType<typeof getSessionTokens>) => {
      window.clearTimeout(timer);
      if (!payload) return;
      const delay = Math.max(
        30_000,
        Math.min(
          payload.expiresAt - Date.now() - REFRESH_AHEAD_MS,
          MAX_REFRESH_DELAY_MS,
        ),
      );
      timer = window.setTimeout(refresh, delay);
    };

    const unsubscribe = subscribeSession(schedule);
    schedule(getSessionTokens());

    const onVisibility = () => {
      if (document.visibilityState === "hidden") return;
      const current = getSessionTokens();
      if (!current || current.expiresAt - Date.now() < REFRESH_AHEAD_MS * 2) {
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [verifyAccess]);

  const signIn = useCallback(
    async (password: string) => {
      const payload = await login(password);
      setUser(payload.user);
      await verifyAccess();
    },
    [verifyAccess],
  );

  const signOut = useCallback(async () => {
    await logout();
    setUser(null);
    setStatus("signed_out");
    queryClient.clear();
  }, [queryClient]);

  const signOutEverywhere = useCallback(async () => {
    await logoutEverywhere();
    setUser(null);
    setStatus("signed_out");
    queryClient.clear();
  }, [queryClient]);

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
      verification: string,
    ) => {
      await changePasswordRequest(currentPassword, newPassword, verification);
      setUser(null);
      setStatus("signed_out");
      queryClient.clear();
    },
    [queryClient],
  );

  const setVerification = useCallback(
    async (
      currentPassword: string,
      answer: string,
      currentAnswer?: string,
    ) => {
      await setVerificationAnswer(currentPassword, answer, currentAnswer);
      setUser((current) =>
        current ? { ...current, verificationConfigured: true } : current,
      );
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      isOwner: status === "owner",
      verifyError,
      signIn,
      signOut,
      signOutEverywhere,
      changePassword,
      setVerification,
      verifyAccess,
    }),
    [
      user,
      status,
      verifyError,
      signIn,
      signOut,
      signOutEverywhere,
      changePassword,
      setVerification,
      verifyAccess,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
