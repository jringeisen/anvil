import { Channel, invoke } from "@tauri-apps/api/core";

export interface Account {
  id: number;
  label: string;
  color: string;
  forgeUserId: string;
  forgeUserName: string | null;
  forgeUserEmail: string | null;
  createdAt: number;
}

export interface Resource<A> {
  id: string;
  type: string;
  attributes: A & Record<string, unknown>;
}

export type Org = Resource<{ name?: string; slug?: string }>;
export type Server = Resource<{
  name?: string;
  ip_address?: string;
  provider?: string;
  php_version?: string;
  ssh_port?: number;
  region?: string;
  ubuntu_version?: string;
  type?: string;
  database_type?: string;
  connection_status?: string;
  is_ready?: boolean;
}>;

/** "php84" -> "8.4" */
export const phpLabel = (v?: string | null) => (v ? v.replace(/^php(\d)(\d+)$/, "$1.$2") : "—");
export type SiteStatus =
  | "installed" | "creating" | "removing" | "installing" | "uninstalling"
  | "deployed" | "never-deployed" | "deploying" | "failed" | "maintenance";

export type Site = Resource<{
  name?: string;
  status?: SiteStatus;
  url?: string;
  user?: string;
  https?: boolean;
  deployment_status?: string | null;
  quick_deploy?: boolean | null;
  zero_downtime_deployments?: boolean;
  repository?: { provider?: string; url?: string; branch?: string; status?: string } | null;
  maintenance_mode?: { enabled?: boolean; status?: string } | null;
  app_type?: unknown;
}>;

export type DeploymentStatus = "cancelled" | "deploying" | "failed" | "failed-build" | "finished" | "pending" | "queued";

export type Deployment = Resource<{
  commit?: { hash?: string | null; author?: string | null; message?: string | null; branch?: string | null } | null;
  type?: string;
  status?: DeploymentStatus;
  started_at?: string | null;
  ended_at?: string | null;
  created_at?: string;
}>;

export const deploymentInProgress = (s?: string | null) =>
  s === "deploying" || s === "pending" || s === "queued";

export type SiteCommand = Resource<{
  command?: string;
  status?: "waiting" | "running" | "finished" | "timeout" | "failed";
  exit_code?: number | null;
  error_output?: string | null;
  duration?: string;
  created_at?: string;
}>;

export const commandInProgress = (s?: string | null) => s === "waiting" || s === "running";

export type DeployScript = Resource<{ content?: string | null; auto_source?: boolean }>;

/** Identifies one site of one client account. */
export interface SiteRef {
  accountId: number;
  org: string;
  serverId: string;
  siteId: string;
}

export interface RawResponse {
  status: number;
  rate_limit_remaining: number | null;
  body: unknown;
}

export interface SshIdentity {
  publicKey: string;
  fingerprint: string;
  keyName: string;
}

export interface SshKeyStatus {
  keyId: string | null;
  status: string | null;
  user: string | null;
}

/** Which server to connect to, and as whom. Host and port are looked up from Forge in Rust. */
export interface SshTargetRef {
  accountId: number;
  org: string;
  serverId: string;
  user: string;
}

export type ServiceName = "server" | "nginx" | "php" | "mysql" | "postgres" | "redis" | "supervisor";
export type ServiceActionName = "reboot" | "power-cycle" | "stop" | "reload";

export type PhpVersion = Resource<{
  version?: string; // "8.4"
  binary_name?: string; // "php8.4"
  patch_version?: string | null;
  package_version?: string | null;
  status?: string;
}>;

export interface PhpOverview {
  versions: PhpVersion[];
  cli: PhpVersion | null;
  site: PhpVersion | null;
}

/** "8.4" -> "php84" */
export const phpId = (v: string) => `php${v.replace(".", "")}`;
export const PHP_RELEASES = ["8.5", "8.4", "8.3", "8.2", "8.1", "8.0", "7.4"];

export type Recipe = Resource<{ name?: string; script?: string; user?: string; created_at?: string; updated_at?: string }>;

export type RecipeRun = Resource<{
  server_id?: number;
  recipe_id?: number;
  status?: "waiting" | "running" | "finished" | "failed";
  output?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
}>;

export type ServerEvent = Resource<{
  description?: string;
  ran_as?: string | null;
  created_at?: string;
  updated_at?: string;
}>;

export interface SearchItem {
  accountId: number;
  org: string;
  kind: "server" | "site";
  id: string;
  serverId: string;
  name: string;
  detail?: string | null;
}

