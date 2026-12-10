import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

/**
 * Update checks against the signed manifest on GitHub Releases. Checked quietly
 * shortly after launch and every 6 hours; installing always waits for a click.
 */

const FIRST_CHECK_MS = 15_000;
const EVERY_MS = 6 * 60 * 60_000;

type State =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "current" }
  | { phase: "available"; update: Update }
  | { phase: "installing"; update: Update; percent: number | null }
  | { phase: "error"; message: string };

interface Ctx {
  state: State;
  /** Check now; `manual` surfaces "up to date" and errors instead of staying quiet. */
  checkNow: (manual?: boolean) => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
}

const UpdateContext = createContext<Ctx | null>(null);

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const busy = useRef(false);

  const checkNow = useCallback(async (manual = false) => {
    if (busy.current) return;
    busy.current = true;
    if (manual) setState({ phase: "checking" });
    try {
      const update = await check();
      if (update) setState({ phase: "available", update });
      else if (manual) setState({ phase: "current" });
    } catch (e) {
      // Quiet when automatic (e.g. offline, or a dev build with no release yet).
      if (manual) setState({ phase: "error", message: String(e) });
      else if (import.meta.env.DEV) console.debug("[anvil] update check failed", e);
    } finally {
      busy.current = false;
    }
  }, []);

  const install = useCallback(async () => {
    if (state.phase !== "available") return;
    const { update } = state;
    let total = 0;
    let got = 0;
    setState({ phase: "installing", update, percent: null });
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        if (ev.event === "Progress") {
          got += ev.data.chunkLength;
          setState({ phase: "installing", update, percent: total ? Math.round((got / total) * 100) : null });
        }
      });
      await relaunch();
    } catch (e) {
      setState({ phase: "error", message: String(e) });
    }
  }, [state]);

  useEffect(() => {
    const first = setTimeout(() => void checkNow(), FIRST_CHECK_MS);
    const every = setInterval(() => void checkNow(), EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [checkNow]);

  const dismiss = useCallback(() => setState({ phase: "idle" }), []);
  const value = useMemo(() => ({ state, checkNow, install, dismiss }), [state, checkNow, install, dismiss]);
  return <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>;
}

export function useUpdates() {
  const ctx = useContext(UpdateContext);
  if (!ctx) throw new Error("useUpdates must be used inside UpdateProvider");
  return ctx;
}

/** Banner across the top of the window when there's something to say about updates. */
export function UpdateBanner() {
  const { state, install, dismiss } = useUpdates();
  if (state.phase === "idle" || state.phase === "checking") return null;
  const box = "flex items-center gap-3 border-b px-4 py-2 text-sm";
  if (state.phase === "current")
    return (
      <div className={`${box} border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40`}>
        <span className="flex-1">Anvil is up to date.</span>
        <button className="text-xs underline" onClick={dismiss}>
          OK
        </button>
      </div>
    );
  if (state.phase === "error")
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40`}>
        <span className="flex-1 truncate">Update failed: {state.message}</span>
        <button className="text-xs underline" onClick={dismiss}>
          Dismiss
        </button>
      </div>
    );
  return (
    <div className={`${box} border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40`}>
      <span className="flex-1">
        Anvil {state.update.version} is available
        {state.update.body ? <span className="text-zinc-500"> · {state.update.body.split("\n")[0]}</span> : null}
      </span>
      {state.phase === "installing" ? (
        <span className="text-xs text-zinc-500">
          Installing{state.percent != null ? ` ${state.percent}%` : "…"} Anvil will restart.
        </span>
      ) : (
        <>
          <button className="text-xs underline" onClick={dismiss}>
            Later
          </button>
          <button
            className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white dark:bg-white dark:text-zinc-900"
            onClick={() => void install()}
          >
            Install and restart
          </button>
        </>
      )}
    </div>
  );
}
