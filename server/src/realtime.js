// Realtime hub: WebSocket connections, authentication, message routing to rooms,
// chat, voice signalling, emote reward, reports & blocks (server-side enforced),
// and the "game.killForCredit" hook that issues server-verified coin rewards.

import { WebSocketServer } from 'ws';
import { resolveSession } from './auth.js';
import { evaluateEmoteReward, awardKill } from './coins.js';
import { isBlockedText } from './contentFilter.js';

const HELLO = { type: 'hello', payload: { protocol: 1 } };

export class RealtimeHub {
  constructor({ store, matchmaker }) {
    this.store = store;
    this.matchmaker = matchmaker;
    this.clients = new Map(); // ws -> { userId, username, socket, roomId, subscriptions }
    this.activeMatches = new Map(); // matchId -> Set(userId)  for emote reward eligibility
    if (this.matchmaker) {
      for (const room of this.matchmaker.rooms.values()) {
        room.onEvent((userId, type, payload) => this._fan(userId, type, payload));
      }
    }
    // periodic sweep
    this._sweep = setInterval(() => { this.matchmaker?.sweep(); }, 60_000);
  }

  attach(server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
  }

  onConnection(ws, req) {
    const url = new URL(req.url, 'http://x');
    const token = url.searchParams.get('token');
    const user = resolveSession(this.store, token);
    if (!user) {
      ws.send(JSON.stringify({ type: 'error', payload: { code: 'unauthorized' } }));
      ws.close(4001, 'unauthorized');
      return;
    }
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    this.clients.set(ws, { userId: user.id, username: user.username, socket: ws, roomId: null, roomMember: false });
    ws.send(JSON.stringify(HELLO));
    ws.send(JSON.stringify({ type: 'profile', payload: { user } }));

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      const c = this.clients.get(ws);
      if (!c) return;
      this.dispatch(ws, c, msg).catch((e) => {
        ws.send(JSON.stringify({ type: 'error', payload: { code: 'internal', message: String(e?.message || e) } }));
      });
    });

    ws.on('close', () => this.onClose(ws));
    ws.on('error', () => this.onClose(ws));
  }

  async dispatch(ws, c, msg) {
    switch (msg.type) {
      case 'game.join': return this.joinGame(ws, c, msg.payload || {});
      case 'game.leave': return this.leaveGame(ws, c);
      case 'game.input': return this.gameInput(c, msg.payload || {});
      case 'emote.play': return this.emotePlay(c, msg.payload || {});
      case 'vote.cast': return this.castVote(ws, c, msg.payload || {});
      case 'chat.send': return this.chatSend(ws, c, msg.payload || {});
      case 'voice.signal': return this.voiceSignal(ws, c, msg.payload || {});
      case 'settings.update': return this.settingsUpdate(c, msg.payload || {});
      case 'report': return this.report(c, msg.payload || {});
      case 'block': return this.block(c, msg.payload || {});
      default:
        ws.send(JSON.stringify({ type: 'error', payload: { code: 'unknown_type' } }));
    }
  }

  // ---- room routing ----
  roomFor(c) {
    if (!c.roomId) return null;
    return this.matchmaker.get(c.roomId);
  }

  joinGame(ws, c, payload) {
    const user = this.store.userById(c.userId);
    const modeId = payload.modeId || 'classic';
    const room = this.matchmaker.findOrCreate(modeId);
    if (!c.roomId) {
      c.roomId = room.roomId;
      room.onEvent((userId, type, p) => this._fan(userId, type, p));
      const res = room.join(c.userId, user.username, user.displayName);
      if (!res.ok) { c.roomId = null; ws.send(JSON.stringify({ type: 'error', payload: res })); return; }
      this.activeMatches.set(room.roomId, (this.activeMatches.get(room.roomId) || new Set()).add(c.userId));
      ws.send(JSON.stringify({ type: 'game.joined', payload: { roomId: room.roomId } }));
      ws.send(JSON.stringify({ type: 'room.state', payload: room.publicState() }));
    } else {
      ws.send(JSON.stringify({ type: 'room.state', payload: this.roomFor(c)?.publicState() }));
    }
  }

  leaveGame(ws, c) {
    if (c.roomId) {
      const room = this.matchmaker.get(c.roomId);
      if (room) {
        room.leave(c.userId);
        const set = this.activeMatches.get(c.roomId);
        if (set) { set.delete(c.userId); if (set.size === 0) this.activeMatches.delete(c.roomId); }
      }
      c.roomId = null;
    }
    ws.send(JSON.stringify({ type: 'game.left' }));
  }

  gameInput(c, payload) {
    const room = this.roomFor(c);
    if (!room) return;
    room.handleInput(c.userId, payload);
  }

  // ---- emote reward ----
  emotePlay(c, payload) {
    // Client reports intent; the server validates conditions and credits coins.
    const inMatch = !!(c.roomId && this.activeMatches.get(c.roomId)?.has(c.userId));
    const res = evaluateEmoteReward(this.store, {
      userId: c.userId,
      emoteId: payload.emoteId,
      matchId: inMatch ? c.roomId : null,
      now: Date.now()
    });
    c.socket.send(JSON.stringify({
      type: 'emote.result',
      payload: { emoteId: payload.emoteId, ok: res.ok, error: res.error || null, reward: res.reward || 0, balance: res.balance ?? 0, retryInMs: res.retryInMs || 0 }
    }));
    // broadcast so others see the player performing the emote
    if (c.roomId && res.ok) {
      const room = this.roomFor(c);
      if (room) room.broadcast('room.emote', { userId: c.userId, emoteId: payload.emoteId, at: Date.now() });
    }
  }

  // ---- voting ----
  castVote(ws, c, payload) {
    const room = this.roomFor(c);
    if (!room) return;
    const res = room.castVote(c.userId, payload.modeId);
    if (!res.ok) ws.send(JSON.stringify({ type: 'error', payload: res }));
  }

  // ---- chat (server-filtered, blocks enforced) ----
  chatSend(ws, c, payload) {
    const text = String(payload.text || '').slice(0, 300);
    if (!text.trim()) return;
    const room = this.roomFor(c);
    const target = room ? room.s.roomId : 'global';
    if (room) {
      for (const oid of room.s.list) {
        const u = this.store.userById(oid);
        if (u && (u.settings?.hideChat || (u.blocked || []).includes(c.userId))) return; // receiver hid chat or blocked sender
      }
    }
    if (isBlockedText(text)) {
      ws.send(JSON.stringify({ type: 'chat.rejected', payload: { reason: 'filtered' } }));
      return;
    }
    const chat = { id: this.store.id('c_'), room: target, userId: c.userId, username: c.username, text: text.trim(), at: Date.now() };
    this.store.data.chat.push(chat);
    if (this.store.data.chat.length > 2000) this.store.data.chat.splice(0, this.store.data.chat.length - 2000);
    this.store.save();
    const payloadMsg = { type: 'chat.message', payload: { room: target, userId: chat.userId, username: chat.username, text: chat.text, at: chat.at } };
    if (room) room.broadcast('chat.message', { room: target, userId: chat.userId, username: chat.username, text: chat.text, at: chat.at });
    else ws.send(JSON.stringify(payloadMsg));
  }

  // ---- voice signalling (no media relay; mute enforced client+server flag) ----
  voiceSignal(ws, c, payload) {
    const from = this.store.userById(c.userId);
    if (!from || from.settings?.muteVoice) { ws.send(JSON.stringify({ type: 'voice.muted', payload: {} })); return; }
    const room = this.roomFor(c);
    if (!room) { ws.send(JSON.stringify({ type: 'voice.state', payload: { muted: true, reason: 'not_in_room' } })); return; }
    const targetId = payload.to;
    if (targetId) {
      // targeted signal (pre-renegotiation ICE/SDP conceptual model)
      const tuser = this.store.userById(targetId);
      if (!tuser || (tuser.blocked || []).includes(c.userId)) { ws.send(JSON.stringify({ type: 'voice.blocked', payload: {} })); return; }
      const target = this._clientByUserId(targetId);
      if (target) target.socket.send(JSON.stringify({ type: 'voice.signal', payload: { from: c.userId, fromName: c.username, ...payload } }));
    } else {
      for (const id of room.s.list) {
        if (id === c.userId) continue;
        const t = this.store.userById(id);
        if (t && (t.blocked || []).includes(c.userId)) continue;
        const target = this._clientByUserId(id);
        if (target) target.socket.send(JSON.stringify({ type: 'voice.signal', payload: { from: c.userId, fromName: c.username, ...payload } }));
      }
    }
  }

  settingsUpdate(c, payload) {
    const user = this.store.userById(c.userId);
    if (!user) return;
    const allowed = ['hideChat', 'muteVoice', 'notifications', 'privateProfile'];
    for (const k of allowed) if (typeof payload[k] === 'boolean') user.settings[k] = payload[k];
    this.store.save();
    c.socket.send(JSON.stringify({ type: 'settings.updated', payload: { settings: user.settings } }));
  }

  // ---- safety: report + block (server-side) ----
  report(c, payload) {
    const targetId = payload.targetId;
    if (!this.store.userById(targetId)) return;
    const report = { id: this.store.id('r_'), reporterId: c.userId, targetId, text: String(payload.text || '').slice(0, 500), at: Date.now() };
    this.store.data.reports.push(report);
    this.store.save();
    c.socket.send(JSON.stringify({ type: 'report.ack', payload: { id: report.id } }));
  }

  block(c, payload) {
    const targetId = payload.targetId;
    if (!this.store.userById(targetId) || targetId === c.userId) return;
    const user = this.store.userById(c.userId);
    if (!user) return;
    if (!(user.blocked || []).includes(targetId)) {
      user.blocked = [...(user.blocked || []), targetId];
      this.store.save();
    }
    c.socket.send(JSON.stringify({ type: 'block.ack', payload: { blocked: user.blocked } }));
  }

  // ---- helpers ----
  _clientByUserId(userId) {
    for (const [, c] of this.clients) if (c.userId === userId) return c;
    return null;
  }

  _fan(userId, type, payload) {
    if (userId === 'system' && type === 'game.killForCredit') {
      // Server-verified kill → coin reward. The room already validated the swing;
      // here we credit the killer through the ledger (idempotent refId).
      const { killerId, victimId, matchId, round, seq } = payload || {};
      if (killerId && victimId !== killerId) {
        const res = awardKill(this.store, { killerId, victimId, matchId, round, seq });
        const target = this._clientByUserId(killerId);
        if (target) {
          try {
            target.socket.send(JSON.stringify({
              type: 'coins.update',
              payload: { reason: 'kill', delta: 10, balance: res.balance, ok: res.ok, error: res.error || null }
            }));
          } catch { /* socket gone */ }
        }
      }
      return;
    }
    const c = this._clientByUserId(userId);
    if (c) {
      try { c.socket.send(JSON.stringify({ type, payload })); } catch { /* socket gone */ }
    }
  }

  onClose(ws) {
    const c = this.clients.get(ws);
    if (c) {
      this.clients.delete(ws);
      if (c.roomId) {
        const room = this.matchmaker.get(c.roomId);
        if (room) {
          room.leave(c.userId);
          const set = this.activeMatches.get(c.roomId);
          if (set) { set.delete(c.userId); if (set.size === 0) this.activeMatches.delete(c.roomId); }
        }
      }
    }
  }

  close() {
    if (this.wss) this.wss.close();
    clearInterval(this._sweep);
  }
}