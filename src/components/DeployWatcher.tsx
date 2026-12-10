import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { useNavigate } from "react-router";
import { api, deploymentInProgress, type Deployment, type SiteRef } from "../lib/api";
import { siteKey } from "../routes/site/context";

/**
 * Follows deploys to completion app-wide, so you hear about them after leaving
 * the site: an in-app toast always, and a macOS notification when Anvil isn't
 * the frontmost app. Polling shares the Deployments screen's query cache, so a
 * deploy you're also watching on screen doesn't cost extra requests.
 */

const POLL_MS = 5000;
const MAX_WATCH_MS = 45 * 60_000;
const TOAST_MS = 8000;

export interface DeployTarget {
  ref: SiteRef;
  site: string;
  account: { label: string; color: string };
  /** The deployment Forge created, when the deploy response included it. */
  deploymentId?: string;
}

interface Toast {
  id: number;
  ok: boolean;
  title: string;
  body: string;
  color: string;
  href: string;
}

/** Final states, mapped to whether the deploy succeeded. */
export function outcome(status?: string | null): "ok" | "failed" | null {
  if (!status || deploymentInProgress(status)) return null;
  return status === "finished" ? "ok" : "failed";
}

/**
 * Which deployment to follow: the one Forge returned, else the newest that
 * wasn't there before the deploy was triggered.
 */
export function pickDeployment(list: Deployment[], deploymentId: string | undefined, before: Set<string>) {
  if (deploymentId) return list.find((d) => d.id === deploymentId);
  return list.find((d) => !before.has(d.id));
}

/** A deploy being followed right now, for the menu bar. */
export interface ActiveDeploy {
  key: string;
  site: string;
  account: { label: string; color: string };
  href: string;
}

const Ctx = createContext<{
  watch: (t: DeployTarget, before: Set<string>) => void;
  active: ActiveDeploy[];
} | null>(null);

export function DeployWatcherProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [active, setActive] = useState<ActiveDeploy[]>([]);
  const watching = useRef(new Set<string>());
  const nextId = useRef(1);

  const announce = useCallback(async (t: Omit<Toast, "id">) => {
    const id = nextId.current++;
    setToasts((ts) => [...ts, { ...t, id }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), TOAST_MS);
    if (document.hasFocus()) return;
    try {
      let granted = await isPermissionGranted();
      if (!granted) granted = (await requestPermission()) === "granted";
      if (granted) sendNotification({ title: t.title, body: t.body });
    } catch (e) {
      if (import.meta.env.DEV) console.debug("[anvil] notification failed", e);
    }
  }, []);

  const watch = useCallback(
    (t: DeployTarget, before: Set<string>) => {
      const key = `${t.ref.accountId}:${t.ref.org}:${t.ref.serverId}:${t.ref.siteId}`;
      if (watching.current.has(key)) return;
      watching.current.add(key);
      const started = Date.now();
      const href = `/accounts/${t.ref.accountId}/orgs/${t.ref.org}/servers/${t.ref.serverId}/sites/${t.ref.siteId}/deployments`;
      setActive((a) => [...a, { key, site: t.site, account: t.account, href }]);

      void (async () => {
        try {
          while (Date.now() - started < MAX_WATCH_MS) {
            await new Promise((r) => setTimeout(r, POLL_MS));
            let list: Deployment[];
            try {
              list = await qc.fetchQuery({
                queryKey: siteKey(t.ref, "deployments"),
                queryFn: () => api.listDeployments(t.ref),
                staleTime: POLL_MS - 1000,
              });
            } catch {
              continue; // transient (rate limit, network): keep going until the deadline
            }
            const d = pickDeployment(list, t.deploymentId, before);
            const result = outcome(d?.attributes.status);
            if (!d || !result) continue;
            qc.invalidateQueries({ queryKey: siteKey(t.ref) });
            const commit = d.attributes.commit?.message?.split("\n")[0];
            await announce({
              ok: result === "ok",
              title: result === "ok" ? `Deployed ${t.site}` : `Deploy failed: ${t.site}`,
              body: [t.account.label, commit].filter(Boolean).join(" · "),
              color: t.account.color,
              href,
            });
            return;
          }
        } finally {
          watching.current.delete(key);
          setActive((a) => a.filter((x) => x.key !== key));
        }
      })();
    },
    [qc, announce],
  );

  return (
    <Ctx.Provider value={{ watch, active }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              navigate(t.href);
              setToasts((ts) => ts.filter((x) => x.id !== t.id));
            }}
            className="pointer-events-auto flex items-start gap-2 rounded-lg border border-zinc-200 bg-white p-3 text-left shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
          >
            <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
            <span className="min-w-0">
              <span className={`block text-sm font-medium ${t.ok ? "" : "text-red-600"}`}>
                {t.ok ? "✓ " : "✗ "}
                {t.title}
              </span>
              <span className="block truncate text-xs text-zinc-500">{t.body}</span>
            </span>
          </button>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useDeployWatcher() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useDeployWatcher must be used inside DeployWatcherProvider");
  return ctx;
}

/** Ask for notification permission once, early, rather than mid-deploy. */
export function useNotificationPermission() {
  useEffect(() => {
    isPermissionGranted()
      .then((g) => (g ? undefined : requestPermission()))
      .catch(() => {});
  }, []);
}
