import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, phpLabel } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { ErrorBox, Loading, StatusPill } from "../components/ui";
import { SshPanel } from "./SshPanel";

export function ServerDetail() {
  const account = useCurrentAccount();
  const { org = "", serverId = "" } = useParams();
  const server = useQuery({
    queryKey: ["server", account?.id, org, serverId],
    queryFn: () => api.getServer(account!.id, org, serverId),
    enabled: !!account,
  });
  const sites = useQuery({
    queryKey: ["sites", account?.id, org, serverId],
    queryFn: () => api.listSites(account!.id, org, serverId),
    enabled: !!account,
  });

  if (!account) return <Loading />;
  const attrs = server.data?.attributes;

  return (
    <div className="space-y-6 p-6">
      <div className="text-xs text-zinc-500">
        <Link className="hover:underline" to={`/accounts/${account.id}/orgs/${org}/servers`}>
          {account.label} / {org}
        </Link>{" "}
        / server
      </div>
      <ErrorBox error={server.error} />
      {server.isLoading && <Loading />}
      {attrs && (
        <header>
          <h1 className="text-lg font-semibold">{attrs.name ?? serverId}</h1>
          <p className="text-xs text-zinc-500">
            <span className="font-mono">{attrs.ip_address}</span>
            {[attrs.region, `PHP ${phpLabel(attrs.php_version)}`, attrs.ubuntu_version && `Ubuntu ${attrs.ubuntu_version}`, attrs.database_type]
              .filter(Boolean)
              .map((x) => ` · ${x}`)}
          </p>
        </header>
      )}

      {server.data && <SshPanel account={account} org={org} server={server.data} />}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-zinc-500">Sites</h2>
        {sites.isLoading && <Loading label="Loading sites…" />}
        <ErrorBox error={sites.error} />
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {sites.data?.map((s) => (
            <li key={s.id}>
              <Link
                to={`sites/${s.id}/deployments`}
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

      {attrs && (
        <details className="text-xs">
          <summary className="cursor-pointer text-zinc-500">All server attributes</summary>
          <pre className="mt-2 overflow-x-auto rounded-md bg-zinc-100 p-3 dark:bg-zinc-900">
            {JSON.stringify(attrs, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
