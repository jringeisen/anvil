import { useState } from "react";
import { api, type AnyResource } from "../../../lib/api";
import { useServer } from "../context";
import { FormModal, ResourceSection, Select, str } from "./ResourceSection";
import { TextModal } from "./TextModal";
import { Button, Field, Input, StatusPill, formatDate } from "../../../components/ui";

const KIND = "scheduled-jobs" as const;
const FREQUENCIES = ["minutely", "hourly", "nightly", "weekly", "monthly", "reboot", "custom"];

export function Scheduler() {
  const [output, setOutput] = useState<AnyResource | null>(null);
  const label = (r: AnyResource) => String(r.attributes.name || r.attributes.command || r.id);
  return (
    <>
      <ResourceSection
        kind={KIND}
        title="Scheduled jobs"
        emptyText="No scheduled jobs. Laravel apps usually need one: php artisan schedule:run, every minute."
        nameOf={label}
        confirmText={() => "delete"}
        columns={[
          {
            label: "Job",
            render: (r) => (
              <div>
                {r.attributes.name ? <div className="font-medium">{String(r.attributes.name)}</div> : null}
                <code className="text-xs break-all">{str(r.attributes.command)}</code>
              </div>
            ),
          },
          { label: "User", render: (r) => str(r.attributes.user) },
          {
            label: "When",
            render: (r) => (
              <span title={String(r.attributes.cron ?? "")}>
                {str(r.attributes.frequency)}
                <span className="block font-mono text-[11px] text-zinc-500">{str(r.attributes.cron)}</span>
              </span>
            ),
          },
          {
            label: "Next run",
            render: (r) => <span className="text-xs">{formatDate(r.attributes.next_run_time as string)}</span>,
          },
          { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
        ]}
        rowActions={(r) => (
          <Button variant="ghost" onClick={() => setOutput(r)}>
            Output
          </Button>
        )}
        createForm={(close) => <CreateJob onClose={close} />}
      />
      {output && (
        <TextModal kind={KIND} id={output.id} title={`Output: ${label(output)}`} onClose={() => setOutput(null)} />
      )}
    </>
  );
}

function CreateJob({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("php /home/forge/example.com/artisan schedule:run");
  const [user, setUser] = useState("forge");
  const [frequency, setFrequency] = useState("minutely");
  const [cron, setCron] = useState("* * * * *");
  return (
    <FormModal
      title="New scheduled job"
      submitLabel="Create"
      valid={!!command.trim() && (frequency !== "custom" || cron.trim().split(/\s+/).length === 5)}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, KIND, {
          name: name.trim() || null,
          command: command.trim(),
          user,
          frequency,
          cron: frequency === "custom" ? cron.trim() : null,
        })
      }
    >
      <Field label="Name (optional)">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Laravel scheduler" />
      </Field>
      <Field label="Command">
        <Input autoFocus className="font-mono" value={command} onChange={(e) => setCommand(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="User">
          <Select value={user} onChange={setUser} options={["forge", "root"]} />
        </Field>
        <Field label="Frequency">
          <Select value={frequency} onChange={setFrequency} options={FREQUENCIES} />
        </Field>
      </div>
      {frequency === "custom" && (
        <Field label="Cron expression" hint="minute hour day-of-month month day-of-week">
          <Input className="font-mono" value={cron} onChange={(e) => setCron(e.target.value)} />
        </Field>
      )}
    </FormModal>
  );
}
