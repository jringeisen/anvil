# Forge API notes

The source of truth is Forge's OpenAPI spec, saved here as `docs/forge-openapi.json`. It was downloaded on 2026-12-10 from `https://forge.laravel.com/api/docs.openapi`, re-indented, and covers 160 paths. Re-download it whenever Forge ships changes. Per-endpoint docs are at `https://laravel.com/forge/docs/api-reference/<tag>/<operation>`.

Status column:
- **SPEC:** from the OpenAPI spec.
- **LIVE:** confirmed against a real token.

## Basics
| Fact | Value | Status |
|---|---|---|
| Base URL and auth | `https://forge.laravel.com/api`, `Authorization: Bearer <token>` | SPEC |
| Pagination | `page[size]` (default 30), `page[cursor]`, `meta.next_cursor`. A request for `page[size]=100` came back with `per_page` 30 | LIVE |
| Rate limit | 60 requests per minute per user; `X-RateLimit-Limit`, `-Remaining`, `-Reset` | docs |
| `X-RateLimit-Reset` format: epoch or seconds? | client handles both | TODO |
| Resource shape | `{id: "<string>", type, attributes, links}`. A top-level empty `links` comes back as `[]` | LIVE |
| Missing scope | HTTP 403 `{"message": "Invalid scope(s) provided."}` | LIVE |