export type ResourceKind =
  | "background-processes"
  | "scheduled-jobs"
  | "databases"
  | "database-users"
  | "backups"
  | "monitors"
  | "firewall-rules";

/** Attributes vary per kind; screens read the fields they know. */
export type AnyResource = Resource<Record<string, unknown>>;

export interface OsUpdateRecipe {
  name: string;
  script: string;
  recipeId: string | null;
}

export const orgSlug = (o: Org) => o.attributes.slug ?? o.id;

export const api = {
  listAccounts: () => invoke<Account[]>("list_accounts"),
  addAccount: (label: string, color: string, token: string) =>
    invoke<Account>("add_account", { label, color, token }),
  updateAccount: (id: number, label: string, color: string) =>
    invoke<Account>("update_account", { id, label, color }),
  replaceToken: (id: number, token: string) => invoke<void>("replace_token", { id, token }),
  removeAccount: (id: number) => invoke<void>("remove_account", { id }),
  listOrgs: (accountId: number) => invoke<Org[]>("list_orgs", { accountId }),
  listServers: (accountId: number, org: string) =>
    invoke<Server[]>("list_servers", { accountId, org }),
  getServer: (accountId: number, org: string, serverId: string) =>
    invoke<Server>("get_server", { accountId, org, serverId }),
  listSites: (accountId: number, org: string, serverId: string) =>
    invoke<Site[]>("list_sites", { accountId, org, serverId }),
  getSite: (site: SiteRef) => invoke<Site>("get_site", { site }),
  listDeployments: (site: SiteRef) => invoke<Deployment[]>("list_deployments", { site }),
  deploySite: (site: SiteRef) => invoke<unknown>("deploy_site", { site }),
  deploymentStatus: (site: SiteRef) =>
    invoke<Resource<{ status?: string | null; started_at?: string | null }>>("deployment_status", { site }),
  resetDeploymentStatus: (site: SiteRef) => invoke<void>("reset_deployment_status", { site }),
  deploymentLog: (site: SiteRef, deploymentId: string) => invoke<string>("deployment_log", { site, deploymentId }),
  getDeployScript: (site: SiteRef) => invoke<DeployScript>("get_deploy_script", { site }),
  updateDeployScript: (site: SiteRef, content: string, autoSource?: boolean) =>
    invoke<void>("update_deploy_script", { site, content, autoSource: autoSource ?? null }),
  getEnvironment: (site: SiteRef) => invoke<string>("get_environment", { site }),
  updateEnvironment: (site: SiteRef, content: string) => invoke<void>("update_environment", { site, content }),
  listSiteCommands: (site: SiteRef) => invoke<SiteCommand[]>("list_site_commands", { site }),
  runSiteCommand: (site: SiteRef, command: string) => invoke<void>("run_site_command", { site, command }),
  siteCommandOutput: (site: SiteRef, commandId: string) =>
    invoke<string>("site_command_output", { site, commandId }),
  serverAction: (accountId: number, org: string, serverId: string, action: ServiceActionName) =>
    invoke<void>("server_action", { accountId, org, serverId, action }),
  serviceAction: (accountId: number, org: string, serverId: string, service: ServiceName, action: ServiceActionName, version?: string) =>
    invoke<void>("service_action", { accountId, org, serverId, service, action, version: version ?? null }),
  serverEvents: (accountId: number, org: string, serverId: string) =>
    invoke<ServerEvent[]>("server_events", { accountId, org, serverId }),
  serverEventOutput: (accountId: number, org: string, serverId: string, eventId: string) =>
    invoke<string>("server_event_output", { accountId, org, serverId, eventId }),
  phpOverview: (accountId: number, org: string, serverId: string) =>
    invoke<PhpOverview>("php_overview", { accountId, org, serverId }),
  installPhp: (accountId: number, org: string, serverId: string, version: string, cliDefault: boolean, siteDefault: boolean) =>
    invoke<void>("install_php", { accountId, org, serverId, version, cliDefault, siteDefault }),
  setPhpDefault: (accountId: number, org: string, serverId: string, kind: "cli" | "site", version: string) =>
    invoke<void>("set_php_default", { accountId, org, serverId, kind, version }),
  listRecipes: (accountId: number, org: string) => invoke<Recipe[]>("list_recipes", { accountId, org }),
  saveRecipe: (accountId: number, org: string, recipe: { id?: string; name: string; user: string; script: string }) =>
    invoke<unknown>("save_recipe", {
      accountId,
      org,
      recipeId: recipe.id ?? null,
      name: recipe.name,
      user: recipe.user,
      script: recipe.script,
    }),
  deleteRecipe: (accountId: number, org: string, recipeId: string) =>
    invoke<void>("delete_recipe", { accountId, org, recipeId }),
  runRecipe: (accountId: number, org: string, recipeId: string, serverIds: string[]) =>
    invoke<void>("run_recipe", { accountId, org, recipeId, serverList: serverIds }),
  recipeRuns: (accountId: number, org: string, recipeId: string) =>
    invoke<RecipeRun[]>("recipe_runs", { accountId, org, recipeId }),
  osUpdateRecipe: (accountId: number, org: string) => invoke<OsUpdateRecipe>("os_update_recipe", { accountId, org }),
  runOsUpdate: (accountId: number, org: string, serverIds: string[]) =>
    invoke<string>("run_os_update", { accountId, org, serverList: serverIds }),
  search: (query: string) => invoke<SearchItem[]>("search", { query }),
  rebuildSearchIndex: () => invoke<{ items: number; errors: string[] }>("rebuild_search_index"),
  serverResources: (accountId: number, org: string, serverId: string, kind: ResourceKind) =>
    invoke<AnyResource[]>("server_resources", { accountId, org, serverId, kind }),
  createServerResource: (accountId: number, org: string, serverId: string, kind: ResourceKind, body: object) =>
    invoke<unknown>("create_server_resource", { accountId, org, serverId, kind, body }),
  updateServerResource: (accountId: number, org: string, serverId: string, kind: ResourceKind, id: string, body: object) =>
    invoke<unknown>("update_server_resource", { accountId, org, serverId, kind, id, body }),
  deleteServerResource: (accountId: number, org: string, serverId: string, kind: ResourceKind, id: string) =>
    invoke<void>("delete_server_resource", { accountId, org, serverId, kind, id }),
  serverResourceAction: (accountId: number, org: string, serverId: string, kind: ResourceKind, id: string, action: string) =>
    invoke<void>("server_resource_action", { accountId, org, serverId, kind, id, action }),
  serverResourceText: (accountId: number, org: string, serverId: string, kind: ResourceKind, id: string) =>
    invoke<string>("server_resource_text", { accountId, org, serverId, kind, id }),
  syncDatabases: (accountId: number, org: string, serverId: string) =>
    invoke<void>("sync_databases", { accountId, org, serverId }),
  backupInstances: (accountId: number, org: string, serverId: string, configId: string) =>
    invoke<AnyResource[]>("backup_instances", { accountId, org, serverId, configId }),
  runBackup: (accountId: number, org: string, serverId: string, configId: string) =>
    invoke<void>("run_backup", { accountId, org, serverId, configId }),
  restoreBackup: (accountId: number, org: string, serverId: string, configId: string, backupId: string, databaseId: number) =>
    invoke<void>("restore_backup", { accountId, org, serverId, configId, backupId, databaseId }),
  deleteBackup: (accountId: number, org: string, serverId: string, configId: string, backupId: string) =>
    invoke<void>("delete_backup", { accountId, org, serverId, configId, backupId }),
  storageProviders: (accountId: number, org: string) => invoke<AnyResource[]>("storage_providers", { accountId, org }),
  sshIdentity: () => invoke<SshIdentity>("ssh_identity"),
  sshKeyStatus: (accountId: number, org: string, serverId: string) =>
    invoke<SshKeyStatus>("ssh_key_status", { accountId, org, serverId }),
  authorizeSshKey: (t: SshTargetRef) => invoke<void>("authorize_ssh_key", { ...t }),
  terminalOpen: (
    t: SshTargetRef,
    cols: number,
    rows: number,
    onData: Channel<ArrayBuffer>,
    onExit: Channel<{ code: number | null }>,
  ) => invoke<number>("terminal_open", { ...t, cols, rows, onData, onExit }),
  terminalWrite: (id: number, data: string) => invoke<void>("terminal_write", { id, data }),
  terminalResize: (id: number, cols: number, rows: number) => invoke<void>("terminal_resize", { id, cols, rows }),
  terminalClose: (id: number) => invoke<void>("terminal_close", { id }),
  openInTerminalApp: (t: SshTargetRef) => invoke<void>("open_in_terminal_app", { ...t }),
  apiRequest: (accountId: number, method: string, path: string, body?: unknown) =>
    invoke<RawResponse>("api_request", { accountId, method, path, body: body ?? null }),
};
