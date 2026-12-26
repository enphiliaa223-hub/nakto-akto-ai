import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ChevronRight,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import type { Conversation } from "../../../shared/types";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import {
  useConversationList,
  useDeleteConversation,
  usePreferences,
  useRenameConversation,
  type ConversationListItem,
} from "../../hooks/queries";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { friendlyError } from "../../lib/errors";
import { groupLabel } from "../../lib/models";
import { AktoLogo, AktoMark } from "../ui/AktoLogo";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Modal } from "../ui/Modal";
import { Spinner } from "../ui/Loading";

function searchHighlight(text: string, query: string) {
  if (!query.trim()) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "ig"));
  return parts.map((part, index) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={index} className="rounded-sm bg-azure-500/20 px-0.5 text-azure-200">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

interface ContextMenuState {
  conversation: Conversation;
  x: number;
  y: number;
}

function ConversationContextMenu({
  menu,
  onClose,
  onRename,
  onDelete,
}: {
  menu: ContextMenuState | null;
  onClose: () => void;
  onRename: (conversation: Conversation) => void;
  onDelete: (conversation: Conversation) => void;
}) {
  useEffect(() => {
    if (!menu) return;
    const close = () => onClose();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  return createPortal(
    <div className="fixed inset-0 z-[75]" onMouseDown={onClose} role="presentation">
      <div
        className="absolute w-[188px] animate-scale-in overflow-hidden rounded-lg border border-white/[0.1] bg-ink-800 p-1 shadow-panel"
        style={{
          left: Math.max(8, Math.min(menu.x, window.innerWidth - 200)),
          top: Math.max(8, Math.min(menu.y, window.innerHeight - 104)),
        }}
        onMouseDown={(event) => event.stopPropagation()}
        role="menu"
      >
        <button
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[11.5px] text-mist-200 transition-colors hover:bg-white/[0.055]"
          onClick={() => onRename(menu.conversation)}
        >
          <Pencil size={13} className="text-mist-500" />
          Rename
        </button>
        <button
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[11.5px] text-red-300 transition-colors hover:bg-red-500/[0.08]"
          onClick={() => onDelete(menu.conversation)}
        >
          <Trash2 size={13} />
          Delete conversation
        </button>
      </div>
    </div>,
    document.body,
  );
}

function ConversationRow({
  conversation,
  active,
  query,
  onSelect,
  onMenu,
  onRename,
  mobile,
}: {
  conversation: ConversationListItem;
  active: boolean;
  query: string;
  onSelect: () => void;
  onMenu: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onRename: () => void;
  mobile: boolean;
}) {
  const snippet = "snippet" in conversation ? conversation.snippet : null;
  return (
    <div
      className={clsx(
        "group relative flex items-center rounded-md transition-colors",
        active
          ? "bg-white/[0.065] text-mist-100"
          : "text-mist-300 hover:bg-white/[0.035] hover:text-mist-100",
      )}
    >
      {active ? (
        <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-r bg-azure-500" />
      ) : null}
      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={onRename}
        className="min-w-0 flex-1 py-2 pl-3 pr-1 text-left"
        title={conversation.title}
      >
        <span className="block truncate text-[11.5px] font-medium leading-[1.45]">
          {query ? searchHighlight(conversation.title, query) : conversation.title}
        </span>
        {snippet ? (
          <span className="mt-0.5 line-clamp-2 block text-[10px] leading-[1.45] text-mist-500">
            {searchHighlight(snippet.replace(/\s+/g, " "), query)}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        onClick={onMenu}
        className={clsx(
          "mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-mist-500 transition-colors hover:bg-white/[0.07] hover:text-mist-200",
          mobile
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
        )}
        aria-label={`Actions for ${conversation.title}`}
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}

export function Sidebar({
  collapsed,
  mobile,
  onClose,
  onToggleCollapse,
}: {
  collapsed: boolean;
  mobile: boolean;
  onClose: () => void;
  onToggleCollapse: () => void;
}) {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const conversations = useConversationList(debouncedSearch);
  const preferences = usePreferences();
  const renameMutation = useRenameConversation();
  const deleteMutation = useDeleteConversation();

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const activeId = location.pathname === "/" ? searchParams.get("c") : null;
  const isSettings = location.pathname.startsWith("/settings");
  const isCollapsed = collapsed && !mobile;

  const flat = useMemo(
    () => conversations.data?.pages.flat() ?? [],
    [conversations.data],
  );

  const groups = useMemo(() => {
    if (debouncedSearch.trim()) return [];
    const map = new Map<string, ConversationListItem[]>();
    for (const conversation of flat) {
      const label = groupLabel(conversation.updatedAt);
      const list = map.get(label) ?? [];
      list.push(conversation);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [flat, debouncedSearch]);

  useEffect(() => {
    if (mobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobile]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [accountOpen]);

  const goToConversation = (id: string) => {
    setSearch("");
    if (location.pathname === "/") {
      setSearchParams({ c: id });
    } else {
      navigate(`/?c=${id}`);
    }
    onClose();
  };

  const startNewChat = () => {
    setSearch("");
    navigate("/");
    window.dispatchEvent(new CustomEvent("akto:new-chat"));
    onClose();
  };

  const openMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    conversation: Conversation,
  ) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({
      conversation,
      x: rect.right - 188,
      y: rect.bottom + 4,
    });
  };

  const beginRename = (conversation: Conversation) => {
    setMenu(null);
    setRenameTarget(conversation);
    setRenameValue(conversation.title);
  };

  const beginDelete = (conversation: Conversation) => {
    setMenu(null);
    setDeleteTarget(conversation);
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    try {
      await renameMutation.mutateAsync({
        id: renameTarget.id,
        title: renameValue,
      });
      toast.success("Conversation renamed");
      setRenameTarget(null);
    } catch (error) {
      toast.error("Could not rename conversation", friendlyError(error));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      if (activeId === deleteTarget.id) {
        navigate("/");
        window.dispatchEvent(new CustomEvent("akto:new-chat"));
      }
      toast.success("Conversation deleted");
      setDeleteTarget(null);
    } catch (error) {
      toast.error("Could not delete conversation", friendlyError(error));
    }
  };

  const handleSignOut = async () => {
    setAccountOpen(false);
    await auth.signOut();
    navigate("/login", { replace: true });
  };

  const displayName = preferences.data?.displayName ?? auth.user?.displayName ?? "Owner";
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  if (isCollapsed) {
    return (
      <aside className="akto-chrome flex h-full w-[66px] flex-col items-center border-r border-white/[0.06] bg-[#070a10] py-3">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="mb-4 rounded-lg transition-transform hover:scale-[1.03]"
          title="Expand sidebar"
          aria-label="Expand sidebar"
        >
          <AktoMark size={30} />
        </button>

        <button
          type="button"
          onClick={startNewChat}
          className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-azure-500/20 bg-azure-500/[0.12] text-azure-300 transition-colors hover:bg-azure-500/[0.18]"
          aria-label="New chat"
          title="New chat"
        >
          <Plus size={17} />
        </button>

        <button
          type="button"
          onClick={() => {
            onToggleCollapse();
            window.setTimeout(() => searchRef.current?.focus(), 120);
          }}
          className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg text-mist-500 transition-colors hover:bg-white/[0.05] hover:text-mist-200"
          aria-label="Search conversations"
          title="Search conversations"
        >
          <Search size={16} />
        </button>

        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-2">
          {flat.slice(0, 12).map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              onClick={() => goToConversation(conversation.id)}
              className={clsx(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold uppercase transition-colors",
                activeId === conversation.id
                  ? "border-azure-500/25 bg-azure-500/[0.12] text-azure-200"
                  : "border-transparent text-mist-500 hover:border-white/[0.07] hover:bg-white/[0.04] hover:text-mist-200",
              )}
              title={conversation.title}
              aria-label={conversation.title}
            >
              {conversation.title.slice(0, 1)}
            </button>
          ))}
        </div>

        <div className="mt-2 flex flex-col items-center gap-1.5">
          <Link
            to="/settings"
            className={clsx(
              "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
              isSettings
                ? "bg-white/[0.07] text-mist-100"
                : "text-mist-500 hover:bg-white/[0.05] hover:text-mist-200",
            )}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={16} />
          </Link>
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] text-[9.5px] font-bold text-mist-200"
            aria-label="Account menu"
            title={displayName}
            onClick={() => onToggleCollapse()}
          >
            {initials}
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={clsx(
        "akto-chrome flex h-full w-[280px] flex-col border-r border-white/[0.06] bg-[#070a10]",
        mobile && "shadow-panel",
      )}
      aria-label="Conversation navigation"
    >
      <div className="flex h-[60px] shrink-0 items-center justify-between px-3.5">
        <Link
          to="/"
          onClick={() => {
            startNewChat();
          }}
          className="rounded-md focus-ring"
          aria-label="AKTO AI home"
        >
          <AktoLogo markSize={29} />
        </Link>
        <div className="flex items-center gap-1">
          {mobile ? (
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close menu">
              <X size={17} />
            </button>
          ) : (
            <button
              type="button"
              className="icon-button h-8 w-8"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={startNewChat}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg border border-white/[0.1] bg-white/[0.045] px-3 text-[12px] font-medium text-mist-100 transition-all hover:border-white/[0.15] hover:bg-white/[0.07] active:translate-y-px"
        >
          <Plus size={15} className="text-azure-400" />
          New chat
          <span className="ml-auto rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-mist-500">
            New
          </span>
        </button>
      </div>

      <div className="px-3 pb-2">
        <div className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-500"
          />
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search conversations"
            className="h-8 w-full rounded-md border border-transparent bg-white/[0.028] pl-8 pr-8 text-[11.5px] text-mist-200 outline-none transition-colors placeholder:text-mist-500 hover:bg-white/[0.04] focus:border-white/[0.1] focus:bg-ink-900"
            aria-label="Search conversations and messages"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-mist-500 transition-colors hover:bg-white/[0.07] hover:text-mist-200"
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/[0.07] bg-white/[0.025] px-1 py-0.5 text-[8.5px] text-mist-600">
              /
            </span>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {conversations.isLoading ? (
          <div className="space-y-2 px-2 pt-2">
            {[0, 1, 2, 3, 4].map((item) => (
              <div key={item} className="flex items-center gap-2 py-1">
                <div className="h-3 w-3 shrink-0 rounded skeleton" />
                <div
                  className="h-2.5 rounded skeleton"
                  style={{ width: `${70 - item * 6}%` }}
                />
              </div>
            ))}
          </div>
        ) : conversations.isError ? (
          <div className="mx-2 mt-2 rounded-lg border border-red-400/10 bg-red-500/[0.03] p-3">
            <p className="text-[11px] font-medium text-red-300">History unavailable</p>
            <p className="mt-1 text-[10px] leading-relaxed text-mist-500">
              {friendlyError(conversations.error)}
            </p>
            <button
              type="button"
              className="mt-2 text-[10px] font-medium text-mist-300 underline decoration-white/20 underline-offset-2"
              onClick={() => void conversations.refetch()}
            >
              Try again
            </button>
          </div>
        ) : flat.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <div className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.02] text-mist-600">
              {search ? <Search size={15} /> : <MessageSquare size={15} />}
            </div>
            <p className="text-[11.5px] font-medium text-mist-300">
              {search ? "No matches" : "No conversations yet"}
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-mist-600">
              {search
                ? "Search covers titles and message content."
                : "Start a new chat and it will appear here."}
            </p>
          </div>
        ) : search ? (
          <div className="space-y-0.5 pt-1">
            <p className="px-2 pb-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-mist-600">
              Results
            </p>
            {flat.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                active={activeId === conversation.id}
                query={search}
                mobile={mobile}
                onSelect={() => goToConversation(conversation.id)}
                onMenu={(event) => openMenu(event, conversation)}
                onRename={() => beginRename(conversation)}
              />
            ))}
          </div>
        ) : (
          groups.map(([label, items]) => (
            <div key={label} className="mb-3">
              <p className="px-2 pb-1 pt-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-mist-600">
                {label}
              </p>
              <div className="space-y-0.5">
                {items.map((conversation) => (
                  <ConversationRow
                    key={conversation.id}
                    conversation={conversation}
                    active={activeId === conversation.id}
                    query=""
                    mobile={mobile}
                    onSelect={() => goToConversation(conversation.id)}
                    onMenu={(event) => openMenu(event, conversation)}
                    onRename={() => beginRename(conversation)}
                  />
                ))}
              </div>
            </div>
          ))
        )}

        {conversations.hasNextPage && !search ? (
          <button
            type="button"
            onClick={() => void conversations.fetchNextPage()}
            disabled={conversations.isFetchingNextPage}
            className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-md py-2 text-[10px] font-medium text-mist-500 transition-colors hover:bg-white/[0.03] hover:text-mist-300"
          >
            {conversations.isFetchingNextPage ? (
              <Spinner size={11} />
            ) : (
              <ChevronRight size={11} className="rotate-90" />
            )}
            Load older conversations
          </button>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-white/[0.055] p-2.5">
        <Link
          to="/settings"
          onClick={onClose}
          className={clsx(
            "mb-1 flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors",
            isSettings
              ? "bg-white/[0.06] text-mist-100"
              : "text-mist-400 hover:bg-white/[0.035] hover:text-mist-100",
          )}
        >
          <Settings size={15} className={isSettings ? "text-azure-300" : "text-mist-500"} />
          Settings
          <ChevronRight size={12} className="ml-auto text-mist-600" />
        </Link>

        <div className="relative" ref={accountRef}>
          <button
            type="button"
            onClick={() => setAccountOpen((current) => !current)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-gradient-to-br from-ink-600 to-ink-800 text-[9.5px] font-bold text-mist-100">
              {initials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11.5px] font-medium text-mist-200">
                {displayName}
              </span>
              <span className="block truncate text-[9.5px] text-mist-600">
                Password-only access
              </span>
            </span>
            <MoreHorizontal size={14} className="text-mist-500" />
          </button>

          {accountOpen ? (
            <div
              className="absolute bottom-[calc(100%+6px)] left-0 right-0 z-40 animate-scale-in overflow-hidden rounded-lg border border-white/[0.1] bg-ink-800 p-1 shadow-panel"
              role="menu"
            >
              <div className="border-b border-white/[0.06] px-2.5 py-2">
                <p className="truncate text-[11px] font-medium text-mist-200">
                  {displayName}
                </p>
                <p className="truncate text-[9.5px] text-mist-500">
                  Owner · encrypted credentials
                </p>
              </div>
              <Link
                to="/settings?tab=account"
                onClick={() => setAccountOpen(false)}
                className="mt-1 flex items-center gap-2 rounded-md px-2.5 py-2 text-[11.5px] text-mist-300 transition-colors hover:bg-white/[0.05] hover:text-mist-100"
                role="menuitem"
              >
                <UserRound size={13} className="text-mist-500" />
                Account
              </Link>
              <Link
                to="/settings"
                onClick={() => setAccountOpen(false)}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-[11.5px] text-mist-300 transition-colors hover:bg-white/[0.05] hover:text-mist-100"
                role="menuitem"
              >
                <Settings size={13} className="text-mist-500" />
                Settings
              </Link>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-[11.5px] text-mist-300 transition-colors hover:bg-red-500/[0.06] hover:text-red-300"
                role="menuitem"
              >
                <LogOut size={13} className="text-mist-500" />
                Sign out
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <ConversationContextMenu
        menu={menu}
        onClose={() => setMenu(null)}
        onRename={beginRename}
        onDelete={beginDelete}
      />

      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename conversation"
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rename-conversation-form"
              className="btn-primary"
              disabled={renameMutation.isPending || !renameValue.trim()}
            >
              {renameMutation.isPending ? <Spinner size={13} /> : null}
              Save title
            </button>
          </>
        }
      >
        <form
          id="rename-conversation-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitRename();
          }}
        >
          <label htmlFor="conversation-title" className="label">
            Title
          </label>
          <input
            id="conversation-title"
            className="field"
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            maxLength={200}
            data-autofocus
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete conversation?"
        description={`"${deleteTarget?.title ?? ""}" and all of its messages will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        busy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </aside>
  );
}
