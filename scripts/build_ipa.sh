#!/usr/bin/env bash
# Build Nekora.ipa on macOS with Xcode.
# Requires: Xcode.app installed, xcodegen (optional; bundled fallback uses xcodebuild directly),
#           signing inputs as env vars (see docs/BUILD.md).
#
# Env vars (CI secrets):
#   BUILD_CERTIFICATE_BASE64   base64 of .p12 signing certificate
#   P12_PASSWORD               password for the p12
#   PROVISIONING_PROFILE_BASE64 base64 of .mobileprovision
#   TEAM_ID                    Apple Developer Team ID
#   IOS_BUNDLE_ID              bundle id (default club.nekora.app)
#   NEKORA_BASE_URL            backend base URL for the built app
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
IOS_DIR="$ROOT/ios"
PROJECT_NAME="Nekora"
APP_NAME="Nekora.app"
SCHEME="$PROJECT_NAME"
BUILD_DIR="$ROOT/build"
ARCHIVE_PATH="$BUILD_DIR/$SCHEME.xcarchive"
EXPORT_DIR="$BUILD_DIR/export"
IPA_PATH="$EXPORT_DIR/$PROJECT_NAME.ipa"
EXPORT_OPTIONS="$IOS_DIR/ExportOptions/ExportOptions.plist"

TEAM_ID="${TEAM_ID:-}"
BUNDLE_ID="${IOS_BUNDLE_ID:-club.nekora.app}"
NEKORA_BASE_URL="${NEKORA_BASE_URL:-http://localhost:8080}"

echo "=== Nekora IPA build ==="
echo "ROOT: $ROOT"
echo "Team ID: ${TEAM_ID:-<unset>}"
echo "Bundle ID: $BUNDLE_ID"
echo "Backend: $NEKORA_BASE_URL"

# 1. Install signing certificate + provisioning profile if secrets provided
setup_signing() {
  if [[ -n "${BUILD_CERTIFICATE_BASE64:-}" && -n "${P12_PASSWORD:-}" && -n "${PROVISIONING_PROFILE_BASE64:-}" ]]; then
    echo "--- Installing signing identity ---"
    mkdir -p "$HOME/Library/Keychains"
    security create-keychain -p "" build.keychain || true
    security unlock-keychain -p "" build.keychain || true
    echo "$BUILD_CERTIFICATE_BASE64" | base64 -D > /tmp/cert.p12
    security import /tmp/cert.p12 -k build.keychain -P "$P12_PASSWORD" -T /usr/bin/codesign || true
    security set-key-partition-list -S apple-tool:,apple: -s -k "" build.keychain || true
    echo "$PROVISIONING_PROFILE_BASE64" | base64 -D > "/tmp/profile.mobileprovision"
    mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles"
    cp /tmp/profile.mobileprovision "$HOME/Library/MobileDevice/Provisioning Profiles/"
    rm -f /tmp/cert.p12 /tmp/profile.mobileprovision
  else
    echo "--- No signing secrets provided: build will be UNSIGNED (archive only, cannot install on device) ---"
  fi
}

setup_signing

# 2. Generate Xcode project with XcodeGen if available
cd "$IOS_DIR"
if command -v xcodegen >/dev/null 2>&1; then
  echo "--- Running xcodegen ---"
  xcodegen generate
else
  echo "--- xcodegen not found: using existing/inline project (create via 'xcodegen generate' on a Mac) ---"
fi

# 3. Archive
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR" "$EXPORT_DIR"

echo "--- Archiving ---"
xcodebuild -scheme "$SCHEME" \
  -archivePath "$ARCHIVE_PATH" \
  -configuration Release \
  -sdk iphoneos \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" \
  NEKORA_BASE_URL="$NEKORA_BASE_URL" \
  archive || {
    echo "Archive failed. See logs above."
    exit 1
  }

# 4. Export IPA
echo "--- Exporting IPA ---"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist "$EXPORT_OPTIONS" || {
    echo "Export failed (likely unsigned / missing provisioning profile)."
    echo "Archive is at: $ARCHIVE_PATH"
    exit 1
  }

echo "=== IPA ready: $IPA_PATH ==="
ls -lh "$IPA_PATH"
