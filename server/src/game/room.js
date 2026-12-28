// Server-authoritative Swordfight simulation.
// 3D arena, sword combat, rounds, respawn, scoring, mode voting.
// The client never decides outcomes: it sends input intents and the server simulates.
import { awardKill } from '../coins.js';

export const TICK_MS = 100;            // 10 Hz
export const MAP_SIZE = 30;            // arena extends -15..+15 on x/z
export const SWORD_RANGE = 2.6;
export const SWORD_HEIGHT = 1.8;
export const SWORD_COOLDOWN_MS = 550;
export const HIT_DAMAGE = 34;          // 3 hits = death (100 hp)
export const MAX_PLAYERS = 8;
export const ROUND_SECONDS = 90;
export const KILL_TARGET = 10;
export const RESPAWN_MS = 3000;
export const MATCH_POINTS = 12;        // first player to this many kills wins the match

// Arena height tiers (y = 0 ground, 2 mid tier, 4 raised tier) with ramps.
export const TIERS = [
  { dx: -10, dz: -10, r: 5, y: 2 },   // elevated platforms
  { dx: 10, dz: 10, r: 5, y: 2 },
  { dx: 0, dz: -10, r: 6, y: 4 },
  { dx: 10, dz: -10, r: 3, y: 4 }
];

// Spawn points spread around the arena on various tiers.
export const SPAWN_POINTS = [
  { x: -6, z: -6, y: 0, yaw: 0.8 },
  { x: 6, z: -6, y: 0, yaw: -0.8 },
  { x: -6, z: 6, y: 0, yaw: 2.4 },
  { x: 6, z: 6, y: 0, yaw: -2.4 },
  { x: 0, z: -10, y: 4, yaw: 0 },
  { x: -10, z: -10, y: 2, yaw: 0.4 },
  { x: 10, z: 10, y: 2, yaw: -2.2 },
  { x: 10, z: -10, y: 4, yaw: -1.2 }
];

export const MODES = [
  { id: 'classic', name: 'クラシック', description: '剣のみの通常ルール', durationSec: 90 },
  { id: 'speed', name: 'スピード', description: '剣が高速になる速攻ルール', durationSec: 75 },
  { id: 'royale', name: 'ロイヤル', description: '最後まで生き残るスコア重視', durationSec: 120 },
  { id: 'team', name: 'チーム', description: '2チームに分かれて戦う', durationSec: 120 }
];

