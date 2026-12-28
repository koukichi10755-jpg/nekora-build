# Nekora — Architecture & Implementation Plan

Status: planning document (v1). Implementation is tracked in `docs/IMPLEMENTATION_STATUS.md`.
Language: English in code/docs; UI strings in Japanese + English.

## 1. What Nekora is

Nekora is an independent iOS 3D game client (SwiftUI + SceneKit) with its own backend
(Node.js, HTTP + WebSocket). It is a **clean-room** application: the Ferns IPA was analysed
as a reference only (screen flow, UI feel). No code, assets, trademarks or endpoints of
Ferns/Roblox are included or called.

Launch flow: Nekora → Login → Home → Game list → Swordfight details → green Play button → 3D arena.

## 2. System overview

```
┌──────────────────────────── iOS client (SwiftUI + SceneKit) ─────────────────────────────┐
│  App (NekoraApp)                                                                          │
│   ├─ APIClient (async/await, URLSession, Bearer token)                                    │
│   ├─ WebSocketClient (URLSessionWebSocketTask)  ── /ws?token=…  (multiplexed events)     │
│   ├─ SessionStore (token + profile, Keychain)                                             │
│   └─ Features                                                                            │
│        Login · Home · GameDetails · Settings · EmoteShop · Music · AIDance               │
│        · Voting · Chat · Voice · Avatar · Swordfight(SceneKit 3D)                          │
└───────────────────────────────────────────┬──────────────────────────────────────────────┘
                                            │ HTTP JSON + WSS
┌───────────────────────────────────────────▼──────────────────────────────────────────────┐
│                         Nekora server (Node.js, ESM, zero-framework)                      │
│  src/index.js            HTTP router + static /music /avatars + WS upgrade                │
│  src/store.js            JSON-file persistence (atomic write)                             │
│  src/auth.js             scrypt password hash, session tokens                             │
│  src/games.js            catalog, Condo filter, search, recommendations                   │
│  src/coins.js            ledger (server-authoritative), kill reward, emote reward+cooldown│
│  src/emotes.js           emote catalog, shop, purchase, equip, AI-dance emotes            │
│  src/music.js            track metadata, BPM analysis                                      │
│  src/dance.js            AI dance generator (deterministic, tempo-driven)                  │
│  src/social.js           chat, blocks, reports, settings                                  │
│  src/voice.js            voice signaling (signals only, no media relay)                   │
│  src/avatar.js           avatar config + public Roblox avatar lookup (best-effort)        │
│  src/game/room.js        authoritative 3D swordfight simulation (10 Hz tick)              │
│  src/game/matchmaking.js rooms, join by mode, seated players                             │
│  src/game/vote.js        mode voting per round, fair tie-break                            │
│  src/realtime.js         WS hub: auth, message envelopes, subscriptions                   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### Design rules (security / fairness)
- All value-changing operations (kill reward, emote reward, purchases, votes, round results) are computed **server-side**; the client can only *report intent* (e.g. "I swung"), never "I killed" or "give me coins".
- Coin ledger is append-only with `reason`, `refId`, `delta`; balance is derived. Idempotent `refId` prevents double-credit.
- Kill credit: server validates the attacker's sword swing (range, arc, cooldown) against the victim's position; the victim's client cannot grant coins.
- Emote reward (+200) requires: owned/equipped emote, in-game, cooldown 60 s per user, max 3 rewarded plays per match, server-side timer.
- Sessions: opaque 32-byte tokens, stored hashed; tokens expire (7 d).
- Passwords: scrypt with per-user salt (no plaintext).
- Chat: server-side profanity/condo filter; blocks are enforced server-side; reports stored.
- Rate limits: simple in-memory token buckets per user/IP for auth, chat, emote reward.

### Content filter (Condo exclusion)
Single module `src/contentFilter.js` used by: GET /games, GET /games/search, /games/recommended,
/games/recent, game detail, search-as-you-type. Rules: keyword list (English + variants),
category tag `condo`, room-type tag, description match; returns `isBlocked` + reason.
Blocked items never leave the server (defense in depth: filtering also applied at store level).

## 3. Data model (server/data/db.json)

```
{ users: [{ id, username, displayName, passwordHash, salt, coins, createdAt, settings, equippedEmote, ownedEmotes:[], blocked:[], reports:[] }],
  sessions: { tokenHash: { userId, expiresAt } },
  games: [{ id, title, description, tags:[], category, thumbnail, maxPlayers, mode:'swordfight', isCondo? }],
  emotes: [{ id, name, price, author, style, bpm, keyframes (from AI dance), ownedBy default false }],
  ledger: [{ id, userId, delta, reason, refId, at }],
  chat: [{ id, room, userId, text, at }],
  reports: [{ id, reporterId, targetId, text, at }],
  matches: [...] }
