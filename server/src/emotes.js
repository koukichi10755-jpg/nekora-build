import { generateDance, danceEnergy, STYLES } from './dance.js';
import { getTrack } from './music.js';
import { debit } from './coins.js';

// Built-in emote catalog. Free (price 0) emotes are owned by everyone.
// Paid emotes are bought with Coins (server-side debit).
export const BUILTIN_EMOTES = [
  { id: 'wave-hello', name: 'Wave Hello', price: 0, style: 'groove', description: '元気に手を振る基本エモート', trackId: 'neon-groove' },
  { id: 'idle-bob', name: 'Idle Bob', price: 0, style: 'groove', description: 'ビートに合わせて軽く揺れる', trackId: 'neon-groove' },
  { id: 'spin-move', name: 'Spin Move', price: 150, style: 'spin', description: 'クルッと回転するスピン', trackId: 'pixel-spin' },
  { id: 'robot-dance', name: 'Robot Dance', price: 200, style: 'robot', description: 'カクカクしたロボットダンス', trackId: 'pixel-spin' },
  { id: 'wave-arms', name: 'Wave Arms', price: 250, style: 'wave', description: '腕を波のように動かす', trackId: 'moonlight-wave' },
  { id: 'funk-kick', name: 'Funk Kick', price: 300, style: 'funk', description: 'ノリのいいファンクステップ', trackId: 'kitsune-funk' }
];

export function seedEmotes(store) {
  if (store.data.emotes.length) return;
  store.data.emotes = BUILTIN_EMOTES.map((e) => {
    const track = getTrack(e.trackId) || { bpm: 120, durationSec: 16 };
    const dance = generateDance({ trackId: track.id || e.trackId, bpm: track.bpm, durationSec: track.durationSec, style: e.style });
    return {
      ...e,
      author: 'Nekora',
      bpm: dance.bpm,
      trackId: e.trackId,
      dance,
      energy: danceEnergy(dance),
      builtin: true
    };
  });
  store.save();
}

export function listEmotes(store) {
  return store.data.emotes.map((e) => ({
    id: e.id, name: e.name, price: e.price, style: e.style, description: e.description,
    author: e.author, bpm: e.bpm, trackId: e.trackId, energy: e.energy, builtin: !!e.builtin
  }));
}

export function getEmote(store, id) {
  return store.data.emotes.find((e) => e.id === id) || null;
}

export function ownsEmote(user, emote) {
  return emote.price === 0 || (user.ownedEmotes || []).includes(emote.id);
}

/** Browse state for a user: owned flag, equipped flag. */
export function shopView(store, user) {
  return listEmotes(store).map((e) => ({
    ...e,
    owned: ownsEmote(user, e),
    equipped: user.equippedEmote === e.id
  }));
}

export function purchase(store, user, emoteId) {
  const emote = getEmote(store, emoteId);
  if (!emote) return { ok: false, error: 'not_found', status: 404 };
  if (ownsEmote(user, emote)) return { ok: false, error: 'already_owned', status: 409 };
  if (emote.price <= 0) return { ok: false, error: 'free_emote', status: 400 };
  const res = debit(store, user.id, emote.price, 'purchase', `buy:${emote.id}`);
  if (!res.ok) return { ok: false, error: res.error === 'insufficient' ? 'insufficient_coins' : res.error, status: 402, balance: res.balance };
  user.ownedEmotes = [...(user.ownedEmotes || []), emote.id];
  store.save();
  return { ok: true, balance: res.balance, emoteId: emote.id, ownedEmotes: user.ownedEmotes };
}

export function equip(store, user, emoteId) {
  if (emoteId === null) {
    user.equippedEmote = null;
    store.save();
    return { ok: true, equippedEmote: null };
  }
  const emote = getEmote(store, emoteId);
  if (!emote) return { ok: false, error: 'not_found', status: 404 };
  if (!ownsEmote(user, emote)) return { ok: false, error: 'not_owned', status: 403 };
  user.equippedEmote = emoteId;
  store.save();
  return { ok: true, equippedEmote: emoteId };
}

/**
 * Create an AI-generated original emote for a track + style.
 * Stored in the catalog with author "AI"; free to the creator (auto-owned), priced for others.
 */
export function createAiEmote(store, user, { trackId, style, name, price = 150 }) {
  const track = getTrack(trackId);
  if (!track) return { ok: false, error: 'unknown_track', status: 404 };
  if (!STYLES.includes(style)) return { ok: false, error: 'unknown_style', status: 400 };
  const dance = generateDance({ trackId: track.id, bpm: track.bpm, durationSec: track.durationSec, style });
  const id = `ai-${track.id}-${style}-${store.id().slice(2, 8)}`;
  const emote = {
    id,
    name: (name || `AI ${style} (${track.title})`).slice(0, 48),
    price: Number.isFinite(Number(price)) ? Math.max(0, Math.floor(Number(price))) : 150,
    style,
    description: `${track.title} のテンポ ${track.bpm} BPM に合わせた AI 生成ダンス`,
    author: 'AI',
    bpm: dance.bpm,
    trackId: track.id,
    dance,
    energy: danceEnergy(dance),
    builtin: false,
    createdBy: user ? user.id : null,
    createdAt: Date.now()
  };
  store.data.emotes.push(emote);
  if (user) {
    user.ownedEmotes = [...(user.ownedEmotes || []), id];
    store.save();
  } else {
    store.save();
  }
  return { ok: true, emote: { id: emote.id, name: emote.name, style, bpm: emote.bpm, trackId: emote.trackId, energy: emote.energy, author: 'AI' }, dance };
}