const VOTE_TIME_MS = 15000;

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/** Height of the ground at (x, z): returns tier height if inside a tier disc, else 0. */
export function groundHeightAt(x, z) {
  let h = 0;
  for (const t of TIERS) {
    const dx = x - t.dx, dz = z - t.dz;
    if (dx * dx + dz * dz <= t.r * t.r) h = Math.max(h, t.y);
  }
  return h;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function buildState(roomId, modeId, seed = 'default') {
  const mode = MODES.find((m) => m.id === modeId) || MODES[0];
  return {
    roomId,
    game: 'swordfight',
    modeId: mode.id,
    modeName: mode.name,
    phase: 'lobby',             // lobby | voting | playing | intermission | ended
    players: {},                // userId -> player
    list: [],                   // userId[] (joined order)
    scores: {},                 // userId -> { kills, deaths }
    round: 0,
    roundEndsAt: 0,
    worker: null,
    vote: null,                 // active vote state
    winner: null,
    seed,
    startedAt: 0,
    matchWinnerId: null
  };
}

export class SwordfightRoom {
  constructor({ roomId, store, modeId = 'classic', seed }) {
    this.roomId = roomId;
    this.store = store;
    this.s = buildState(roomId, modeId, seed);
  this.killSeq = 0;
    this._listeners = null;
    this._callbacks = {};       // client message push (set by the hub)
    this._onEvent = null;       // (userId, event) for realtime fan-out — kept for compatibility
  }

  /** Multiple listeners can be registered; the hub and the test logger coexist. */
  onEvent(fn) {
    if (!this._listeners) this._listeners = [];
    this._listeners.push(fn);
  }

  emitEvent(userId, type, payload) {
    if (this._onEvent) this._onEvent(userId, type, payload);
    if (this._listeners) for (const fn of this._listeners) fn(userId, type, payload);
  }
  broadcast(type, payload) {
    for (const id of this.s.list) this.emitEvent(id, type, payload);
  }

  // ---- lifecycle ----
  start() {
    if (!this.worker) {
      this.worker = setInterval(() => this.tick(), TICK_MS);
      this.worker.unref?.(); // don't keep the process alive solely for the room
    }
    this.broadcast('room.state', this.publicState());
  }

  stop() {
    if (this.worker) { clearInterval(this.worker); this.worker = null; }
  }

  join(userId, username, displayName) {
    const p = this.s.players[userId];
    if (p) return { ok: true };
    if (this.s.list.length >= MAX_PLAYERS) return { ok: false, error: 'room_full' };
    this.s.list.push(userId);
    this.s.scores[userId] = { kills: 0, deaths: 0 };
    this.s.players[userId] = {
      id: userId, username, displayName,
      x: 0, y: 0, z: 0, yaw: 0,
      vx: 0, vz: 0, hp: 100, alive: false,
      kills: 0, deaths: 0,
      lastSwingAt: 0, lastHitAt: 0,
      respawnAt: 0, lastDamageSrc: null,
      team: null, swingAnim: false
    };
    this.spawn(this.s.players[userId]);
    this.start();
    this.broadcast('room.playerList', this.playerList());
    return { ok: true };
  }

  leave(userId) {
    const p = this.s.players[userId];
    if (!p) return;
    this.s.players[userId] = undefined;
    delete this.s.players[userId];
    this.s.list = this.s.list.filter((id) => id !== userId);
    delete this.s.scores[userId];
    if (this.s.list.length === 0) this.stop();
    this.broadcast('room.playerList', this.playerList());
    this.broadcast('room.state', this.publicState());
  }

  spawn(p) {
    const free = SPAWN_POINTS.filter((spt) => {
      for (const id of this.s.list) {
        const o = this.s.players[id];
        if (o && o.alive && dist(o, spt) < 1.6) return false;
      }
      return true;
    });
    const spt = free[this.s.list.indexOf(p.id) % free.length] || SPAWN_POINTS[0];
    p.x = spt.x; p.z = spt.z; p.y = spt.y; p.yaw = spt.yaw;
    p.hp = 100; p.alive = true; p.respawnAt = 0;
    this.emitEvent(p.id, 'room.spawn', { x: p.x, y: p.y, z: p.z, yaw: p.yaw, modeId: this.s.modeId });
  }

  kill(p, killerId) {
    p.alive = false;
    p.hp = 0;
    p.deaths += 1;
    p.respawnAt = Date.now() + RESPAWN_MS;
    this.s.scores[p.id].deaths += 1;
    if (killerId && killerId !== p.id) {
      const k = this.s.players[killerId];
      if (k) {
        k.kills += 1;
        this.s.scores[killerId].kills += 1;
        this.broadcast('room.kill', {
          killerId, victimId: p.id, killerName: k.displayName, victimName: p.displayName,
          killerKills: k.kills, victimDeaths: p.deaths, round: this.s.round,
          attackerX: k.x, attackerZ: k.z
        });
        return killerId;
      }
    }
    this.broadcast('room.kill', { killerId: null, victimId: p.id, victimName: p.displayName, round: this.s.round });
    return null;
  }

  // ---- simulation tick ----
  tick() {
    const s = this.s;
    if (s.phase === 'lobby' && s.list.length >= 2) this.beginRound();
    if (s.phase === 'voting') this.tickVoting();
    if (s.phase === 'intermission') this.tickIntermission();
    if (s.phase !== 'playing') return;

    if (Date.now() >= s.roundEndsAt) { this.endRound(); return; }

    const now = Date.now();
    for (const id of s.list) {
      const p = s.players[id];
      if (!p) continue;
      // respawn
      if (!p.alive && now >= p.respawnAt) this.spawn(p);

      // movement (from input applied between ticks: p.vx, p.vz persistent velocity)
      if (p.alive) {
        const speed = (s.modeId === 'speed' ? 9 : 7.5);
        p.x = clamp(p.x + p.vx * (TICK_MS / 1000) * speed, -14.5, 14.5);
        p.z = clamp(p.z + p.vz * (TICK_MS / 1000) * speed, -14.5, 14.5);
        p.y = groundHeightAt(p.x, p.z);
      }
    }
    this.broadcast('room.state', this.publicState());
  }

  // ---- input handling (called from hub between ticks) ----
  handleInput(userId, input) {
    const s = this.s;
    const p = s.players[userId];
    if (!p || !p.alive) return;
    if (input.type === 'move') {
      // Convention (matches SceneKit): yaw 0 → forward is -Z. Positive yaw rotates
      // toward +X. Input is local-space: mx = right, mz = forward.
      const yaw = Number(input.yaw ?? p.yaw);
      p.yaw = yaw;
      const mx = clamp(Number(input.mx) || 0, -1, 1);
      const mz = clamp(Number(input.mz) || 0, -1, 1);
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      // right = (cos, 0, -sin), forward = (-sin, 0, -cos)
      p.vx = mx * cos - mz * sin;
      p.vz = -mx * sin - mz * cos;
    } else if (input.type === 'stop') {
      p.vx = 0; p.vz = 0;
    } else if (input.type === 'swing') {
      const now = Date.now();
      const cooldown = s.modeId === 'speed' ? 350 : SWORD_COOLDOWN_MS;
      if (now - p.lastSwingAt >= cooldown) {
        p.lastSwingAt = now;
        p.swingAnim = true;
        this.broadcast('room.swing', { userId, x: p.x, y: p.y, z: p.z, yaw: p.yaw, t: now });
        this.resolveSwing(userId, now);
      }
    }
  }

  resolveSwing(attackerId, now) {
    const s = this.s;
    const a = s.players[attackerId];
    if (!a) return;
    let hit = null;
    for (const id of s.list) {
      const v = s.players[id];
      if (!v || id === attackerId || !v.alive) continue;
      const d = dist(a, v);
      const dy = Math.abs(v.y - a.y);
      if (d <= SWORD_RANGE + 0.6 && dy <= SWORD_HEIGHT + 0.5) {
        // facing check: victim within ±70° of attacker facing.
        // Bearing from the -Z forward axis: yaw 0 faces (0,0,-1).
        const dx = v.x - a.x, dz = v.z - a.z;
        const bearing = Math.atan2(dx, -dz);
        let diff = Math.abs(bearing - a.yaw);
        while (diff > Math.PI) diff = Math.abs(diff - 2 * Math.PI);
        if (diff < 1.22) { hit = v; break; }
      }
    }
    if (hit) {
      const dmg = s.modeId === 'royale' ? 40 : HIT_DAMAGE;
      hit.hp -= dmg;
      hit.lastHitAt = now;
      hit.lastDamageSrc = attackerId;
      this.broadcast('room.hit', { victimId: hit.id, attackerId, hp: Math.max(0, Math.round(hit.hp)), dmg });
      if (hit.hp <= 0) {
        const killerId = this.kill(hit, attackerId);
        if (killerId && killerId !== hit.id) {
          this.killSeq += 1;
          // Coin reward: credited here (server-authoritative) AND announced via the event system
          // so that RealtimeHub (if attached) can push coins.update to clients.
          this.emitEvent('system', 'game.killForCredit', {
            killerId, victimId: hit.id, matchId: this.roomId, round: s.round, seq: this.killSeq
          });
          const creditRes = awardKill(this.store, { killerId, victimId: hit.id, matchId: this.roomId, round: s.round, seq: this.killSeq });
          this.emitEvent(killerId, 'room.killReward', { ok: creditRes.ok, balance: creditRes.balance, error: creditRes.error || null });
          if (s.scores[killerId].kills >= MATCH_POINTS) this.endMatch(killerId);
        }
      }
    } else {
      this.broadcast('room.swing.whiff', { userId: attackerId });
    }
  }

  // ---- rounds + voting ----
  beginRound() {
    const s = this.s;
    // phase: intermission (from previous) -> voting -> playing
    if (s.phase === 'lobby' || s.phase === 'intermission') {
      s.phase = 'voting';
      this.startVote();
    }
  }

  startVote() {
    const s = this.s;
    const candidates = MODES.map((m) => ({ modeId: m.id, votes: 0, voters: [] }));
    s.vote = { endsAt: Date.now() + VOTE_TIME_MS, choices: candidates };
    this.broadcast('vote.state', {
      phase: 'voting',
      endsAt: s.vote.endsAt,
      choices: candidates.map((c) => ({ modeId: c.modeId, votes: 0 }))
    });
  }

  castVote(userId, modeId) {
    const s = this.s;
    if (!s.vote || !MODES.find((m) => m.id === modeId)) return { ok: false, error: 'invalid' };
    if (Date.now() >= s.vote.endsAt) return { ok: false, error: 'vote_closed' };
    if (!s.list.includes(userId)) return { ok: false, error: 'not_in_room' };
    const c = s.vote.choices.find((ch) => ch.modeId === modeId);
    if (!c) return { ok: false, error: 'invalid' };
    if (!c.voters.includes(userId)) {
      c.voters.push(userId);
      c.votes += 1;
    } else {
      // switch vote: remove from previous
      for (const ch of s.vote.choices) {
        const i = ch.voters.indexOf(userId);
        if (i >= 0) { ch.voters.splice(i, 1); ch.votes -= 1; }
      }
      c.voters.push(userId); c.votes += 1;
    }
    this.broadcast('vote.state', {
      phase: 'voting',
      endsAt: s.vote.endsAt,
      choices: s.vote.choices.map((ch) => ({ modeId: ch.modeId, votes: ch.votes }))
    });
    return { ok: true };
  }

  tickVoting() {
    const s = this.s;
    if (!s.vote) return;
    if (Date.now() >= s.vote.endsAt) {
      const winner = this.resolveVoteWinner();
      s.modeId = winner.modeId;
      s.modeName = winner.name;
      s.round += 1;
      s.phase = 'playing';
      s.roundEndsAt = Date.now() + winner.durationSec * 1000;
      s.vote = null;
      this.broadcast('round.start', { round: s.round, modeId: winner.modeId, modeName: winner.name, endsAt: s.roundEndsAt, durationSec: winner.durationSec });
      for (const id of s.list) this.spawn(s.players[id]);
      this.broadcast('room.state', this.publicState());
    }
  }

  /** Fair tie-break: reproducible seeded draw from roomId+round+player list. */
  resolveVoteWinner() {
    const s = this.s;
    const tally = {};
    for (const c of s.vote.choices) tally[c.modeId] = c.votes;
    const max = Math.max(...Object.values(tally));
    let leaders = MODES.filter((m) => tally[m.id] === max);
    if (leaders.length > 1) {
      // seeded random pick — reproducible and fair (not first-past-the-post)
      const seedStr = `${s.roomId}:${s.round}:${s.list.slice().sort().join(',')}`;
      let h = 2166136261 >>> 0;
      for (const ch of seedStr) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
      leaders = [leaders[h % leaders.length]];
    }
    const w = leaders[0];
    if (!w) return MODES[0];
    return { modeId: w.id, name: w.name, description: w.description, durationSec: w.durationSec };
  }

  endRound() {
    const s = this.s;
    // award round winner (highest kills; tie by fewer deaths; draw otherwise)
    let best = null;
    for (const id of s.list) {
      const sc = s.scores[id];
      if (!best || sc.kills > best.kills || (sc.kills === best.kills && sc.deaths < best.deaths)) best = { id, kills: sc.kills, deaths: sc.deaths };
    }
    this.broadcast('round.end', {
      round: s.round,
      winner: best ? { userId: best.id, kills: best.kills, deaths: best.deaths } : null,
      scores: s.scores
    });
    for (const id of s.list) { const p = s.players[id]; if (p) { p.alive = false; p.respawnAt = 0; p.vx = 0; p.vz = 0; } }
    s.phase = 'intermission';
    s._interStarted = 0;
  }

  tickIntermission() {
    const s = this.s;
    // short pause then back to voting
    if (!s._interStarted) s._interStarted = Date.now();
    if (Date.now() - s._interStarted > 5000) {
      s._interStarted = 0;
      this.beginRound();
    }
  }

  endMatch(winnerId) {
    const s = this.s;
    s.phase = 'ended';
    s.matchWinnerId = winnerId;
    this.broadcast('match.end', {
      winnerId,
      winnerName: s.players[winnerId] ? s.players[winnerId].displayName : '',
      scores: s.scores
    });
  }

  // ---- observers ----
  publicState() {
    const s = this.s;
    const players = {};
    for (const id of s.list) {
      const p = s.players[id];
      players[id] = {
        id, username: p.username, displayName: p.displayName,
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(2),
        hp: Math.max(0, Math.round(p.hp)), alive: p.alive,
        kills: p.kills, deaths: p.deaths, team: p.team
      };
    }
    return {
      roomId: s.roomId, game: 'swordfight', phase: s.phase,
      modeId: s.modeId, modeName: s.modeName, round: s.round,
      roundEndsAt: s.roundEndsAt, players, scores: s.scores,
      mapSize: MAP_SIZE, tiers: TIERS, spawnPoints: SPAWN_POINTS,
      winner: s.matchWinnerId
    };
  }

  playerList() {
    return this.s.list.map((id) => {
      const p = this.s.players[id];
      return { id, username: p.username, displayName: p.displayName, hp: Math.max(0, Math.round(p.hp)), alive: p.alive, kills: p.kills, deaths: p.deaths };
    });
  }
}

/** Matchmaking: find/join a room. Rooms are keyed per mode but pooling lets players
 *  from any mode join a general room and vote on the mode. Returns room. */
export class Matchmaker {
  constructor({ store }) {
    this.store = store;
    this.rooms = new Map(); // roomId -> SwordfightRoom
  }

  findOrCreate(modeId = 'classic') {
    for (const r of this.rooms.values()) {
      if (r.s.phase !== 'ended' && r.s.list.length < MAX_PLAYERS) return r;
    }
    const roomId = `sw-${Date.now().toString(36)}-${this.rooms.size + 1}`;
    const room = new SwordfightRoom({ roomId, store: this.store, modeId });
    this.rooms.set(roomId, room);
    return room;
  }

  get(roomId) {
    return this.rooms.get(roomId) || null;
  }

  sweep() {
    // drop empty/ended rooms older than 30 min
    const now = Date.now();
    for (const [id, r] of this.rooms) {
      if (r.s.list.length === 0 && r.s.phase === 'ended') this.rooms.delete(id);
    }
  }
}