## Token scopes Anvil needs
| Feature | Scopes |
|---|---|
| Add client and browse (required) | `organization:view`, `server:view` (and `user:view` to show the Forge user's name and email) |
| Deploys, deploy log, deploy script | `site:manage-deploys` (the deploy **log** needs it too) |
| Edit `.env` | `site:manage-environment` |
| Site commands | `site:manage-commands` |
| Reboot and restart services | `server:manage-services` |
| PHP versions and config | `server:manage-php` |
| Authorize Anvil's SSH key | `server:create-keys` (`server:delete-keys` to revoke) |
| Recipes, including OS updates | `recipe:view` (lists **and runs** them), `recipe:manage` (create and edit) |
| Background processes, scheduled jobs, databases, backups, monitors | `server:{create,delete}-{daemons,schedulers,databases,backups,monitors}` |
| Firewall | `server:manage-network` |
| Database-backup storage providers | `storage:manage` |
| Buckets (not in the API yet) | `resources:view`, `resources:{create,manage,delete}-buckets` |

## Key endpoints (all `orgs/{org}/...` unless noted)
| Purpose | Method and path | Body | Status |
|---|---|---|---|
| Current user | `GET user` (top level) | – | LIVE |
| Organizations | `GET orgs` (top level) | – | LIVE |
| Servers | `GET servers[/{id}]` | – | LIVE |
| Server action (reboot) | `POST servers/{id}/actions` | `{action}` | SPEC |
| Service action | `POST servers/{id}/services/{nginx,mysql,postgres,redis,supervisor}/actions` | `{action}` | SPEC |
| PHP restart and similar | `POST servers/{id}/services/php/actions` | `{action, version}` | SPEC |
| PHP | `servers/{id}/php/{versions,cli-version,site-version,opcache,...}` | – | SPEC |
| Deploy | `POST servers/{s}/sites/{id}/deployments` | none | SPEC |
| Deploy history and status | `GET .../deployments`, `.../deployments/status`, `.../deployments/{id}` | – | SPEC |
| Deploy log | `GET .../deployments/{id}/log` | – | SPEC |
| Deploy script | `GET/PUT .../deployments/script` | `{content, auto_source?}` | SPEC |
| Environment | `GET/PUT .../sites/{id}/environment` | `{environment, cache?, queues?, encryption_key?}` | SPEC |
| Site commands | `POST .../sites/{id}/commands`; output from `GET .../commands/{id}/output` | `{command}` | SPEC |
| SSH keys | `POST servers/{id}/ssh-keys` | `{name, key, user?}` | SPEC |
| Recipes | `POST recipes` | `{name, user: "root"\|"forge", script}` | SPEC |
| Recipe run | `POST recipes/{id}/runs`; output from `GET recipes/{id}/runs/{log}` | `{servers: [...], email?}` | SPEC |
| Storage providers (backup destinations) | `GET/POST storage-providers` | – | SPEC |

## Decisions this settles
- **OS updates:** recipes can run as `root`, so "OS package update" will be a root recipe run through the API. No sudo is needed over SSH.
- **SSH key:** the body is `{name, key, user}`. Anvil will register its key for `forge`.
- **Buckets:** the spec has **no** bucket endpoints. Only the `resources:*-buckets` scopes exist. These org paths also failed live: `buckets`, `resources/buckets`, `object-storage`, `storage/buckets`. Buckets stay deferred, with a "Manage in Forge" link, until Forge publishes the endpoints. When it does, re-download the spec and search it for `bucket`.

## Action values (from the spec's enums)
- **Server** `POST servers/{id}/actions`: `reboot` or `power-cycle`.
- **Services:** `reboot` means restart.
  - nginx, mysql and postgres accept `reboot` or `stop`.
  - redis and supervisor accept `reboot` only.
  - php accepts `reboot` or `reload`, plus a `version` such as `php84`.
- **PHP** installs use ids like `php84`. CLI and site defaults are set with `PUT php/{cli,site}-version {php_version: "8.4"}`.
- **Recipe runs** return 202 with no body. Runs appear in `GET recipes/{id}/runs`, which includes `server_id`, `status` and `output`.
- **OS updates:** Anvil keeps a root recipe named `Anvil: Update OS packages` in each org and rewrites its script when it differs. The script prints `ANVIL_REBOOT_REQUIRED` if `/var/run/reboot-required` exists.

## Server resources (from spec, not yet live-verified)
All of these are under `orgs/{org}/servers/{id}/`. A 403 on these screens names the missing scope.

| Screen | Path | List | Create / act | Delete |
|---|---|---|---|---|
| Processes | `background-processes` (+ `/{id}/actions`, `/{id}/log`) | server:view | server:create-daemons (also log) | server:delete-daemons |
| Scheduler | `scheduled-jobs` (+ `/{id}/output`) | server:view | server:create-schedulers | server:delete-schedulers |
| Databases | `database/schemas` (+ `/synchronizations`) | server:view | server:create-databases | server:delete-databases |
| DB users | `database/users` | server:view | server:create-databases | server:delete-databases |
| Backups | `database/backups` (+ `/{id}/instances`, `/instances/{b}/restores`) | server:view | server:create-backups (also instance list) | server:delete-backups |
| Monitors | `monitors` | server:view | server:create-monitors | server:delete-monitors |
| Firewall | `firewall-rules` | server:manage-network | server:manage-network | server:manage-network |

- Storage providers (backup destinations): `orgs/{org}/storage-providers`, needs `storage:manage`.
- **Database users carry no access info.** The resource has only name, status and timestamps. A PUT with `database_ids` therefore *replaces* access, so Anvil sends it only when "Replace database access" is ticked.
- Only background processes, database users and backup configs support PUT. Everything else is delete and re-create.
- Background processes have no `name` attribute in responses (it is accepted on create).

## Server events (LIVE, 2026-12-10)
- `GET servers/{id}/events?sort=-created_at&page[size]=10` returns `{description, ran_as, created_at, updated_at}` and has no status field.
- A service action, such as restarting nginx, produces one event (`"Restarting Nginx"`, `ran_as: root`) about 4 seconds after the request.
- That event is **never updated**: `updated_at` stays equal to `created_at`, and `GET events/{id}/output` stays `""`.
- So Anvil treats the new event appearing as completion. It means Forge ran the command on the server.

## Open questions
- [ ] The `X-RateLimit-Reset` format.
