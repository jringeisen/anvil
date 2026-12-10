import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { serverKey, useServer } from "./context";
import { SshPanel } from "./SshPanel";
import { ErrorBox, Loading, StatusPill } from "../../components/ui";

export function Overview() {
  const { account, org, serverId, server } = useServer();
  const sites = useQuery({
    queryKey: serverKey(account?.id, org, serverId, "sites"),
    queryFn: () => api.listSites(account!.id, org, serverId),
    enabled: !!account,
  });
  if (!account) return <Loading />;
  const base = `/accounts/${account.id}/orgs/${org}/servers/${serverId}`;

  return (
    <div className="space-y-6">
      {server.data && <SshPanel account={account} org={org} server={server.data} />}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-zinc-500">Sites</h2>
        {sites.isLoading && <Loading label="Loading sites…" />}
        <ErrorBox error={sites.error} />
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {sites.data?.map((s) => (
            <li key={s.id}>
              <Link
                to={`${base}/sites/${s.id}/deployments`}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <span className="font-medium">{s.attributes.name ?? s.id}</span>
                <span className="flex items-center gap-2 text-xs text-zinc-500">
                  {s.attributes.repository?.branch && <span>{s.attributes.repository.branch}</span>}
                  <StatusPill status={s.attributes.status} />
                </span>
              </Link>
            </li>
          ))}
          {sites.data?.length === 0 && <li className="px-4 py-2.5 text-sm text-zinc-500">No sites on this server.</li>}
        </ul>
      </section>

      {server.data && (
        <details className="text-xs">
          <summary className="cursor-pointer text-zinc-500">All server attributes</summary>
          <pre className="mt-2 overflow-x-auto rounded-md bg-zinc-100 p-3 dark:bg-zinc-900">
            {JSON.stringify(server.data.attributes, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
