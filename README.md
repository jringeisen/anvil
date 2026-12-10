# Anvil

A macOS desktop app for managing Laravel Forge accounts belonging to several clients, each with its own Forge API token.

**Stack:**
- Tauri 2, with a Rust core and a React 19 + TypeScript 7 UI built with Vite 8 and Tailwind 4.
- Forge API tokens are kept in the macOS Keychain.
- All Forge HTTP calls are made from Rust, so tokens never reach the webview.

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
