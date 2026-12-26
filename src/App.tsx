import { useEffect } from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { ChatView } from "./components/chat/ChatView";
import { AppShell } from "./components/layout/AppShell";
import { AccessDeniedPage, AuthErrorPage } from "./components/auth/AccessDeniedPage";
import { LoginPage } from "./components/auth/LoginPage";
import { SetupRequiredPage } from "./components/auth/SetupRequiredPage";
import { SettingsPage } from "./components/settings/SettingsPage";
import { FullPageLoading } from "./components/ui/Loading";

function RequireOwner() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === "signed_out") {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  if (auth.status !== "owner") {
    return <FullPageLoading label="Verifying owner access" />;
  }

  return <Outlet />;
}

export default function App() {
  const auth = useAuth();
  const location = useLocation();

  useEffect(() => {
    const title =
      location.pathname === "/settings"
        ? "Settings · AKTO AI"
        : location.pathname === "/login"
          ? "Sign in · AKTO AI"
          : "AKTO AI";
    document.title = title;
  }, [location.pathname]);

  if (auth.status === "unconfigured") {
    return <SetupRequiredPage />;
  }

  if (auth.status === "booting") {
    return <FullPageLoading />;
  }

  if (auth.status === "denied") {
    return <AccessDeniedPage />;
  }

  if (auth.status === "error") {
    return (
      <AuthErrorPage
        message={
          auth.verifyError ||
          "The AKTO server could not verify this session. Check the deployment and try again."
        }
        onRetry={() => void auth.verifyAccess()}
        onSignOut={() => void auth.signOut()}
      />
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireOwner />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<ChatView />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
