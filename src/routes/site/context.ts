import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, type SiteRef } from "../../lib/api";
import { useCurrentAccount } from "../Layout";
import type { ConfirmTarget } from "../../components/ConfirmModal";

/** Everything a site tab needs: the account, a SiteRef, the site, its server, and a confirm target. */
export function useSite() {
  const account = useCurrentAccount();
  const { org = "", serverId = "", siteId = "" } = useParams();
  const ref: SiteRef | undefined = account ? { accountId: account.id, org, serverId, siteId } : undefined;

  const site = useQuery({
    queryKey: ["site", account?.id, org, serverId, siteId],
    queryFn: () => api.getSite(ref!),
    enabled: !!ref,
  });
  const server = useQuery({
    queryKey: ["server", account?.id, org, serverId],
    queryFn: () => api.getServer(account!.id, org, serverId),
    enabled: !!account,
  });

  const target: ConfirmTarget | undefined = account && {
    account,
    org,
    server: server.data?.attributes.name ?? serverId,
    site: site.data?.attributes.name ?? siteId,
  };

  return { account, ref, site, server, target, org, serverId, siteId };
}

/** Stable query key prefix for one site. */
export const siteKey = (ref: SiteRef | undefined, ...rest: string[]) => [
  "site",
  ref?.accountId,
  ref?.org,
  ref?.serverId,
  ref?.siteId,
  ...rest,
];
