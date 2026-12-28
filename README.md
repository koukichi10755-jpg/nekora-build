# Nekora — iOS Game Client & Platform

Independent iOS game client (SwiftUI + SceneKit) with its own backend (Node.js, HTTP + WebSocket).
Built as a **clean-room** application: the Ferns IPA was analysed only as a UI/UX reference. No
Ferns/Roblox code, assets, trademarks or endpoints are included or called.

## Launch flow

**Nekora → Login → Home → Game list → Swordfight details → green Play button → 3D arena**

## What's implemented (honest status)

**Backend (implemented + unit-tested, 15/15 pass):**
- Auth: register/login/logout, scrypt password hashing, Bearer sessions
- Game catalog with **Condo-content exclusion** across list/search/recommendation/detail
- Coin ledger (server-authoritative): kill = +10 Coin, emote = +200 Coin (cooldown + match limit)
- Emote shop: browse, buy with Coin, equip
- Music: 4 original synthesised tracks + playback endpoints
- AI Emote generator: original tempo-locked dance routines (no copied choreography)
- Swordfight: authoritative 3D multiplayer arena, sword combat, rounds, respawn, scoring
- Mode voting with seeded fair tie-break
- Chat (server-filtered), Voice signalling, Mute Voice, Hide Chat
- Avatar settings + best-effort Roblox public avatar lookup
- Block / report / privacy settings

**iOS client (SwiftUI source written; not compiled here — no Xcode in this environment):**
Login, Home, Game Details with **green Play button**, Settings, Swordfight SceneKit 3D arena,
Emote shop, Music player, AI Emote generator, Chat, Voice, Avatar.

## Build & IPA

No macOS/Xcode in this environment → **Nekora.ipa is not built**. To produce a signed IPA:

```bash
cd nekora/ios && xcodegen generate
cd .. && export TEAM_ID="YOUR_TEAM_ID"
bash scripts/build_ipa.sh   # needs signing secrets for an installable IPA
```

CI: `.github/workflows/ios.yml` (macOS-15 runner). Required secrets: TEAM_ID,
BUILD_CERTIFICATE_BASE64, P12_PASSWORD, PROVISIONING_PROFILE_BASE64.

## Music (original — no YouTube extraction)

The 9 reference YouTube URLs are kept as reference material only. Audio: 4 original tracks
synthesised with ffmpeg (neon-groove 100bpm, pixel-spin 128bpm, kitsune-funk 140bpm,
moonlight-wave 112bpm), each with a matching AI dance.

## Backend quick start

```bash
cd nekora/server && npm ci && npm start   # :8080
python3 scripts/synth_music.py             # (re)generate music
npm test                                   # 15 unit tests
```

## Deliverables

- `server/` — backend + tests + music
- `ios/` — SwiftUI/SceneKit client source + project.yml
- `docs/ARCHITECTURE.md`, `docs/BUILD.md`, `docs/IMPLEMENTATION_STATUS.md`
- `scripts/build_ipa.sh`, `.github/workflows/ios.yml`

See `docs/IMPLEMENTATION_STATUS.md` for implemented vs unimplemented features and build constraints.
