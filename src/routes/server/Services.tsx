import { useQuery } from "@tanstack/react-query";
import { api, type ServiceActionName, type ServiceName } from "../../lib/api";
import { serverKey, useServer } from "./context";
import { useConfirmedAction } from "../../components/useConfirmedAction";
import { ActivityBadge, useActionTracker } from "../../components/useActionTracker";
import { Button, Loading } from "../../components/ui";

interface ServiceRow {
  service: ServiceName;
  label: string;
  actions: ServiceActionName[];
  version?: string; // php only, e.g. "php84"
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const ACTION_LABEL: Record<string, string> = { reboot: "Restart", stop: "Stop", reload: "Reload" };
const ACTION_VERB: Record<string, [string, string]> = {
  reboot: ["Restarting", "restarted"],
  stop: ["Stopping", "stopped"],
  reload: ["Reloading", "reloaded"],
};
/** Words expected in Forge's event description for each service. */
const KEYWORDS: Record<string, string[]> = {
  nginx: ["nginx"],
  php: ["php"],
  mysql: ["mysql", "mariadb", "database"],
  postgres: ["postgres", "database"],
  redis: ["redis"],
  supervisor: ["supervisor", "worker"],
};

export function Services() {
  const { account, org, serverId, server, name, target } = useServer();
  const { ask, modal } = useConfirmedAction(target);
  const tracker = useActionTracker(account?.id, org, serverId);
  const php = useQuery({
    queryKey: serverKey(account?.id, org, serverId, "php"),
    queryFn: () => api.phpOverview(account!.id, org, serverId),
    enabled: !!account,
  });

  if (!account || !server.data) return <Loading />;
  const db = server.data.attributes.database_type ?? "";

  const rows: ServiceRow[] = [
    { service: "nginx", label: "Nginx", actions: ["reboot", "stop"] },
    ...(php.data?.versions ?? [])
      .filter((v) => v.attributes.binary_name)
      .map((v) => ({
        service: "php" as const,
        label: `PHP ${v.attributes.version} FPM`,
        actions: ["reload", "reboot"] as ServiceActionName[],
        version: `php${(v.attributes.version ?? "").replace(".", "")}`,
      })),
    ...(/mysql|maria/.test(db) ? [{ service: "mysql" as const, label: `MySQL (${db})`, actions: ["reboot", "stop"] as ServiceActionName[] }] : []),
    ...(/postgres/.test(db) ? [{ service: "postgres" as const, label: `Postgres (${db})`, actions: ["reboot", "stop"] as ServiceActionName[] }] : []),
    { service: "redis", label: "Redis", actions: ["reboot"] },
    { service: "supervisor", label: "Supervisor (queue workers)", actions: ["reboot"] },
  ];

  const runService = (row: ServiceRow, action: ServiceActionName) =>
    ask({
      title: `${ACTION_LABEL[action]} ${row.label}?`,
      confirmLabel: ACTION_LABEL[action],
      danger: action === "stop",
      body:
        action === "stop" ? (
          <p>Stopping {row.label} takes it offline until it is started again or the server reboots.</p>
        ) : action === "reboot" ? (
          <p>{row.label} restarts now; in-flight requests may be dropped.</p>
        ) : (
          <p>Reloads {row.label} gracefully.</p>
        ),
      run: () =>
        tracker.track(row.label, {
          verb: `${ACTION_VERB[action][0]} ${row.label}`,
          doneText: `${row.label} ${ACTION_VERB[action][1]}`,
          keywords: KEYWORDS[row.service] ?? [row.service],
          run: () => api.serviceAction(account.id, org, serverId, row.service, action, row.version),
        }),
    });

  return (
    <div className="space-y-4">
      <Card title="Services">
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>{row.label}</span>
              <span className="flex items-center gap-1">
                <ActivityBadge activity={tracker.activity(row.label)} onDismiss={() => tracker.dismiss(row.label)} />
                {row.actions.map((a) => (
                  <Button
                    key={a}
                    variant="ghost"
                    className={a === "stop" ? "text-red-600" : ""}
                    disabled={tracker.busy(row.label)}
                    onClick={() => runService(row, a)}
                  >
                    {ACTION_LABEL[a]}
                  </Button>
                ))}
              </span>
            </li>
          ))}
        </ul>
        {php.isLoading && <p className="text-xs text-zinc-500">Loading PHP versions…</p>}
        <p className="text-xs text-zinc-500">
          Forge runs these in the background. Anvil follows the server&apos;s event log to show when each one finishes.
        </p>
      </Card>

      <Card title="Power">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="danger"
            disabled={tracker.busy("power")}
            onClick={() =>
              ask({
                title: "Reboot server?",
                confirmLabel: "Reboot",
                danger: true,
                typeToConfirm: name,
                body: <p>Every site on this server is unavailable until it comes back up, usually within a minute or two.</p>,
                run: () =>
                  tracker.track("power", {
                    verb: "Rebooting server",
                    doneText: "Server rebooted",
                    keywords: ["reboot", "restart"],
                    run: () => api.serverAction(account.id, org, serverId, "reboot"),
                  }),
              })
            }
          >
            Reboot server…
          </Button>
          <Button
            variant="ghost"
            className="text-red-600"
            disabled={tracker.busy("power")}
            onClick={() =>
              ask({
                title: "Power-cycle server?",
                confirmLabel: "Power-cycle",
                danger: true,
                typeToConfirm: name,
                body: (
                  <p>
                    A hard power off and on through the provider, like pulling the plug. Only use it when the server does not
                    respond to a normal reboot.
                  </p>
                ),
                run: () =>
                  tracker.track("power", {
                    verb: "Power-cycling server",
                    doneText: "Server power-cycled",
                    keywords: ["power", "cycle", "reboot"],
                    run: () => api.serverAction(account.id, org, serverId, "power-cycle"),
                  }),
              })
            }
          >
            Power-cycle…
          </Button>
          <ActivityBadge activity={tracker.activity("power")} onDismiss={() => tracker.dismiss("power")} />
        </div>
      </Card>
      {modal}
    </div>
  );
}
