import { Link, Navigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, orgSlug, type Account } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { Button, ErrorBox, Loading } from "../components/ui";

export function AccountHome() {
  const account = useCurrentAccount();
  const orgs = useQuery({
    queryKey: ["orgs", account?.id],
    queryFn: () => api.listOrgs(account!.id),
    enabled: !!account,
  });

  if (!account) return <Loading />;
  // Most clients have a single organization: go straight to its servers.
  if (orgs.data?.length === 1) {
    return <Navigate replace to={`/accounts/${account.id}/orgs/${orgSlug(orgs.data[0])}/servers`} />;
  }

  return (
    <div className="space-y-6 p-6">
      <AccountHeader account={account} />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-zinc-500">Organizations</h2>
        {orgs.isLoading && <Loading />}
        <ErrorBox error={orgs.error} />
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {orgs.data?.map((o) => (
            <li key={o.id}>
              <Link
                className="block px-4 py-3 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800"
                to={`/accounts/${account.id}/orgs/${orgSlug(o)}/servers`}
              >
                <span className="font-medium">{o.attributes.name ?? orgSlug(o)}</span>
                <span className="ml-2 text-zinc-500">{orgSlug(o)}</span>
              </Link>
            </li>
          ))}
          {orgs.data?.length === 0 && <li className="px-4 py-3 text-sm text-zinc-500">No organizations found for this token.</li>}
        </ul>
      </section>
      <div className="flex gap-2">
        {import.meta.env.DEV && (
          <Link to={`/accounts/${account.id}/explorer`}>
            <Button variant="ghost">API explorer</Button>
          </Link>
        )}
        <Link to={`/accounts/${account.id}/settings`}>
          <Button variant="ghost">Client settings</Button>
        </Link>
      </div>
    </div>
  );
}

export function AccountHeader({ account, subtitle }: { account: Account; subtitle?: string }) {
  return (
    <header className="flex items-center gap-3">
      <span className="size-3 rounded-full" style={{ background: account.color }} />
      <div>
        <h1 className="text-lg font-semibold">{account.label}</h1>
        <p className="text-xs text-zinc-500">
          {subtitle ?? [account.forgeUserName, account.forgeUserEmail].filter(Boolean).join(" · ")}
        </p>
      </div>
    </header>
  );
}
