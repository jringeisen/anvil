import { useState } from "react";
import { api } from "../../../lib/api";
import { useServer } from "../context";
import { FormModal, ResourceSection, Select, str } from "./ResourceSection";
import { Field, Input, formatDate } from "../../../components/ui";

const TYPES: [string, string][] = [
  ["cpu_load", "CPU load"],
  ["disk", "Disk usage %"],
  ["used_memory", "Used memory %"],
  ["free_memory", "Free memory %"],
];
const typeLabel = (t: unknown) => TYPES.find(([v]) => v === t)?.[1] ?? str(t);
const opLabel = (o: unknown) => (o === "gte" ? "≥" : o === "lte" ? "≤" : str(o));

function State({ state }: { state: unknown }) {
  const tone =
    state === "OK"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
      : state === "ALERT"
        ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
        : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${tone}`}>{str(state)}</span>;
}

export function Monitoring() {
  return (
    <ResourceSection
      kind="monitors"
      title="Monitors"
      emptyText="No monitors. Forge can email you when CPU, disk or memory crosses a threshold."
      confirmText={() => "delete"}
      nameOf={(r) => `${typeLabel(r.attributes.type)} ${opLabel(r.attributes.operator)} ${str(r.attributes.threshold)}`}
      columns={[
        { label: "Metric", render: (r) => typeLabel(r.attributes.type) },
        {
          label: "Alert when",
          render: (r) => (
            <span>
              {opLabel(r.attributes.operator)} {str(r.attributes.threshold)}
              {r.attributes.minutes ? (
                <span className="text-zinc-500"> for {String(r.attributes.minutes)} min</span>
              ) : null}
            </span>
          ),
        },
        { label: "Notify", render: (r) => <span className="text-xs">{str(r.attributes.notify)}</span> },
        {
          label: "State",
          render: (r) => (
            <span className="space-x-1">
              <State state={r.attributes.state} />
              {r.attributes.state_changed_at ? (
                <span className="text-xs text-zinc-500">
                  since {formatDate(r.attributes.state_changed_at as string)}
                </span>
              ) : null}
            </span>
          ),
        },
      ]}
      createForm={(close) => <CreateMonitor onClose={close} />}
    />
  );
}

function CreateMonitor({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const [type, setType] = useState("disk");
  const [operator, setOperator] = useState("gte");
  const [threshold, setThreshold] = useState("80");
  const [minutes, setMinutes] = useState("5");
  const [notify, setNotify] = useState("");
  return (
    <FormModal
      title="New monitor"
      submitLabel="Create"
      valid={threshold !== "" && !isNaN(Number(threshold)) && /\S+@\S+/.test(notify)}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, "monitors", {
          type,
          operator,
          threshold: Number(threshold),
          minutes: minutes ? Number(minutes) : undefined,
          notify: notify.trim(),
        })
      }
    >
      <Field label="Metric">
        <Select value={type} onChange={setType} options={TYPES} />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Condition">
          <Select
            value={operator}
            onChange={setOperator}
            options={[
              ["gte", "≥ at least"],
              ["lte", "≤ at most"],
            ]}
          />
        </Field>
        <Field label="Threshold">
          <Input type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </Field>
        <Field label="For (minutes)">
          <Input type="number" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </Field>
      </div>
      <Field label="Email to notify">
        <Input type="email" value={notify} onChange={(e) => setNotify(e.target.value)} />
      </Field>
    </FormModal>
  );
}
