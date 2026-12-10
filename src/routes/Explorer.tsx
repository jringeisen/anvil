import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { AccountHeader } from "./AccountHome";
import { Button, ErrorBox, Input, Loading } from "../components/ui";

/** Dev-only tool for checking live Forge endpoint shapes (milestone 0). GET only by default. */
export function Explorer() {
  const account = useCurrentAccount();
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("orgs");
  const [body, setBody] = useState("");
  const [armed, setArmed] = useState(false);

  const run = useMutation({
    mutationFn: () => api.apiRequest(account!.id, method, path, body.trim() ? JSON.parse(body) : undefined),
    onSettled: () => setArmed(false),
  });

  if (!account) return <Loading />;

  return (
    <div className="space-y-4 p-6">
      <AccountHeader account={account} subtitle="API explorer (development builds only)" />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <select
          className="rounded-md border border-zinc-300 bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        >
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <Input className="font-mono" value={path} onChange={(e) => setPath(e.target.value)} />
        <Button type="submit" disabled={run.isPending || (method !== "GET" && !armed)}>
          Send
        </Button>
      </form>
      {method !== "GET" && (
        <label className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
          <input type="checkbox" checked={armed} onChange={(e) => setArmed(e.target.checked)} />
          I understand this sends a real {method} request to <strong>{account.label}</strong>&apos;s Forge account.
        </label>
      )}
      {method !== "GET" && (
        <textarea
          className="h-28 w-full rounded-md border border-zinc-300 bg-white p-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
          placeholder='JSON body, e.g. {"action": "reboot"}'
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      )}
      <ErrorBox error={run.error} />
      {run.data && (
        <div className="space-y-1">
          <p className="text-xs text-zinc-500">
            HTTP {run.data.status} · rate limit remaining: {run.data.rate_limit_remaining ?? "?"}
          </p>
          <pre className="max-h-[60vh] overflow-auto rounded-md bg-zinc-100 p-3 text-xs dark:bg-zinc-900">
            {JSON.stringify(run.data.body, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
