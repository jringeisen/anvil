/**
 * Which queries survive a restart. Only list data that's safe at rest and
 * useful to show instantly: orgs, servers, a server's record and its sites.
 * Never env files, deploy scripts, logs or command output.
 */
export function shouldPersist(key: readonly unknown[]): boolean {
  const [root] = key;
  if (root === "orgs" || root === "servers") return true;
  // ["server", accountId, org, serverId] and ["server", accountId, org, serverId, "sites"]
  if (root === "server") return key.length === 4 || (key.length === 5 && key[4] === "sites");
  return false;
}

/** True for any cached query that belongs to one account (key[1] is the account id). */
export const belongsToAccount = (key: readonly unknown[], accountId: number) => key[1] === accountId;
