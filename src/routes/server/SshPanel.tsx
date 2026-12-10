import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Account, type Server, type SshTargetRef } from "../../lib/api";
import { ConfirmModal } from "../../components/ConfirmModal";
import { Button, ErrorBox, Input, StatusPill } from "../../components/ui";
import { useTerminals } from "../../terminal/sessions";

/** SSH access to one server: Anvil key status, authorization, and opening sessions. */
export function SshPanel({ account, org, server }: { account: Account; org: string; server: Server }) {
  const qc = useQueryClient();
  const terminals = useTerminals();
  const [user, setUser] = useState("forge");
  const [confirming, setConfirming] = useState(false);
  const serverName = server.attributes.name ?? server.id;
  const target: SshTargetRef = { accountId: account.id, org, serverId: server.id, user };
  const statusKey = ["ssh-key", account.id, org, server.id];

  const identity = useQuery({ queryKey: ["ssh-identity"], queryFn: api.sshIdentity, staleTime: Infinity });
  const status = useQuery({
    queryKey: statusKey,
    queryFn: () => api.sshKeyStatus(account.id, org, server.id),
    // While Forge is still installing the key, check again every 5s.
    refetchInterval: (q) => (q.state.data?.keyId && /install|pend|creat|queue/.test(q.state.data.status ?? "") && q.state.data.status !== "installed" ? 5000 : false),
  });

  const authorize = useMutation({
    mutationFn: () => api.authorizeSshKey(target),
    onSuccess: () => {
      setConfirming(false);
      qc.invalidateQueries({ queryKey: statusKey });
    },
  });
  const external = useMutation({ mutationFn: () => api.openInTerminalApp(target) });

  const authorized = !!status.data?.keyId;
  const installed = authorized && status.data?.status === "installed";

  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">SSH</h2>
        <span className="font-mono text-xs text-zinc-500">
          {server.attributes.ip_address}:{server.attributes.ssh_port ?? 22}
        </span>
      </div>

      <div className="flex items-center gap-2 text-sm">
        <span className="text-zinc-500">Anvil key on this server:</span>
        {status.isLoading ? (
          <span className="text-zinc-400">checking…</span>
        ) : authorized ? (
          <>
            <StatusPill status={status.data?.status ?? "added"} />
            {status.data?.user && <span className="text-xs text-zinc-500">for {status.data.user}</span>}
          </>
        ) : (
          <StatusPill status="not authorized" />
        )}
      </div>
      <ErrorBox error={status.error} />

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-zinc-500">
          User
          <Input className="w-28 py-1 font-mono text-xs" value={user} onChange={(e) => setUser(e.target.value.trim())} />
        </label>
        <Button
          onClick={() => terminals.open({ account, org, serverId: server.id, serverName, user })}
          disabled={!user}
          title={installed ? undefined : "The connection will fail until Anvil's key is installed for this user"}
        >
          Open terminal
        </Button>
        <Button variant="ghost" disabled={!user || external.isPending} onClick={() => external.mutate()}>
          Open in Terminal.app
        </Button>
        {!authorized && (
          <Button variant="ghost" onClick={() => setConfirming(true)} disabled={!user}>
            Authorize Anvil key…
          </Button>
        )}
      </div>
      <ErrorBox error={external.error} />

      {confirming && identity.data && (
        <ConfirmModal
          title="Authorize Anvil's SSH key?"
          target={{ account, org, server: serverName }}
          confirmLabel="Add key"
          pending={authorize.isPending}
          error={authorize.error}
          onConfirm={() => authorize.mutate()}
          onClose={() => setConfirming(false)}
        >
          <p>
            Adds this Mac&apos;s Anvil key to the server for user <code>{user}</code>, named <code>{identity.data.keyName}</code>{" "}
            in Forge. You can remove it from the server&apos;s SSH keys in Forge at any time.
          </p>
          <pre className="overflow-x-auto rounded-md bg-zinc-100 p-2 font-mono text-[11px] dark:bg-zinc-800">
            {identity.data.publicKey}
          </pre>
          <p className="text-xs text-zinc-500">Fingerprint {identity.data.fingerprint}</p>
        </ConfirmModal>
      )}
      {confirming && identity.error && <ErrorBox error={identity.error} />}
    </section>
  );
}
