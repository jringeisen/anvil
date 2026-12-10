import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, deploymentInProgress, type Deployment } from "../../lib/api";
import { siteKey, useSite } from "./context";
import { ConfirmModal } from "../../components/ConfirmModal";
import { Button, ErrorBox, Loading, StatusPill, duration, formatDate } from "../../components/ui";
import { useDeployWatcher } from "../../components/DeployWatcher";

// Polling budget: Forge allows 60 requests/minute. While a deploy runs we poll
// the list and the open log every 4s (~30/min); nothing is polled otherwise.
const POLL_MS = 4000;

export function Deployments() {
  const { ref, target, site, account } = useSite();
  const qc = useQueryClient();
  const watcher = useDeployWatcher();
  const [confirming, setConfirming] = useState<"deploy" | "reset" | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const deployments = useQuery({
    queryKey: siteKey(ref, "deployments"),
    queryFn: () => api.listDeployments(ref!),
    enabled: !!ref,
    refetchInterval: (q) =>
      (q.state.data as Deployment[] | undefined)?.some((d) => deploymentInProgress(d.attributes.status))
        ? POLL_MS
        : false,
  });

  const anyRunning = deployments.data?.some((d) => deploymentInProgress(d.attributes.status));
  const siteDeploying = site.data?.attributes.status === "deploying";

  // When a run finishes, refresh the site header too.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !anyRunning) qc.invalidateQueries({ queryKey: siteKey(ref) });
    wasRunning.current = !!anyRunning;
  }, [anyRunning, qc, ref]);

  const deploy = useMutation({
    mutationFn: async () => {
      // Snapshot existing deployments so the watcher can recognise the new one
      // (only trusted if the list had loaded).
      const before = deployments.data ? new Set(deployments.data.map((d) => d.id)) : null;
      return { res: await api.deploySite(ref!), before };
    },
    onSuccess: ({ res, before }) => {
      setConfirming(null);
      const raw = (res as { data?: { id?: string | number } } | null)?.data?.id;
      const id = raw == null ? undefined : String(raw);
      if (id) setSelected(id);
      if (ref && account && (id || before)) {
        watcher.watch(
          { ref, site: site.data?.attributes.name ?? ref.siteId, account, deploymentId: id },
          before ?? new Set(),
        );
      }
      qc.invalidateQueries({ queryKey: siteKey(ref, "deployments") });
    },
  });

  const reset = useMutation({
    mutationFn: () => api.resetDeploymentStatus(ref!),
    onSuccess: () => {
      setConfirming(null);
      qc.invalidateQueries({ queryKey: siteKey(ref) });
    },
  });

  if (!ref || !target) return <Loading />;
  const shown = selected ?? deployments.data?.[0]?.id ?? null;
  const shownDeployment = deployments.data?.find((d) => d.id === shown);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button onClick={() => setConfirming("deploy")} disabled={anyRunning || deploy.isPending}>
          {anyRunning ? "Deploying…" : "Deploy now"}
        </Button>
        <Button variant="ghost" disabled={deployments.isFetching} onClick={() => deployments.refetch()}>
          Refresh
        </Button>
        {(siteDeploying || anyRunning) && (
          <Button variant="ghost" className="ml-auto text-amber-700" onClick={() => setConfirming("reset")}>
            Reset stuck deploy status…
          </Button>
        )}
      </div>

      <ErrorBox error={deployments.error} />
      {deployments.isLoading && <Loading label="Loading deployments…" />}

      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
        <ul className="max-h-[65vh] divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {deployments.data?.map((d) => {
            const c = d.attributes.commit;
            return (
              <li key={d.id}>
                <button
                  onClick={() => setSelected(d.id)}
                  className={`block w-full px-3 py-2.5 text-left text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800 ${
                    d.id === shown ? "bg-zinc-100 dark:bg-zinc-800" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {c?.message?.split("\n")[0] || d.attributes.type || "Deployment"}
                    </span>
                    <StatusPill status={d.attributes.status} />
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    {c?.hash && <span className="font-mono">{c.hash.slice(0, 7)} · </span>}
                    {c?.author && <span>{c.author} · </span>}
                    {formatDate(d.attributes.started_at ?? d.attributes.created_at)}
                    {duration(d.attributes.started_at, d.attributes.ended_at) && (
                      <span> · {duration(d.attributes.started_at, d.attributes.ended_at)}</span>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
          {deployments.data?.length === 0 && <li className="px-3 py-4 text-sm text-zinc-500">No deployments yet.</li>}
        </ul>

        {shown && (
          <DeploymentLog deploymentId={shown} running={deploymentInProgress(shownDeployment?.attributes.status)} />
        )}
      </div>

      {confirming === "deploy" && (
        <ConfirmModal
          title="Deploy this site?"
          target={target}
          confirmLabel="Deploy"
          pending={deploy.isPending}
          error={deploy.error}
          onConfirm={() => deploy.mutate()}
          onClose={() => setConfirming(null)}
        >
          <p>This runs the site&apos;s deploy script on the server now.</p>
        </ConfirmModal>
      )}
      {confirming === "reset" && (
        <ConfirmModal
          title="Reset deploy status?"
          target={target}
          confirmLabel="Reset status"
          danger
          pending={reset.isPending}
          error={reset.error}
          onConfirm={() => reset.mutate()}
          onClose={() => setConfirming(null)}
        >
          <p>
            Only use this when Forge thinks a deploy is still running but it has stopped. It clears the
            &quot;deploying&quot; flag; it does not stop a running deploy.
          </p>
        </ConfirmModal>
      )}
    </div>
  );
}

function DeploymentLog({ deploymentId, running }: { deploymentId: string; running: boolean }) {
  const { ref } = useSite();
  const pre = useRef<HTMLPreElement>(null);
  const log = useQuery({
    queryKey: siteKey(ref, "deployments", deploymentId, "log"),
    queryFn: () => api.deploymentLog(ref!, deploymentId),
    enabled: !!ref,
    refetchInterval: running ? POLL_MS : false,
    staleTime: running ? 0 : Infinity,
  });

  // Follow the tail while the deploy is running.
  useEffect(() => {
    if (running && pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [log.data, running]);

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        Deployment log {running && <span className="animate-pulse text-amber-600">● live</span>}
      </div>
      <ErrorBox error={log.error} />
      <pre
        ref={pre}
        className="max-h-[60vh] min-h-40 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-100"
      >
        {log.isLoading ? "Loading…" : log.data || "(no output yet)"}
      </pre>
    </div>
  );
}
