import { Link, NavLink, Outlet } from "react-router";
import { useSite } from "./context";
import { ErrorBox, Loading, StatusPill } from "../../components/ui";

const TABS = [
  { to: "deployments", label: "Deployments" },
  { to: "script", label: "Deploy script" },
  { to: "environment", label: "Environment" },
  { to: "commands", label: "Commands" },
];

export function SiteDetail() {
  const { account, site, server, org, serverId } = useSite();
  if (!account) return <Loading />;
  const a = site.data?.attributes;
  const repo = a?.repository;

  return (
    <div className="space-y-5 p-6">
      <div className="text-xs text-zinc-500">
        <Link className="hover:underline" to={`/accounts/${account.id}/orgs/${org}/servers`}>
          {account.label} / {org}
        </Link>{" "}
        /{" "}
        <Link className="hover:underline" to={`/accounts/${account.id}/orgs/${org}/servers/${serverId}`}>
          {server.data?.attributes.name ?? serverId}
        </Link>
      </div>

      <ErrorBox error={site.error} />
      {site.isLoading && <Loading />}
      {a && (
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold">{a.name}</h1>
            <StatusPill status={a.status} />
            {a.maintenance_mode?.enabled && <StatusPill status="maintenance" />}
          </div>
          <p className="text-xs text-zinc-500">
            {a.url && <span>{a.url}</span>}
            {repo?.url && (
              <span>
                {" "}
                · {repo.url}
                {repo.branch && ` (${repo.branch})`}
              </span>
            )}
            {a.zero_downtime_deployments && <span> · zero-downtime</span>}
            {a.quick_deploy && <span> · quick deploy on</span>}
          </p>
        </header>
      )}

      <nav className="flex gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              `-mb-px border-b-2 px-3 py-2 text-sm ${
                isActive
                  ? "border-zinc-900 font-medium dark:border-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