```

## 4. Realtime protocol (WebSocket, JSON)

Envelope: `{ "type": "...", "payload": { ... } }` (server→client) / same (client→server).
Client→server: `game.join`, `game.leave`, `game.input` (movement/swing), `emote.play`, `vote.cast`,
`chat.send`, `voice.signal`, `settings.update`.
Server→client: `hello`, `room.state` (10 Hz), `room.event` (kill, spawn, round, vote), `chat.message`,
`voice.signal`, `coins.update`, `emote.result`, `vote.state`, `error`.

### Swordfight simulation (authoritative, 3D)
World: arena 30×30, height tiers 0 / 2 / 4 with ramps; 6 spawn points; 8 players max.
Player state: position (x,y,z), yaw, hp, alive, respawnAt, lastSwingAt, kills, deaths.
Tick 10 Hz: apply inputs (move vector, yaw, swing), gravity/clamp to ground height,
sword swing = hit test: distance ≤ 2.6 m, vertical ≤ 1.8 m, angle within ±70° of facing,
cooldown 0.55 s; hit → victim hp −34, 3 hits kill. On kill: attacker +10 coins (ledger `kill`),
respawn after 3 s at a free spawn point; round ends after 90 s or first to 10 kills; winner bonus.

Modes (voted each round): 「クラシック」classic (sword only), 「スピード」speed (faster swing),
「ロイヤル」royale (last man standing scoring), 「チーム」team (2 teams). Tie-break: seeded
random using `sha256(roomId + round + joinedIds)` so it is reproducible and fair.

### AI dance generator
Input: track bpm, duration, style. Output: keyframe list (bone → time, euler angles) using a
deterministic PRNG seeded by trackId+style; beat-locked poses every beat (bob, sway, arm pumps,
spins per style), loop-safe (last frame == first). Stored as an emote (author "AI", price 0 or 150).
The client plays keyframes via SceneKit SCNAction; music plays in sync (AVAudioPlayer).

## 5. Music

Nine reference YouTube URLs are kept as *reference list only* (no download/extraction).
Actual audio: original tracks synthesised by `scripts/synth_music.py` (ffmpeg) → WAV/MP3 in
`server/data/music/`; each track has bpm, duration, style, and a matching AI dance.
The client `MusicService` streams `GET /music/:id.mp3`, exposes volume, play/pause, and
links the playing track to an emote (music-driven emote).

## 6. iOS client structure

```
ios/Nekora/
  App/NekoraApp.swift, RootView.swift
  Core/APIClient.swift, WebSocketClient.swift, SessionStore.swift
  Models/Models.swift
  Features/Login/LoginView.swift
  Features/Home/HomeView.swift, GameCard.swift
  Features/GameDetails/GameDetailView.swift
  Features/Settings/SettingsView.swift
  Features/Emotes/EmoteShopView.swift, EmotePlayerView.swift
  Features/Music/MusicPlayerView.swift
  Features/AIDance/AIDanceView.swift
  Features/Vote/VoteView.swift
  Features/Chat/ChatView.swift
  Features/Voice/VoiceView.swift
  Features/Avatar/AvatarView.swift
  Features/Swordfight/SwordfightView.swift, ArenaScene.swift
  Resources/Assets.xcassets, Info.plist
```
No third-party packages (no SPM) → fewer build risks. SceneKit/AVFoundation are system frameworks.

## 7. Build & delivery (no local Xcode assumed)

- `ios/project.yml` (XcodeGen) generates `Nekora.xcodeproj`.
- `.github/workflows/ios.yml`: macos-15 runner → `xcodegen generate` → `xcodebuild archive`
  (unsigned or with secrets) → `xcodebuild -exportArchive` → artifact `Nekora.ipa`.
- `scripts/build_ipa.sh` — same locally on any Mac.
- `ios/ExportOptions/ExportOptions.plist` — method `development` / `ad-hoc`.
- Signing requires (must be supplied as CI secrets, otherwise the workflow produces an
  **unsigned** archive/IPA that cannot install on a device):
  `BUILD_CERTIFICATE_BASE64` (.p12), `P12_PASSWORD`, `PROVISIONING_PROFILE_BASE64`, `TEAM_ID`,
  `IOS_BUNDLE_ID` (default `club.nekora.app`).
- Unsigned IPA can be sideloaded only via a 3rd-party signing service (user's own decision).

## 8. Implementation order (actual order of work)

1. Server: store, content filter, auth, games catalog → tests
2. Server: coins, emotes, shop, music, AI dance → tests
3. Server: game room simulation, voting, chat, voice signalling, reports → tests
4. Server: WS hub + HTTP entrypoint + music synthesis
5. iOS: models/API/WS, Login, Home, GameDetails (green Play), Settings
6. iOS: Swordfight SceneKit 3D + realtime, Voting, Chat, Voice, Emotes, Music, AI Dance, Avatar
7. Build pipeline (project.yml, workflow, script) + docs
8. Tests, status report, package

## 9. Honest limitations (also see IMPLEMENTATION_STATUS.md)

- No macOS/Xcode in this environment → the iOS app is written but **cannot be compiled here**;
  compilation/validation happens only in the macOS CI workflow or a Mac.
- Voice chat carries signalling only; audio media requires WebRTC (not bundled; iOS
  AVAudioEngine/SFU out of scope here). Mute/hide/report logic is implemented.
- Roblox avatar lookup uses only public endpoints and falls back to a local avatar if unavailable.
- Server persistence is a JSON file (fine for dev/demo; not for production scale).
