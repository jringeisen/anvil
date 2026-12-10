import { Link, NavLink, Outlet } from "react-router";
import { phpLabel } from "../../lib/api";
import { useServer } from "./context";
import { ErrorBox, Loading } from "../../components/ui";

const TABS = [
  { to: "overview", label: "Overview" },
  { to: "services", label: "Services" },
  { to: "php", label: "PHP" },
  { to: "updates", label: "Updates" },
  { to: "processes", label: "Processes" },
  { to: "scheduler", label: "Scheduler" },
  { to: "databases", label: "Databases" },
  { to: "backups", label: "Backups" },
  { to: "monitoring", label: "Monitoring" },
  { to: "firewall", label: "Firewall" },
];

export function ServerLayout() {
  const { account, org, server, serverId } = useServer();
  if (!account) return <Loading />;
  const a = server.data?.attributes;

  return (
    <div className="space-y-5 p-6">
      <div className="text-xs text-zinc-500">
        <Link className="hover:underline" to={`/accounts/${account.id}/orgs/${org}/servers`}>
          {account.label} / {org}
        </Link>{" "}
        / server
      </div>
      <ErrorBox error={server.error} />
      {server.isLoading && <Loading />}
      {a && (
        <header>
          <h1 className="text-lg font-semibold">{a.name ?? serverId}</h1>
          <p className="text-xs text-zinc-500">
            <span className="font-mono">{a.ip_address}</span>
            {[a.region, `PHP ${phpLabel(a.php_version)}`, a.ubuntu_version && `Ubuntu ${a.ubuntu_version}`, a.database_type]
              .filter(Boolean)
              .map((x) => ` · ${x}`)}
          </p>
        </header>
      )}
      <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              `-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap ${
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
