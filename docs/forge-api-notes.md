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

## Open questions
- [ ] The allowed `action` values for `ServerActionRequest` and the service actions (see `components.schemas` in the spec).
- [ ] The `X-RateLimit-Reset` format.
