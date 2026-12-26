import { useEffect, useMemo, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { usePreferences } from "../../hooks/queries";
import { AppBackground } from "./AppBackground";
import { Sidebar } from "./Sidebar";
import { ShellContext } from "./ShellContext";

const SIDEBAR_KEY = "akto:sidebar-collapsed";

export function AppShell() {
  const location = useLocation();
  const preferences = usePreferences();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "1";
    } catch {
      return false;
    }
  });

  const value = useMemo(
    () => ({
      openSidebar: () => setMobileOpen(true),
      closeSidebar: () => setMobileOpen(false),
      sidebarCollapsed: collapsed,
    }),
    [collapsed],
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage may be unavailable in strict privacy modes.
    }
  }, [collapsed]);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.data?.theme ?? "dark";
  }, [preferences.data?.theme]);

  const backgroundStyle = preferences.data?.backgroundStyle ?? "graphite";
  const backgroundVersion = preferences.data?.backgroundVersion ?? null;
  const hasBackdrop = backgroundStyle !== "graphite";

  useEffect(() => {
    if (hasBackdrop) {
      document.documentElement.dataset.background = backgroundStyle;
    } else {
      delete document.documentElement.dataset.background;
    }
  }, [backgroundStyle, hasBackdrop]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  return (
    <ShellContext.Provider value={value}>
      <div className="relative flex h-[100dvh] overflow-hidden bg-ink-950">
        <AppBackground
          style={backgroundStyle}
          version={backgroundVersion}
          enabled={hasBackdrop}
        />

        <div className="relative z-10 hidden shrink-0 md:block">
          <Sidebar
            collapsed={collapsed}
            mobile={false}
            onClose={() => undefined}
            onToggleCollapse={() => setCollapsed((current) => !current)}
          />
        </div>

        {mobileOpen ? (
          <div className="fixed inset-0 z-[70] md:hidden">
            <div
              className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
              role="presentation"
            />
            <div className="relative h-full w-[286px] max-w-[86vw] animate-drawer-in">
              <Sidebar
                collapsed={false}
                mobile
                onClose={() => setMobileOpen(false)}
                onToggleCollapse={() => setCollapsed((current) => !current)}
              />
            </div>
          </div>
        ) : null}

        <main className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
          <Outlet />
        </main>
      </div>
    </ShellContext.Provider>
  );
}
