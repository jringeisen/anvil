import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, phpLabel, type Server } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { AccountHeader } from "./AccountHome";
import { Button, ErrorBox, Input, Loading } from "../components/ui";

export function Servers() {
  const account = useCurrentAccount();
  const { org = "" } = useParams();
  const [filter, setFilter] = useState("");
  const servers = useQuery({
    queryKey: ["servers", account?.id, org],
    queryFn: () => api.listServers(account!.id, org),
    enabled: !!account,
  });

  if (!account) return <Loading />;
  const q = filter.toLowerCase();
  const rows = (servers.data ?? []).filter(
    (s) => !q || [s.attributes.name, s.attributes.ip_address].some((v) => v?.toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center justify-between gap-4">
        <AccountHeader account={account} subtitle={`Organization: ${org}`} />
        <div className="flex items-center gap-2">
          <Input className="w-56" placeholder="Filter servers…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <Button variant="ghost" disabled={servers.isFetching} onClick={() => servers.refetch()}>
            {servers.isFetching ? "Refreshing…" : "Refresh"}
          </Button>
          {import.meta.env.DEV && (
            <Link to={`/accounts/${account.id}/explorer`}>
              <Button variant="ghost">API explorer</Button>
            </Link>
          )}
          <Link to={`/accounts/${account.id}/orgs/${org}/recipes`}>
            <Button variant="ghost">Recipes</Button>
          </Link>
          <Link to={`/accounts/${account.id}/settings`}>
            <Button variant="ghost">Settings</Button>
          </Link>
        </div>
      </div>
      {servers.isLoading && <Loading label="Loading servers…" />}
      <ErrorBox error={servers.error} />
      {servers.data && (
        <table className="w-full overflow-hidden rounded-lg border border-zinc-200 bg-white text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-800/50">
            <tr>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">IP address</th>
              <th className="px-4 py-2 font-medium">Region</th>
              <th className="px-4 py-2 font-medium">PHP</th>
              <th className="px-4 py-2 font-medium">Ubuntu</th>
              <th className="px-4 py-2 font-medium">Database</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
                <td className="px-4 py-2 font-medium">
                  <div className="flex items-center gap-2">
                    <StatusDot server={s} />
                    <Link to={s.id} className="hover:underline">
                      {s.attributes.name ?? s.id}
                    </Link>
                    {s.attributes.type && s.attributes.type !== "app" && (
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 uppercase dark:bg-zinc-800 dark:text-zinc-400">
                        {s.attributes.type}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2 font-mono text-xs">{s.attributes.ip_address ?? "—"}</td>
                <td className="px-4 py-2">{s.attributes.region ?? "—"}</td>
                <td className="px-4 py-2">{phpLabel(s.attributes.php_version)}</td>
                <td className="px-4 py-2">{s.attributes.ubuntu_version ?? "—"}</td>
                <td className="px-4 py-2">{s.attributes.database_type || "—"}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                  No servers{filter && " match that filter"}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

function StatusDot({ server }: { server: Server }) {
  const { connection_status: status, is_ready: ready } = server.attributes;
  const ok = status === "successful" && ready !== false;
  const label = ready === false ? "Provisioning" : (status ?? "unknown");
  return (
    <span
      title={`Connection: ${label}`}
      className={`size-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : ready === false ? "bg-amber-400" : "bg-red-500"}`}
    />
  );
}
