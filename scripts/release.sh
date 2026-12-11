#!/usr/bin/env bash
# Build, sign, notarize and publish an Anvil release to GitHub Releases.
#
#   scripts/release.sh 0.2.0 "What changed"
#
# Runs on your Mac so signing secrets never leave your Keychain:
#   - Developer ID certificate: found in your login keychain automatically.
#   - Notarization: an app-specific password stored once with
#       security add-generic-password -s anvil-notarization -a "<your Apple ID email>" -w
#     (create the password at https://account.apple.com → Sign-In and Security → App-Specific Passwords).
#   - Updater key: ~/.tauri/anvil-updater.key, its password in Keychain item "anvil-updater-key-password".
#     Back up that key file: without it, installed copies can't receive updates.
set -euo pipefail

VERSION="${1:-}"
NOTES="${2:-}"
REPO="jringeisen/anvil"
TARGET="universal-apple-darwin"
cd "$(dirname "$0")/.."

die() { echo "error: $*" >&2; exit 1; }
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "usage: scripts/release.sh X.Y.Z [notes]"
[[ -z "$(git status --porcelain)" ]] || die "working tree has uncommitted changes"
[[ "$(git branch --show-current)" == "main" ]] || die "release from main"
git rev-parse "v$VERSION" >/dev/null 2>&1 && die "tag v$VERSION already exists"
gh auth status >/dev/null 2>&1 || die "run: gh auth login"

# --- Secrets from the Keychain ---------------------------------------------------
IDENTITY=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)
[[ -n "$IDENTITY" ]] || die "no 'Developer ID Application' certificate in your keychain"
TEAM_ID=$(sed -n 's/.*(\([A-Z0-9]*\))$/\1/p' <<<"$IDENTITY")
APPLE_ID=$(security find-generic-password -s anvil-notarization 2>/dev/null | sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p') \
  || true
[[ -n "$APPLE_ID" ]] || die 'store notarization credentials first: security add-generic-password -s anvil-notarization -a "<Apple ID email>" -w'
KEY_FILE="$HOME/.tauri/anvil-updater.key"
[[ -f "$KEY_FILE" ]] || die "updater key missing: $KEY_FILE"

export APPLE_SIGNING_IDENTITY="$IDENTITY"
export APPLE_ID APPLE_TEAM_ID="$TEAM_ID"
APPLE_PASSWORD=$(security find-generic-password -s anvil-notarization -a "$APPLE_ID" -w)
export APPLE_PASSWORD
TAURI_SIGNING_PRIVATE_KEY=$(cat "$KEY_FILE")
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -s anvil-updater-key-password -a anvil -w)
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD

# --- Version bump (committed only once the build succeeds) -----------------------
node -e '
  const fs = require("fs"), v = process.argv[1];
  for (const f of ["package.json", "src-tauri/tauri.conf.json"]) {
    const j = JSON.parse(fs.readFileSync(f, "utf8")); j.version = v;
    fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
  }' "$VERSION"
# First `version = ` line in Cargo.toml is the package's own.
perl -0pi -e "s/^version = \".*?\"/version = \"$VERSION\"/m" src-tauri/Cargo.toml
grep -q "^version = \"$VERSION\"" src-tauri/Cargo.toml || die "could not bump Cargo.toml"
trap 'git checkout -- package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock 2>/dev/null; echo "release aborted; version bump reverted" >&2' ERR
npm install --package-lock-only --silent

# --- Test, build, sign, notarize --------------------------------------------------
npm test
(cd src-tauri && cargo test --quiet)
rustup target list --installed | grep -q x86_64-apple-darwin || rustup target add x86_64-apple-darwin
rustup target list --installed | grep -q aarch64-apple-darwin || rustup target add aarch64-apple-darwin
npm run tauri build -- --target "$TARGET"

BUNDLE="src-tauri/target/$TARGET/release/bundle"
OUT="$(mktemp -d)"
cp "$BUNDLE/macos/Anvil.app.tar.gz" "$OUT/Anvil_${VERSION}_universal.app.tar.gz"
cp "$BUNDLE"/dmg/*.dmg "$OUT/Anvil_${VERSION}_universal.dmg"
SIG=$(cat "$BUNDLE/macos/Anvil.app.tar.gz.sig")
URL="https://github.com/$REPO/releases/download/v$VERSION/Anvil_${VERSION}_universal.app.tar.gz"

# Updater manifest: one universal build serves both architectures.
node -e '
  const [v, notes, sig, url, out] = process.argv.slice(1);
  const p = { signature: sig, url };
  require("fs").writeFileSync(out, JSON.stringify({
    version: v, notes, pub_date: new Date().toISOString(),
    platforms: { "darwin-aarch64": p, "darwin-x86_64": p },
  }, null, 2));' "$VERSION" "$NOTES" "$SIG" "$URL" "$OUT/latest.json"

# Sanity: the app must be signed with Developer ID and notarized (stapled).
spctl -a -vv "$BUNDLE/macos/Anvil.app" 2>&1 | grep -q "source=Notarized Developer ID" \
  || die "Anvil.app is not accepted by Gatekeeper as notarized"

# --- Publish ------------------------------------------------------------------------
trap - ERR
git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
# The version may already match (e.g. the first release), leaving nothing to commit.
git diff --cached --quiet || git commit -q -m "Release v$VERSION"
git tag -a "v$VERSION" -m "Anvil $VERSION"
git push -q origin main "v$VERSION"
gh release create "v$VERSION" --repo "$REPO" --title "Anvil $VERSION" --notes "${NOTES:-Anvil $VERSION}" \
  "$OUT/Anvil_${VERSION}_universal.dmg" "$OUT/Anvil_${VERSION}_universal.app.tar.gz" "$OUT/latest.json"
echo "Released v$VERSION: https://github.com/$REPO/releases/tag/v$VERSION"
