import { createContext, useContext } from "react";

export interface ShellContextValue {
  openSidebar: () => void;
  closeSidebar: () => void;
  sidebarCollapsed: boolean;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const context = useContext(ShellContext);
  if (!context) throw new Error("useShell must be used inside AppShell.");
  return context;
}
