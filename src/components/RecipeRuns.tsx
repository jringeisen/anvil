import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, commandInProgress, type RecipeRun } from "../lib/api";
import { ErrorBox, Loading, StatusPill, duration, formatDate } from "./ui";

const POLL_MS = 4000;
export const REBOOT_MARKER = "ANVIL_REBOOT_REQUIRED";

export const recipeRunsKey = (accountId: number, org: string, recipeId: string) => ["recipe-runs", accountId, org, recipeId];

/**
 * Recent runs of one recipe, with output. Polls only while a run is in progress.
 * `serverNames` maps server ids to names; `onlyServer` limits the list to one server.
 */
export function RecipeRuns({
  accountId,
  org,
  recipeId,
  serverNames,
  onlyServer,
  renderExtra,
  watchUntil,
}: {
  /** Keep polling until this time (ms) even if nothing is running yet: a just-started run appears with a delay. */
  watchUntil?: number;
  accountId: number;
  org: string;
  recipeId: string;
  serverNames?: Record<string, string>;
  onlyServer?: string;
  renderExtra?: (run: RecipeRun) => React.ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const runs = useQuery({
    queryKey: recipeRunsKey(accountId, org, recipeId),
    queryFn: () => api.recipeRuns(accountId, org, recipeId),
    refetchInterval: (q) =>
      q.state.data?.some((r) => commandInProgress(r.attributes.status)) || (watchUntil ?? 0) > Date.now() ? POLL_MS : false,
  });

  const list = [...(runs.data ?? [])]
    .filter((r) => !onlyServer || String(r.attributes.server_id) === onlyServer)
    // Newest first. Ids increase over time; queued runs have no started_at yet.
    .sort((a, b) => Number(b.id) - Number(a.id));
  const shown = list.find((r) => r.id === selected) ?? list[0];

  if (runs.isLoading) return <Loading label="Loading runs…" />;
  return (
    <div className="space-y-2">
      <ErrorBox error={runs.error} />
      {list.length === 0 ? (
        <p className="text-sm text-zinc-500">No runs yet.</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
          <ul className="max-h-[50vh] divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
            {list.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setSelected(r.id)}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800 ${
                    r.id === shown?.id ? "bg-zinc-100 dark:bg-zinc-800" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {serverNames?.[String(r.attributes.server_id)] ?? `Server ${r.attributes.server_id}`}
                    </span>
                    <StatusPill status={r.attributes.status} />
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    {formatDate(r.attributes.started_at)}
                    {duration(r.attributes.started_at, r.attributes.finished_at) && (
                      <span> · {duration(r.attributes.started_at, r.attributes.finished_at)}</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {shown && (
            <div className="min-w-0 space-y-2">
              {renderExtra?.(shown)}
              <pre className="max-h-[50vh] min-h-32 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-100">
                {shown.attributes.output || (commandInProgress(shown.attributes.status) ? "Running…" : "(no output)")}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
