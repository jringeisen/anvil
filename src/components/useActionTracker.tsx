import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type ServerEvent } from "../lib/api";
import { Spinner } from "./ui";

/**
 * Forge answers service actions with 202 and runs them in the background. The
 * only completion signal is the server's event log. Observed behaviour
 * (2026-12-10): Forge writes one event, e.g. "Restarting Nginx", when it runs
 * the command on the server, typically within ~4s; the event is never updated
 * afterwards and has no output. So the new event appearing is treated as
 * completion. We snapshot event ids before the action to recognise the new one.
 * If no event appears within TIMEOUT_MS we say so rather than claiming success.
 *
 * Tracking lives in an app-level provider so it keeps running when you switch
 * tabs or screens, and the badge picks up where it left off when you return.
 */

export type Phase = "requesting" | "running" | "done" | "unconfirmed" | "error";

export interface Activity {
  phase: Phase;
  text: string;
  startedAt: number;
  fading?: boolean;
  /** The Forge event matched to this action, if any (handy when checking the heuristic). */
  event?: string;
  /** Dev builds: what tracking saw, for tuning the completion check. */
  debug?: unknown;
}

export interface TrackSpec {
  /** e.g. "Restarting Nginx" */
  verb: string;
  /** e.g. "Nginx restarted" */
  doneText: string;
  /** Lowercase words expected in Forge's event description, e.g. ["nginx"]. */
  keywords: string[];
  run: () => Promise<unknown>;
}

const POLL_MS = 3000; // one request per poll: ~20/min while an action is pending
const TIMEOUT_MS = 60_000;
const DONE_VISIBLE_MS = 2500;
const UNCONFIRMED_VISIBLE_MS = 8000;
const FADE_MS = 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The new event an action produced: one not in the baseline, preferring a description match. */
export function pickEvent(events: ServerEvent[], baseline: Set<string>, keywords: string[]) {
  const fresh = events.filter((e) => !baseline.has(e.id));
  return (
    fresh.find((e) => keywords.some((k) => (e.attributes.description ?? "").toLowerCase().includes(k))) ?? fresh[0]
  );
}

interface ServerScope {
  accountId: number;
  org: string;
  serverId: string;
}

interface Ctx {
  activities: Record<string, Activity>;
  track: (scope: ServerScope, key: string, spec: TrackSpec) => Promise<void>;
  dismiss: (key: string) => void;
}

const ActivityContext = createContext<Ctx | null>(null);

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [activities, setActivities] = useState<Record<string, Activity>>({});
  // Each run of a key gets a generation number, so timers and polls from an
  // earlier run can't overwrite or clear a newer one.
  const gens = useRef<Record<string, number>>({});

  const set = useCallback((key: string, a: Activity | null) => {
    setActivities((prev) => {
      const next = { ...prev };
      if (a) next[key] = a;
      else delete next[key];
      return next;
    });
  }, []);

  const track = useCallback(
    async ({ accountId, org, serverId }: ServerScope, key: string, spec: TrackSpec) => {
      const gen = (gens.current[key] = (gens.current[key] ?? 0) + 1);
      const current = () => gens.current[key] === gen;
      const update = (a: Activity | null) => {
        if (current()) set(key, a);
      };
      const fadeOut = (a: Activity, visibleMs: number) => {
        update(a);
        setTimeout(() => update({ ...a, fading: true }), visibleMs);
        setTimeout(() => update(null), visibleMs + FADE_MS);
      };
      const startedAt = Date.now();
      update({ phase: "requesting", text: `${spec.verb}…`, startedAt });

      // Snapshot existing events so the new one can be recognised. Without the
      // events scope we can still run the action, just not confirm it.
      let baseline: Set<string> | null = null;
      try {
        baseline = new Set((await api.serverEvents(accountId, org, serverId)).map((e) => e.id));
      } catch (e) {
        if (import.meta.env.DEV) console.debug("[anvil] could not read server events", e);
      }

      try {
        await spec.run();
      } catch (e) {
        update({ phase: "error", text: String(e), startedAt });
        throw e;
      }
      update({ phase: "running", text: `${spec.verb}…`, startedAt });

      // Dev builds keep a trail of what tracking saw, copyable from the badge.
      const trail: unknown[] = [];
      const note = (what: string, data: unknown) => {
        if (import.meta.env.DEV) trail.push({ at: new Date().toISOString(), what, data });
      };
      note("baseline event ids", baseline ? [...baseline] : "could not read events");

      void (async () => {
        const deadline = startedAt + TIMEOUT_MS;
        while (baseline && Date.now() < deadline && current()) {
          await sleep(POLL_MS);
          try {
            const events = await api.serverEvents(accountId, org, serverId);
            if (import.meta.env.DEV) console.debug("[anvil] events while tracking", spec.verb, events);
            note("events", events.slice(0, 5));
            const ev = pickEvent(events, baseline, spec.keywords);
            if (!ev) continue;
            // Forge logged that it ran the command on the server: that's the completion signal.
            fadeOut({ phase: "done", text: spec.doneText, startedAt, event: ev.attributes.description }, DONE_VISIBLE_MS);
            return;
          } catch (e) {
            // Transient failure (e.g. rate limit): keep trying until the deadline.
            if (import.meta.env.DEV) console.debug("[anvil] tracking poll failed", e);
            note("poll failed", String(e));
          }
        }
        if (!current()) return;
        fadeOut(
          {
            phase: "unconfirmed",
            text: `${spec.verb.replace(/ing\b/, "")} requested; Forge didn't confirm completion`,
            startedAt,
            debug: import.meta.env.DEV ? { action: spec.verb, keywords: spec.keywords, trail } : undefined,
          },
          // In dev, leave it up so the details can be copied.
          import.meta.env.DEV ? 120_000 : UNCONFIRMED_VISIBLE_MS,
        );
      })();
    },
    [set],
  );

  const dismiss = useCallback(
    (key: string) => {
      gens.current[key] = (gens.current[key] ?? 0) + 1;
      set(key, null);
    },
    [set],
  );

  const value = useMemo(() => ({ activities, track, dismiss }), [activities, track, dismiss]);
  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

