import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AnyResource } from "../../../lib/api";
import { serverKey, useServer } from "../context";
import { FormModal, ResourceSection, str } from "./ResourceSection";
import { Button, ErrorBox, Field, Input, StatusPill, formatDate } from "../../../components/ui";

/** A strong random password using the browser's CSPRNG. */
export function randomPassword(length = 24) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function useDatabases() {
  const { account, org, serverId } = useServer();
  return useQuery({
    queryKey: serverKey(account?.id, org, serverId, "res", "databases"),
    queryFn: () => api.serverResources(account!.id, org, serverId, "databases"),
    enabled: !!account,
  });
}

export function Databases() {
  const { account, org, serverId } = useServer();
  const qc = useQueryClient();
  const sync = useMutation({
    mutationFn: () => api.syncDatabases(account!.id, org, serverId),
    // Sync runs in the background on Forge; look again shortly after.
    onSuccess: () =>
      setTimeout(
        () => qc.invalidateQueries({ queryKey: serverKey(account?.id, org, serverId, "res", "databases") }),
        4000,
      ),
  });
  if (!account) return null;

  return (
    <div className="space-y-8">
      <ResourceSection
        kind="databases"
        title="Databases"
        nameOf={(r) => String(r.attributes.name ?? r.id)}
        deleteNote={<p className="text-sm text-red-600">This drops the database and all its data on the server.</p>}
        headerActions={
          <Button
            variant="ghost"
            disabled={sync.isPending}
            onClick={() => sync.mutate()}
            title="Pull databases created outside Forge into this list"
          >
            {sync.isPending ? "Syncing…" : sync.isSuccess ? "Sync requested" : "Sync"}
          </Button>
        }
        columns={[
          { label: "Name", render: (r) => <span className="font-mono">{str(r.attributes.name)}</span> },
          { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
          {
            label: "Created",
            render: (r) => <span className="text-xs">{formatDate(r.attributes.created_at as string)}</span>,
          },
        ]}
        createForm={(close) => <CreateDatabase onClose={close} />}
      />
      <ErrorBox error={sync.error} />
      <ResourceSection
        kind="database-users"
        title="Database users"
        nameOf={(r) => String(r.attributes.name ?? r.id)}
        columns={[
          { label: "User", render: (r) => <span className="font-mono">{str(r.attributes.name)}</span> },
          { label: "Status", render: (r) => <StatusPill status={String(r.attributes.status ?? "")} /> },
        ]}
        rowActions={(r) => <EditUserButton user={r} />}
        createForm={(close) => <UserForm onClose={close} />}
      />
    </div>
  );
}

function CreateDatabase({ onClose }: { onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const [name, setName] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const valid = /^[A-Za-z0-9_]+$/.test(name) && (!user || password.length >= 8);
  return (
    <FormModal
      title="New database"
      submitLabel="Create"
      valid={valid}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        api.createServerResource(account!.id, org, serverId, "databases", {
          name,
          user: user.trim() || null,
          password: user.trim() ? password : null,
        })
      }
    >
      <Field label="Name" hint="Letters, numbers and underscores.">
        <Input autoFocus className="font-mono" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Create a user for it (optional)">
        <Input className="font-mono" value={user} onChange={(e) => setUser(e.target.value)} placeholder="username" />
      </Field>
      {user.trim() && <PasswordField value={password} onChange={setPassword} />}
    </FormModal>
  );
}

function PasswordField({
  value,
  onChange,
  label = "Password",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  return (
    <Field label={label} hint="At least 8 characters. Copy it now: Forge won't show it again.">
      <div className="flex gap-2">
        <Input className="font-mono" value={value} onChange={(e) => onChange(e.target.value)} />
        <Button type="button" variant="ghost" onClick={() => onChange(randomPassword())}>
          Generate
        </Button>
        <Button type="button" variant="ghost" disabled={!value} onClick={() => navigator.clipboard.writeText(value)}>
          Copy
        </Button>
      </div>
    </Field>
  );
}

function EditUserButton({ user }: { user: AnyResource }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Edit
      </Button>
      {open && <UserForm user={user} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Create a database user, or change an existing user's password and database access. */
function UserForm({ user, onClose }: { user?: AnyResource; onClose: () => void }) {
  const { account, org, serverId } = useServer();
  const dbs = useDatabases();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // Forge's API doesn't say which databases a user can access, so when editing,
  // access is only sent if explicitly replaced, never as an accidental empty list.
  const [replaceAccess, setReplaceAccess] = useState(!user);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const database_ids = selected.map(Number);
  const valid = user
    ? password === ""
      ? replaceAccess
      : password.length >= 8
    : /^[A-Za-z0-9_]+$/.test(name) && password.length >= 8;

  return (
    <FormModal
      title={user ? `Edit ${String(user.attributes.name)}` : "New database user"}
      submitLabel={user ? "Save" : "Create"}
      valid={valid}
      onClose={onClose}
      onDone={onClose}
      onSubmit={() =>
        user
          ? api.updateServerResource(account!.id, org, serverId, "database-users", user.id, {
              ...(password ? { password } : {}),
              ...(replaceAccess ? { database_ids } : {}),
            })
          : api.createServerResource(account!.id, org, serverId, "database-users", {
              name,
              password,
              database_ids,
              read_only: readOnly,
            })
      }
    >
      {!user && (
        <Field label="Username">
          <Input autoFocus className="font-mono" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <PasswordField
        value={password}
        onChange={setPassword}
        label={user ? "New password (leave empty to keep)" : "Password"}
      />
      {user && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={replaceAccess}
            onChange={(e) => setReplaceAccess(e.target.checked)}
          />
          <span>
            Replace database access
            <span className="block text-xs text-zinc-500">
              Forge doesn't report a user's current access, so the databases ticked below become the full list.
            </span>
          </span>
        </label>
      )}
      {replaceAccess && (
        <Field label="Access to databases">
          <div className="max-h-40 space-y-1 overflow-auto rounded-md border border-zinc-200 p-2 dark:border-zinc-800">
            {dbs.data?.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} />
                <span className="font-mono">{String(d.attributes.name)}</span>
              </label>
            ))}
            {dbs.data?.length === 0 && <p className="text-xs text-zinc-500">No databases yet.</p>}
          </div>
        </Field>
      )}
      {!user && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
          Read-only
        </label>
      )}
    </FormModal>
  );
}

export { useDatabases };
