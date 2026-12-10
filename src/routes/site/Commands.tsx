import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, commandInProgress, type SiteCommand } from "../../lib/api";
import { siteKey, useSite } from "./context";
import { ConfirmModal } from "../../components/ConfirmModal";
import { Button, ErrorBox, Input, Loading, StatusPill, formatDate } from "../../components/ui";

const POLL_MS = 3000;
const SUGGESTIONS = ["php artisan migrate --force", "php artisan optimize:clear", "php artisan config:cache", "php artisan queue:restart"];

export function Commands() {
  const { ref, target, site } = useSite();
  const qc = useQueryClient();
  const [command, setCommand] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const list = useQuery({
    queryKey: siteKey(ref, "commands"),
    queryFn: () => api.listSiteCommands(ref!),
    enabled: !!ref,
    refetchInterval: (q) =>
      (q.state.data as SiteCommand[] | undefined)?.some((c) => commandInProgress(c.attributes.status)) ? POLL_MS : false,
  });

  const run = useMutation({
    mutationFn: () => api.runSiteCommand(ref!, command),
    onSuccess: async () => {
      setConfirming(false);
      setCommand("");
      setSelected(null);
      // Forge answers 202 with no body; the new command shows up in the list.
      await qc.invalidateQueries({ queryKey: siteKey(ref, "commands") });
    },
  });

  if (!ref || !target) return <Loading />;
  // Newest first.
  const commands = [...(list.data ?? [])].sort((a, b) =>
    (b.attributes.created_at ?? "").localeCompare(a.attributes.created_at ?? ""),
  );
  const shown = selected ?? commands[0]?.id ?? null;
  const shownCmd = commands.find((c) => c.id === shown);

  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (command.trim()) setConfirming(true);
        }}
      >
        <div className="flex gap-2">
          <Input
            className="font-mono"
            placeholder="php artisan …"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
          <Button type="submit" disabled={!command.trim()}>
            Run…
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setCommand(s)}
              className="rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {s}
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-500">
          Runs in the site directory as <code>{site.data?.attributes.user ?? "the site user"}</code>.
        </p>
      </form>

      <ErrorBox error={list.error} />
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
        <ul className="max-h-[60vh] divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {commands.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => setSelected(c.id)}
                className={`block w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800 ${
                  c.id === shown ? "bg-zinc-100 dark:bg-zinc-800" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate text-xs">{c.attributes.command}</code>
                  <StatusPill status={c.attributes.status} />
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  {formatDate(c.attributes.created_at)}
                  {c.attributes.exit_code != null && <span> · exit {c.attributes.exit_code}</span>}
                  {c.attributes.duration && <span> · {c.attributes.duration}</span>}
                </div>
              </button>
            </li>
          ))}
          {list.isLoading && <Loading />}
          {list.data?.length === 0 && <li className="px-3 py-4 text-sm text-zinc-500">No commands run yet.</li>}
        </ul>
        {shownCmd && <CommandOutput cmd={shownCmd} />}
      </div>

      {confirming && (
        <ConfirmModal
          title="Run this command?"
          target={target}
          confirmLabel="Run command"
          pending={run.isPending}
          error={run.error}
          onConfirm={() => run.mutate()}
          onClose={() => setConfirming(false)}
        >
          <pre className="rounded-md bg-zinc-950 p-2 font-mono text-xs whitespace-pre-wrap text-zinc-100">{command}</pre>
        </ConfirmModal>
      )}
    </div>
  );
}

function CommandOutput({ cmd }: { cmd: SiteCommand }) {
  const { ref } = useSite();
  const running = commandInProgress(cmd.attributes.status);
  const out = useQuery({
    queryKey: siteKey(ref, "commands", cmd.id, "output"),
    queryFn: () => api.siteCommandOutput(ref!, cmd.id),
    enabled: !!ref,
    refetchInterval: running ? POLL_MS : false,
    staleTime: running ? 0 : Infinity,
  });
  return (
    <div className="min-w-0 space-y-2">
      <div className="text-xs text-zinc-500">
        Output {running && <span className="animate-pulse text-amber-600">● running</span>}
      </div>
      <ErrorBox error={out.error} />
      <pre className="max-h-[55vh] min-h-32 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-100">
        {out.isLoading ? "Loading…" : out.data || "(no output)"}
        {cmd.attributes.error_output && <span className="text-red-400">{"\n" + cmd.attributes.error_output}</span>}
      </pre>
    </div>
  );
}