/** Activity tracking scoped to one server; keys are per service (e.g. "Nginx", "power"). */
export function useActionTracker(accountId: number | undefined, org: string, serverId: string) {
  const ctx = useContext(ActivityContext);
  if (!ctx) throw new Error("useActionTracker must be used inside ActivityProvider");
  const prefix = `${accountId}:${org}:${serverId}:`;
  const scoped = (key: string) => prefix + key;

  return {
    activity: (key: string) => ctx.activities[scoped(key)],
    track: async (key: string, spec: TrackSpec) => {
      if (accountId == null) return;
      await ctx.track({ accountId, org, serverId }, scoped(key), spec);
    },
    busy: (key: string) => {
      const p = ctx.activities[scoped(key)]?.phase;
      return p === "requesting" || p === "running";
    },
    dismiss: (key: string) => ctx.dismiss(scoped(key)),
  };
}

/** Seconds since `since`, re-rendering every second while `active`. */
function useElapsed(since: number, active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return Math.max(0, Math.round((now - since) / 1000));
}

/** Inline status: spinner and elapsed time while running, a check when complete, then fades out. */
export function ActivityBadge({ activity, onDismiss }: { activity?: Activity; onDismiss?: () => void }) {
  const running = activity?.phase === "requesting" || activity?.phase === "running";
  const elapsed = useElapsed(activity?.startedAt ?? 0, running);
  if (!activity) return null;
  const tone = {
    requesting: "text-amber-700 dark:text-amber-400",
    running: "text-amber-700 dark:text-amber-400",
    done: "text-emerald-700 dark:text-emerald-400",
    unconfirmed: "text-zinc-500",
    error: "text-red-600",
  }[activity.phase];
  return (
    <span
      title={activity.event ? `Forge event: ${activity.event}` : undefined}
      className={`inline-flex items-center gap-1.5 text-xs transition-opacity duration-1000 ${tone} ${
        activity.fading ? "opacity-0" : "opacity-100"
      }`}
    >
      {running && <Spinner />}
      {activity.phase === "done" && <span aria-hidden>✓</span>}
      <span className="max-w-72 truncate">{activity.phase === "done" ? `${activity.text} · complete` : activity.text}</span>
      {running && <span className="tabular-nums opacity-70">{elapsed}s</span>}
      {activity.debug !== undefined && <CopyDebug data={activity.debug} />}
      {(activity.phase === "error" || activity.phase === "unconfirmed") && onDismiss && (
        <button className="ml-1 opacity-60 hover:opacity-100" onClick={onDismiss} aria-label="Dismiss">
          ×
        </button>
      )}
    </span>
  );
}

function CopyDebug({ data }: { data: unknown }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="ml-1 underline decoration-dotted hover:opacity-100"
      onClick={() => {
        void navigator.clipboard.writeText(JSON.stringify(data, null, 2)).then(() => setCopied(true));
      }}
    >
      {copied ? "Copied" : "Copy details"}
    </button>
  );
}
