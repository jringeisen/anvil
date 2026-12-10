import { useCallback, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ACCOUNT_COLORS, Button, ErrorBox, Field, Input, Modal } from "../components/ui";
import { TerminalProvider, useTerminals } from "../terminal/sessions";
import { TerminalDock } from "../terminal/TerminalDock";
import { ActivityProvider } from "../components/useActionTracker";
import { DeployWatcherProvider, useDeployWatcher, useNotificationPermission } from "../components/DeployWatcher";
import { UpdateBanner, UpdateProvider, useUpdates } from "../lib/updates";
import { useTrayMenu } from "../lib/tray";
import { CommandPalette } from "../components/CommandPalette";

export function useAccounts() {
  return useQuery({ queryKey: ["accounts"], queryFn: api.listAccounts, staleTime: Infinity });
}

export function useCurrentAccount() {
  const { accountId } = useParams();
  const { data } = useAccounts();
  return data?.find((a) => a.id === Number(accountId));
}

export function Layout() {
  return (
    <TerminalProvider>
      <ActivityProvider>
        <DeployWatcherProvider>
          <UpdateProvider>
            <Shell />
          </UpdateProvider>
        </DeployWatcherProvider>
      </ActivityProvider>
    </TerminalProvider>
  );
}

function Shell() {
  const { data: accounts = [] } = useAccounts();
  const { sessions } = useTerminals();
  const onTerminals = useLocation().pathname === "/terminals";
  const current = useCurrentAccount();
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  useNotificationPermission();
  const navigate = useNavigate();
  const { active } = useDeployWatcher();
  const updates = useUpdates();
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const openSearch = useCallback(() => setSearching(true), []);
  const { checkNow } = updates;
  const checkUpdates = useCallback(() => void checkNow(true), [checkNow]);
  useTrayMenu({ accounts, deploys: active, navigate, onSearch: openSearch, onCheckUpdates: checkUpdates });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !onTerminals) {
        e.preventDefault();
        setSearching((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onTerminals]);

  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="px-2 pt-3">
          <button
            onClick={() => setSearching(true)}
            className="flex w-full items-center justify-between rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-sm text-zinc-500 hover:text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:text-zinc-200"
          >
            <span>Search…</span>
            <kbd className="font-sans text-xs">⌘K</kbd>
          </button>
        </div>
        <div className="px-4 pt-4 pb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Clients</div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          {accounts.map((a) => (
            <NavLink
              key={a.id}
              to={`/accounts/${a.id}`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                  isActive || current?.id === a.id
                    ? "bg-white font-medium shadow-sm dark:bg-zinc-800"
                    : "hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
                }`
              }
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
              <span className="truncate">{a.label}</span>
            </NavLink>
          ))}
          {accounts.length === 0 && <p className="px-2 py-1 text-sm text-zinc-500">No clients yet.</p>}
        </nav>
        {sessions.length > 0 && (
          <div className="px-2 pb-1">
            <NavLink
              to="/terminals"
              className={({ isActive }) =>
                `flex items-center justify-between rounded-md px-2 py-1.5 text-sm ${
                  isActive ? "bg-white font-medium shadow-sm dark:bg-zinc-800" : "hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
                }`
              }
            >
              <span>Terminals</span>
              <span className="rounded-full bg-zinc-200 px-1.5 text-xs dark:bg-zinc-700">{sessions.length}</span>
            </NavLink>
          </div>
        )}
        <div className="border-t border-zinc-200 p-2 dark:border-zinc-800">
          <Button variant="ghost" className="w-full justify-center" onClick={() => setAdding(true)}>
            + Add client
          </Button>
          <div className="mt-1 flex items-center justify-between px-2 text-[11px] text-zinc-500">
            <span>Anvil {version}</span>
            <button
              className="hover:text-zinc-800 disabled:opacity-50 dark:hover:text-zinc-200"
              disabled={updates.state.phase === "checking" || updates.state.phase === "installing"}
              onClick={checkUpdates}
            >
              {updates.state.phase === "checking" ? "Checking…" : "Check for updates"}
            </button>
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {/* The client colour stays visible so it is always clear whose infrastructure is on screen. */}
        <div className="h-1 shrink-0" style={{ background: current?.color ?? "transparent" }} />
        <UpdateBanner />
        <div className={`flex-1 overflow-y-auto ${onTerminals ? "hidden" : ""}`}>
          <Outlet />
        </div>
        {/* Always mounted so SSH sessions survive navigation. */}
        <div className={onTerminals ? "min-h-0 flex-1" : "hidden"}>
          <TerminalDock visible={onTerminals} />
        </div>
      </main>

      {adding && <AddAccountModal onClose={() => setAdding(false)} />}
      {searching && <CommandPalette onClose={() => setSearching(false)} />}
    </div>
  );
}

function AddAccountModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [label, setLabel] = useState("");
  const [token, setToken] = useState("");
  const [color, setColor] = useState(ACCOUNT_COLORS[3]);

  const add = useMutation({
    mutationFn: () => api.addAccount(label, color, token),
    onSuccess: (account) => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      onClose();
      navigate(`/accounts/${account.id}`);
    },
  });

  return (
    <Modal title="Add a client account" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <Field label="Client name">
          <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Acme Inc." />
        </Field>
        <Field
          label="Forge API token"
          hint={
            <>
              Needs at least <code>organization:view</code> and <code>server:view</code>, plus <code>user:view</code> to
              show the account owner. Add <code>site:manage-deploys</code>, <code>site:manage-environment</code>,{" "}
              <code>server:manage-services</code>, <code>server:create-keys</code> and <code>recipe:view</code> to deploy,
              edit .env, restart services, use SSH and run updates. The token is stored in your macOS Keychain.
            </>
          }
        >
          <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Colour">
          <div className="flex gap-2">
            {ACCOUNT_COLORS.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                className={`size-6 rounded-full ring-offset-2 dark:ring-offset-zinc-900 ${color === c ? "ring-2 ring-zinc-500" : ""}`}
                style={{ background: c }}
                aria-label={c}
              />
            ))}
          </div>
        </Field>
        <ErrorBox error={add.error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={add.isPending || !label.trim() || !token.trim()}>
            {add.isPending ? "Verifying…" : "Add client"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
