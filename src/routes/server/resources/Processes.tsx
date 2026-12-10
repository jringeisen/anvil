import { useState } from "react";
import { api, type AnyResource } from "../../../lib/api";
import { useServer } from "../context";
import { FormModal, ResourceSection, Select, str } from "./ResourceSection";
import { TextModal } from "./TextModal";
import { Button, Field, Input, StatusPill } from "../../../components/ui";

const KIND = "background-processes" as const;

export function Processes() {
  const { account, org, serverId } = useServer();
  const [log, setLog] = useState<AnyResource | null>(null);
  if (!account) return null;
  const act = (r: AnyResource, action: string) =>
    api.serverResourceAction(account.id, org, serverId, KIND, r.id, action);
  const label = (r: AnyResource) => String(r.attributes.command ?? r.id);

  return (
    <>
      <ResourceSection
        kind={KIND}
        title="Background processes"
        emptyText="No background processes. Queue workers and long-running commands live here (managed by Supervisor)."
        nameOf={(r) => String(r.attributes.command ?? r.id)}
        confirmText={() => "delete"}
        columns={[
          { label: "Command", render: (r) => <code className="text-xs break-all">{str(r.attributes.command)}</code> },
          { label: "User", render: (r) => str(r.attributes.user) },
          { label: "Processes", render: (r) => str(r.attributes.processes) },
          { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
        ]}
        rowActions={(r, ask, refresh) => (
          <>
            <Button variant="ghost" onClick={() => setLog(r)}>
              Log
            </Button>
            {["restart", r.attributes.status === "running" ? "stop" : "start"].map((a) => (
              <Button
                key={a}
                variant="ghost"
                onClick={() =>
                  ask({
                    title: `${a[0].toUpperCase() + a.slice(1)} this process?`,
                    confirmLabel: a[0].toUpperCase() + a.slice(1),
                    danger: a === "stop",
                    body: <code className="text-xs">{label(r)}</code>,
                    doneMessage: `${a[0].toUpperCase() + a.slice(1)} requested`,
                    run: () => act(r, a),
                    onDone: refresh,
                  })
                }
              >
                {a[0].toUpperCase() + a.slice(1)}
              </Button>
            ))}
          </>
        )}
        createForm={(close) => <CreateProcess onClose={close} />}
      />
      {log && <TextModal kind={KIND} id={log.id} title={`Log: ${label(log)}`} onClose={() => setLog(null)} />}
    </>
  );
}

function CreateProcess({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("php artisan queue:work --sleep=3 --tries=3");
  const [user, setUser] = useState("forge");
  const [directory, setDirectory] = useState("");
  const [processes, setProcesses] = useState("1");
  return (
    <FormModal
      title="New background process"
      submitLabel="Create"
      valid={!!name.trim() && !!command.trim() && Number(processes) >= 1}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, KIND, {
          name: name.trim(),
          command: command.trim(),
          user,
          directory: directory.trim() || null,
          processes: Number(processes),
        })
      }
    >
      <Field label="Name">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Queue worker" />
      </Field>
      <Field label="Command">
        <Input className="font-mono" value={command} onChange={(e) => setCommand(e.target.value)} />
      </Field>
      <Field label="Directory" hint="Usually the site's directory, e.g. /home/forge/example.com">
        <Input className="font-mono" value={directory} onChange={(e) => setDirectory(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="User">
          <Select value={user} onChange={setUser} options={["forge", "root"]} />
        </Field>
        <Field label="Processes">
          <Input type="number" min={1} value={processes} onChange={(e) => setProcesses(e.target.value)} />
        </Field>
      </div>
    </FormModal>
  );
}
