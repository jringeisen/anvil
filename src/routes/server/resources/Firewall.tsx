import { useState } from "react";
import { api } from "../../../lib/api";
import { useServer } from "../context";
import { FormModal, ResourceSection, Select, str } from "./ResourceSection";
import { Field, Input, StatusPill } from "../../../components/ui";

export function Firewall() {
  return (
    <ResourceSection
      kind="firewall-rules"
      title="Firewall rules"
      emptyText="No custom rules. Forge opens SSH (22), HTTP (80) and HTTPS (443) by default."
      nameOf={(r) => String(r.attributes.name ?? r.id)}
      deleteNote={
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Removing a rule can cut off access. Don't remove the SSH rule unless you have another way in.
        </p>
      }
      columns={[
        { label: "Name", render: (r) => str(r.attributes.name) },
        {
          label: "Rule",
          render: (r) => (
            <span className={r.attributes.type === "deny" ? "text-red-600" : ""}>
              {str(r.attributes.type)} port <span className="font-mono">{str(r.attributes.port ?? "any")}</span>
            </span>
          ),
        },
        {
          label: "From",
          render: (r) => <span className="font-mono text-xs">{str(r.attributes.ip_address ?? "anywhere")}</span>,
        },
        { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
      ]}
      createForm={(close) => <CreateRule onClose={close} />}
    />
  );
}

function CreateRule({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const [name, setName] = useState("");
  const [type, setType] = useState("allow");
  const [port, setPort] = useState("");
  const [ip, setIp] = useState("");
  return (
    <FormModal
      title="New firewall rule"
      submitLabel="Create"
      valid={!!name.trim() && name.length <= 50 && /^[0-9:\-, ]*$/.test(port)}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, "firewall-rules", {
          name: name.trim(),
          type,
          port: port.trim() || null,
          ...(ip.trim() ? { ip_address: ip.trim() } : {}),
        })
      }
    >
      <Field label="Name">
        <Input
          autoFocus
          value={name}
          maxLength={50}
          onChange={(e) => setName(e.target.value)}
          placeholder="Postgres from office"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Action">
          <Select
            value={type}
            onChange={setType}
            options={[
              ["allow", "Allow"],
              ["deny", "Deny"],
            ]}
          />
        </Field>
        <Field label="Port" hint="e.g. 5432 or 8000:8010">
          <Input className="font-mono" value={port} onChange={(e) => setPort(e.target.value)} />
        </Field>
      </div>
      <Field label="From IP address (optional)" hint="Leave empty for any address.">
        <Input className="font-mono" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="203.0.113.4" />
      </Field>
    </FormModal>
  );
}
