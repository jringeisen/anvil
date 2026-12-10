import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, type AnyResource } from "../../../lib/api";
import { useServer } from "../context";
import { useDatabases } from "./Databases";
import { FormModal, ResourceSection, Select, str } from "./ResourceSection";
import { useConfirmedAction } from "../../../components/useConfirmedAction";
import { Button, ErrorBox, Field, Input, Loading, Modal, StatusPill, formatDate } from "../../../components/ui";

const KIND = "backups" as const;
const TIMES = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** In progress, judged loosely because Forge doesn't document the values. */
export const backupBusy = (status: unknown) => /ing$|pending|queued|waiting/i.test(String(status ?? ""));

export function formatBytes(n: unknown) {
  const b = Number(n);
  if (!isFinite(b) || b <= 0) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

export function Backups() {
  const [open, setOpen] = useState<AnyResource | null>(null);
  return (
    <>
      <ResourceSection
        kind={KIND}
        title="Database backups"
        emptyText="No backup schedules. Backups need a storage provider (S3, Spaces, …) set up in Forge first."
        nameOf={(r) => String(r.attributes.name || `Backup ${r.id}`)}
        confirmText={() => "delete"}
        deleteNote={
          <p className="text-sm">Deletes the schedule. Backups already uploaded to storage are kept by the provider.</p>
        }
        columns={[
          { label: "Name", render: (r) => str(r.attributes.name || `Backup ${r.id}`) },
          {
            label: "Schedule",
            render: (r) => (
              <span>
                {str(r.attributes.displayable_schedule ?? r.attributes.schedule)}
                <span className="block text-xs text-zinc-500">
                  next {formatDate(r.attributes.next_run_time as string)}
                </span>
              </span>
            ),
          },
          {
            label: "Storage",
            render: (r) => (
              <span className="text-xs">
                {str(r.attributes.provider)} <span className="font-mono">{str(r.attributes.bucket)}</span>
              </span>
            ),
          },
          { label: "Keep", render: (r) => `${str(r.attributes.retention)}` },
          { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
        ]}
        rowActions={(r) => (
          <Button variant="ghost" onClick={() => setOpen(r)}>
            Backups…
          </Button>
        )}
        createForm={(close) => <CreateBackup onClose={close} />}
      />
      {open && <Instances config={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Backups taken for one schedule: run one now, restore, or delete. */
function Instances({ config, onClose }: { config: AnyResource; onClose: () => void }) {
  const { account, org, serverId, target } = useServer();
  const { ask, modal, lastDone } = useConfirmedAction(target);
  const dbs = useDatabases();
  // The confirm modal's body is rendered when asked, so the chosen database is
  // read from a ref when the restore runs rather than captured in the closure.
  const restoreTo = useRef("");
  const list = useQuery({
    queryKey: ["backup-instances", account?.id, org, serverId, config.id],
    queryFn: () => api.backupInstances(account!.id, org, serverId, config.id),
    enabled: !!account,
    // The spec doesn't enumerate backup statuses, so poll while any looks in progress.
    refetchInterval: (q) => (q.state.data?.some((b) => backupBusy(b.attributes.status)) ? 5000 : false),
  });
  const run = useMutation({
    mutationFn: () => api.runBackup(account!.id, org, serverId, config.id),
    onSuccess: () => list.refetch(),
  });
  const ids = ((config.attributes.database_ids as unknown[]) ?? []).map(String);
  const covered = dbs.data?.filter((d) => ids.includes(d.id)) ?? [];
  const name = String(config.attributes.name || `Backup ${config.id}`);

  return (
    <Modal title={name} onClose={onClose} wide>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs text-zinc-500">
            Databases: {covered.map((d) => String(d.attributes.name)).join(", ") || "—"}
          </p>
          <Button disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? "Starting…" : "Back up now"}
          </Button>
        </div>
        <ErrorBox error={run.error ?? list.error} />
        {lastDone && <p className="text-xs text-emerald-600">{lastDone}</p>}
        {list.isLoading && <Loading />}
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="py-1">Taken</th>
              <th>Size</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {list.data?.map((b) => {
              const fin = b.attributes.finished_at;
              const when = typeof fin === "number" ? new Date(fin * 1000).toISOString() : (fin as string | null);
              return (
                <tr key={b.id}>
                  <td className="py-1.5">{formatDate(when)}</td>
                  <td>{formatBytes(b.attributes.size)}</td>
                  <td>
                    <StatusPill status={String(b.attributes.status ?? "")} />
                    {String(b.attributes.is_partial) === "true" && (
                      <span className="ml-1 text-xs text-amber-600">partial</span>
                    )}
                  </td>
                  <td className="space-x-1 text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      disabled={
                        backupBusy(b.attributes.status) ||
                        /fail/i.test(String(b.attributes.status)) ||
                        covered.length === 0
                      }
                      onClick={() => {
                        restoreTo.current = covered[0]?.id ?? "";
                        ask({
                          title: "Restore this backup?",
                          confirmLabel: "Restore",
                          danger: true,
                          typeToConfirm: "restore",
                          body: (
                            <div className="space-y-2 text-sm">
                              <p className="text-red-600">The database's current data is replaced with this backup.</p>
                              <Field label="Restore into">
                                <RestoreSelect options={covered} onChange={(v) => (restoreTo.current = v)} />
                              </Field>
                            </div>
                          ),
                          doneMessage: "Restore requested",
                          run: () =>
                            api.restoreBackup(account!.id, org, serverId, config.id, b.id, Number(restoreTo.current)),
                        });
                      }}
                    >
                      Restore
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-red-600"
                      onClick={() =>
                        ask({
                          title: "Delete this backup?",
                          confirmLabel: "Delete",
                          danger: true,
                          body: (
                            <p className="text-sm">
                              Taken {formatDate(when)} ({formatBytes(b.attributes.size)}).
                            </p>
                          ),
                          doneMessage: "Backup deleted",
                          run: () => api.deleteBackup(account!.id, org, serverId, config.id, b.id),
                          onDone: () => list.refetch(),
                        })
                      }
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              );
            })}
            {list.data?.length === 0 && (
              <tr>
                <td colSpan={4} className="py-3 text-center text-zinc-500">
                  No backups taken yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {modal}
    </Modal>
  );
}

function RestoreSelect({ options, onChange }: { options: AnyResource[]; onChange: (v: string) => void }) {
  const [v, setV] = useState(options[0]?.id ?? "");
  return (
    <Select
      value={v}
      onChange={(x) => {
        setV(x);
        onChange(x);
      }}
      options={options.map((d) => [d.id, String(d.attributes.name)] as [string, string])}
    />
  );
}

function CreateBackup({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const dbs = useDatabases();
  const providers = useQuery({
    queryKey: ["storage-providers", account?.id, org],
    queryFn: () => api.storageProviders(account!.id, org),
    enabled: !!account,
  });
  const [provider, setProvider] = useState("");
  const [name, setName] = useState("");
  const [bucket, setBucket] = useState("");
  const [directory, setDirectory] = useState("");
  const [frequency, setFrequency] = useState("daily");
  const [day, setDay] = useState("0");
  const [time, setTime] = useState("03:00");
  const [cron, setCron] = useState("0 3 * * *");
  const [retention, setRetention] = useState("7");
  const [email, setEmail] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [includeNew, setIncludeNew] = useState(true);
  const providerId = provider || providers.data?.[0]?.id || "";

  return (
    <FormModal
      title="New backup schedule"
      submitLabel="Create"
      valid={!!providerId && (selected.length > 0 || includeNew) && Number(retention) >= 1}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, KIND, {
          storage_provider_id: Number(providerId),
          name: name.trim() || null,
          bucket: bucket.trim() || null,
          directory: directory.trim() || null,
          frequency,
          ...(frequency === "weekly" ? { day } : {}),
          ...(frequency === "daily" || frequency === "weekly" ? { time } : {}),
          ...(frequency === "custom" ? { cron: cron.trim() } : {}),
          database_ids: selected.map(Number),
          include_new_databases: includeNew,
          retention: Number(retention),
          notification_email: email.trim() || null,
        })
      }
    >
      <ErrorBox error={providers.error} />
      {providers.data?.length === 0 ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          This organization has no storage providers. Add one in Forge (Organization → Storage providers) first.
        </p>
      ) : (
        <Field label="Storage provider">
          <Select
            value={providerId}
            onChange={setProvider}
            options={(providers.data ?? []).map(
              (p) => [p.id, String(p.attributes.name ?? p.attributes.provider ?? p.id)] as [string, string],
            )}
          />
        </Field>
      )}
      <div className="grid grid-cols-3 gap-3">
        <Field label="Name (optional)">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Bucket">
          <Input className="font-mono" value={bucket} onChange={(e) => setBucket(e.target.value)} />
        </Field>
        <Field label="Directory">
          <Input
            className="font-mono"
            value={directory}
            onChange={(e) => setDirectory(e.target.value)}
            placeholder="backups"
          />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Frequency">
          <Select value={frequency} onChange={setFrequency} options={["hourly", "daily", "weekly", "custom"]} />
        </Field>
        {frequency === "weekly" && (
          <Field label="Day">
            <Select value={day} onChange={setDay} options={DAYS.map((d, i) => [String(i), d] as [string, string])} />
          </Field>
        )}
        {(frequency === "daily" || frequency === "weekly") && (
          <Field label="Time (server)">
            <Select value={time} onChange={setTime} options={TIMES} />
          </Field>
        )}
        {frequency === "custom" && (
          <Field label="Cron">
            <Input className="font-mono" value={cron} onChange={(e) => setCron(e.target.value)} />
          </Field>
        )}
      </div>
      <Field label="Databases">
        <div className="max-h-32 space-y-1 overflow-auto rounded-md border border-zinc-200 p-2 dark:border-zinc-800">
          {dbs.data?.map((d) => (
            <label key={d.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.includes(d.id)}
                onChange={() => setSelected((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id]))}
              />
              <span className="font-mono">{String(d.attributes.name)}</span>
            </label>
          ))}
          <label className="flex items-center gap-2 border-t border-zinc-100 pt-1 text-sm dark:border-zinc-800">
            <input type="checkbox" checked={includeNew} onChange={(e) => setIncludeNew(e.target.checked)} />
            Also back up databases created later
          </label>
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Backups to keep">
          <Input type="number" min={1} value={retention} onChange={(e) => setRetention(e.target.value)} />
        </Field>
        <Field label="Email on failure (optional)">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
    </FormModal>
  );
}
