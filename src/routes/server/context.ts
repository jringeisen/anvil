import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useCurrentAccount } from "../Layout";
import type { ConfirmTarget } from "../../components/ConfirmModal";

/** The current account, server and a confirm target, for server tabs. */
export function useServer() {
  const account = useCurrentAccount();
  const { org = "", serverId = "" } = useParams();
  const server = useQuery({
    queryKey: ["server", account?.id, org, serverId],
    queryFn: () => api.getServer(account!.id, org, serverId),
    enabled: !!account,
  });
  const name = server.data?.attributes.name ?? serverId;
  const target: ConfirmTarget | undefined = account && { account, org, server: name };
  return { account, org, serverId, server, name, target };
}

export const serverKey = (accountId: number | undefined, org: string, serverId: string, ...rest: string[]) => [
  "server",
  accountId,
  org,
  serverId,
  ...rest,
];
