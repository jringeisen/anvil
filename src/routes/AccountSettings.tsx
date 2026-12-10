import { useState } from "react";
import { belongsToAccount } from "../lib/persist";
import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Account } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { AccountHeader } from "./AccountHome";
import { ACCOUNT_COLORS, Button, ErrorBox, Field, Input, Loading, Modal } from "../components/ui";

export function AccountSettings() {
  const account = useCurrentAccount();
  if (!account) return <Loading />;
  // Re-mount the forms when switching clients so they show that client's values.
  return <SettingsForms key={account.id} account={account} />;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function SettingsForms({ account }: { account: Account }) {
  const qc = useQueryClient();
  const [label, setLabel] = useState(account.label);
  const [color, setColor] = useState(account.color);
  const [token, setToken] = useState("");
  const [removing, setRemoving] = useState(false);

  const save = useMutation({
    mutationFn: () => api.updateAccount(account.id, label, color),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["accounts"] }),
  });
  const replace = useMutation({
    mutationFn: () => api.replaceToken(account.id, token),
    onSuccess: () => {
      setToken("");
      // Cached data may have come from the old token's scopes.
      qc.removeQueries({ predicate: (q) => q.queryKey.includes(account.id) });
    },
  });

  return (
    <div className="max-w-xl space-y-5 p-6">
      <AccountHeader account={account} subtitle="Client settings" />

      <Section title="Name and colour">
        <Field label="Client name">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <div className="flex gap-2">
          {ACCOUNT_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              onClick={() => setColor(c)}
              className={`size-6 rounded-full ring-offset-2 dark:ring-offset-zinc-900 ${color === c ? "ring-2 ring-zinc-500" : ""}`}
              style={{ background: c }}
              aria-label={c}
            />
          ))}
        </div>
        <ErrorBox error={save.error} />
        <div className="flex items-center gap-2">
          <Button
            disabled={save.isPending || !label.trim() || (label === account.label && color === account.color)}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
          {save.isSuccess && <span className="text-xs text-emerald-600">Saved</span>}
        </div>
      </Section>

      <Section title="API token">
        <p className="text-xs text-zinc-500">
          Replace the token when it expires or when you need different scopes. It is checked against Forge before it
          replaces the one in your Keychain.
        </p>
        <Input type="password" autoComplete="off" placeholder="New Forge API token" value={token} onChange={(e) => setToken(e.target.value)} />
        <ErrorBox error={replace.error} />
        <div className="flex items-center gap-2">
          <Button disabled={replace.isPending || !token.trim()} onClick={() => replace.mutate()}>
            {replace.isPending ? "Verifying…" : "Replace token"}
          </Button>
          {replace.isSuccess && <span className="text-xs text-emerald-600">Token replaced</span>}
        </div>
      </Section>

      <Section title="Remove client">
        <p className="text-xs text-zinc-500">Deletes the saved token from your Keychain. Nothing changes in Forge.</p>
        <Button variant="danger" onClick={() => setRemoving(true)}>
          Remove {account.label}…
        </Button>
      </Section>

      {removing && <RemoveAccountModal account={account} onClose={() => setRemoving(false)} />}
    </div>
  );
}

function RemoveAccountModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState("");
  const remove = useMutation({
    mutationFn: () => api.removeAccount(account.id),
    onSuccess: () => {
      // Drop everything cached for this client, including what's kept between launches.
      qc.removeQueries({ predicate: (q) => belongsToAccount(q.queryKey, account.id) });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      navigate("/");
    },
  });
  return (
    <Modal title={`Remove ${account.label}?`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <Field label={`Type "${account.label}" to confirm`}>
          <Input autoFocus value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <ErrorBox error={remove.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={confirm !== account.label || remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </div>
      </div>
    </Modal>
  );
}
