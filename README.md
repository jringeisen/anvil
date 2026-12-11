# Anvil

A macOS desktop app for managing Laravel Forge accounts belonging to several clients, each with its own Forge API token.

**Stack:**
- Tauri 2, with a Rust core and a React 19 + TypeScript 7 UI built with Vite 8 and Tailwind 4.
- Forge API tokens are kept in the macOS Keychain.
- All Forge HTTP calls are made from Rust, so tokens never reach the webview.

## Download
**[Download the latest release](https://github.com/jringeisen/anvil/releases/latest)**, then open the `.dmg` and drag Anvil to Applications.

- Requires macOS 14 or later, on Apple Silicon or Intel (universal build).
- Signed and notarized by Apple, so it opens without Gatekeeper warnings.
- Anvil checks for updates itself, so you only download it once.

## Development
```sh
npm install
npm run tauri dev        # run the app
npm test                     # frontend unit tests (Vitest)
cd src-tauri && cargo test   # Rust unit tests (Forge client, store, site paths)
```

## Layout
- `src-tauri/src/forge/` is the Forge API client: auth, cursor pagination, a header-driven rate limiter and models.
- `src-tauri/src/commands.rs` holds the account and server Tauri commands; `site_commands.rs` holds deployments, the deploy script, `.env` and site commands.
- `src-tauri/src/store.rs` is the SQLite account metadata, stored in the app data directory.
- `src-tauri/src/secrets.rs` handles Keychain access.
- `src/routes/` contains the UI screens. `Explorer` is a dev-only raw API console.
- `docs/forge-openapi.json` is Forge's official OpenAPI spec, the source of truth for paths, bodies and scopes.
- `docs/forge-api-notes.md` lists the scopes each feature needs and which endpoints have been checked against the live API.

## Dependencies
Always use the latest stable versions. Add packages with `npm install <pkg>@latest` and `cargo add <crate>`. Run `npm outdated` and `cargo update` after each milestone.

## Releasing

Releases are built, signed with a Developer ID certificate, notarized and
published to [GitHub Releases](https://github.com/jringeisen/anvil/releases) from
a Mac, so signing secrets stay in the local Keychain:

```sh
scripts/release.sh 0.2.0 "What changed"
```

One-time setup (the script explains anything missing):

- A "Developer ID Application" certificate in your login keychain.
- Notarization credentials: an [app-specific password](https://account.apple.com) stored with
  `security add-generic-password -s anvil-notarization -a "<Apple ID email>" -w`.
- The updater signing key at `~/.tauri/anvil-updater.key`, with its password in the
  Keychain item `anvil-updater-key-password`. **Back this key up**: installed copies
  only accept updates signed with it.

Installed copies check `releases/latest/download/latest.json` shortly after launch and
every 6 hours, and offer "Install and restart" when a newer version is published.

## Menu bar

Anvil keeps an icon in the menu bar showing deploys in progress (with a count next
to the icon), clients, search and update checks. Closing the window hides Anvil to
the menu bar so deploys keep being watched; quit with ⌘Q or "Quit Anvil".

## License

[MIT](LICENSE)
