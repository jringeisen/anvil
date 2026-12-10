import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, PHP_RELEASES, phpId } from "../../lib/api";
import { serverKey, useServer } from "./context";
import { useConfirmedAction } from "../../components/useConfirmedAction";
import { Button, ErrorBox, Loading, StatusPill } from "../../components/ui";

export function Php() {
  const { account, org, serverId, target } = useServer();
  const qc = useQueryClient();
  const key = serverKey(account?.id, org, serverId, "php");
  const php = useQuery({
    queryKey: key,
    queryFn: () => api.phpOverview(account!.id, org, serverId),
    enabled: !!account,
    // Keep checking while Forge installs a version.
    refetchInterval: (q) => (q.state.data?.versions.some((v) => /install/.test(v.attributes.status ?? "")) ? 10_000 : false),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const { ask, modal, lastDone } = useConfirmedAction(target);
  const [newVersion, setNewVersion] = useState("");
  const [makeDefault, setMakeDefault] = useState(false);

  if (!account) return <Loading />;
  const installed = new Set(php.data?.versions.map((v) => v.attributes.version));
  const available = PHP_RELEASES.filter((v) => !installed.has(v));
  const cli = php.data?.cli?.attributes.version;
  const site = php.data?.site?.attributes.version;

  const setDefault = (kind: "cli" | "site", version: string) =>
    ask({
      title: `Use PHP ${version} for ${kind === "cli" ? "the command line" : "new sites"}?`,
      confirmLabel: "Change default",
      body:
        kind === "cli" ? (
          <p>
            <code>php</code> on the server will run PHP {version}, including artisan commands, scheduled jobs and queue
            workers started from the CLI.
          </p>
        ) : (
          <p>New sites will use PHP {version}. Existing sites keep their current version.</p>
        ),
      doneMessage: `Default ${kind.toUpperCase()} PHP set to ${version}`,
      run: () => api.setPhpDefault(account.id, org, serverId, kind, version),
      onDone: refresh,
    });

  return (
    <div className="space-y-4">
      {lastDone && <p className="text-xs text-emerald-600">{lastDone}</p>}
      <ErrorBox error={php.error} />
      {php.isLoading && <Loading label="Loading PHP versions…" />}

      {php.data && (
        <table className="w-full overflow-hidden rounded-lg border border-zinc-200 bg-white text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-800/50">
            <tr>
              <th className="px-4 py-2 font-medium">Version</th>
              <th className="px-4 py-2 font-medium">Patch</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Defaults</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {php.data.versions.map((v) => {
              const ver = v.attributes.version ?? "?";
              return (
                <tr key={v.id}>
                  <td className="px-4 py-2 font-medium">PHP {ver}</td>
                  <td className="px-4 py-2 font-mono text-xs">{v.attributes.patch_version ?? "—"}</td>
                  <td className="px-4 py-2">
                    <StatusPill status={v.attributes.status} />
                  </td>
                  <td className="space-x-1 px-4 py-2 text-xs">
                    {ver === cli && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-800 dark:bg-sky-950 dark:text-sky-300">CLI</span>}
                    {ver === site && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-violet-800 dark:bg-violet-950 dark:text-violet-300">Sites</span>}
                  </td>
                  <td className="space-x-1 px-4 py-2 text-right">
                    {ver !== cli && (
                      <Button variant="ghost" onClick={() => setDefault("cli", ver)}>
                        Use for CLI
                      </Button>
                    )}
                    {ver !== site && (
                      <Button variant="ghost" onClick={() => setDefault("site", ver)}>
                        Use for new sites
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {php.data && available.length > 0 && (
        <section className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <span className="font-semibold">Install PHP</span>
          <select
            className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            value={newVersion}
            onChange={(e) => setNewVersion(e.target.value)}
          >
            <option value="">Choose a version…</option>
            {available.map((v) => (
              <option key={v} value={v}>
                PHP {v}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
            <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
            Make it the CLI and new-site default
          </label>
          <Button
            disabled={!newVersion}
            onClick={() =>
              ask({
                title: `Install PHP ${newVersion}?`,
                confirmLabel: "Install",
                body: <p>Forge installs it in the background; this usually takes a few minutes.</p>,
                doneMessage: `Installing PHP ${newVersion}`,
                run: () => api.installPhp(account.id, org, serverId, phpId(newVersion), makeDefault, makeDefault),
                onDone: () => {
                  setNewVersion("");
                  refresh();
                },
              })
            }
          >
            Install…
          </Button>
        </section>
      )}
      {modal}
    </div>
  );
}
