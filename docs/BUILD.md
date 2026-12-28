# Nekora — Build & Signing Guide

This project is built on macOS with Xcode. The Linux/CI environment used to write this code
cannot compile or sign iOS apps, so the **actual IPA is produced by GitHub Actions (macOS-15 runner)**
or locally on a Mac.

## Prerequisites (Mac)
- Xcode 15.4+ (macOS 14+)
- `xcodegen` (optional): `brew install xcodegen`
- Apple Developer account with a valid **Team ID**, signing certificate (.p12) and
  provisioning profile for bundle id `club.nekora.app`.

## Build locally

```bash
cd nekora/ios
xcodegen generate            # creates Nekora.xcodeproj
cd ..                        # repo root
export TEAM_ID="YOUR_TEAM_ID"
export IOS_BUNDLE_ID="club.nekora.app"
export NEKORA_BASE_URL="https://your-backend.example.com"
bash scripts/build_ipa.sh
```

The IPA appears at `nekora/build/export/Nekora.ipa`.

## CI (GitHub Actions)

`.github/workflows/ios.yml` runs on `macos-15`:
1. `backend-test` — Node.js backend tests on ubuntu-22.04
2. `ios-build` — archive + export IPA on macOS-15

### Required CI secrets
| Secret | Meaning |
|---|---|
| `TEAM_ID` | Apple Developer Team ID (e.g. `ABCD12EFGH`) |
| `BUILD_CERTIFICATE_BASE64` | base64-encoded `.p12` signing certificate |
| `P12_PASSWORD` | password for the `.p12` |
| `PROVISIONING_PROFILE_BASE64` | base64-encoded `.mobileprovision` |
| `IOS_BUNDLE_ID` | bundle id, default `club.nekora.app` |
| `NEKORA_BASE_URL` | backend base URL the app connects to |

If signing secrets are **not** provided, `build_ipa.sh` still produces an **unsigned archive** that
cannot be installed on a real iPhone. You must supply the secrets above to get an installable IPA.

## Installing on iPhone
- **Development/Ad-Hoc**: install via Xcode → Devices, or use Apple Configurator / TestFlight.
- Unsigned IPA: cannot be installed directly; use a personal signing service at your own risk.

## Backend
Run locally for development:

```bash
cd nekora/server
npm ci
npm start      # :8080 HTTP + WS
```

Synthesise original music tracks (ffmpeg) before serving audio:

```bash
python3 nekora/scripts/synth_music.py   # creates data/music/*.mp3
```

## Status (honest)
- iOS client source: written, **not compiled** in this environment (no Xcode).
- Backend: implemented and unit-tested (15 tests pass on Node 22).
- IPA: buildable only on macOS with Xcode + signing secrets.
- Voice chat: signalling implemented; media relay (WebRTC/SFU) is out of scope.
- Real-device testing: must be done on the user's Mac/iPhone.