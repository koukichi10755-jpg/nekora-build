// Server-authoritative coin ledger. Balance = sum of ledger deltas for the user.
import crypto from 'node:crypto';

export const KILL_REWARD = 10;
export const EMOTE_REWARD = 200;
export const EMOTE_COOLDOWN_MS = 60_000;        // per user
export const EMOTE_MATCH_LIMIT = 3;             // rewarded emote plays per match
export const EMOTE_MATCH_MIN_INTERVAL_MS = 5000; // anti-spam inside a match

export function balanceOf(store, userId) {
  return store.data.ledger.reduce((sum, e) => (e.userId === userId ? sum + e.delta : sum), 0);
}

export function historyOf(store, userId, limit = 100) {
  return store.data.ledger.filter((e) => e.userId === userId).slice(-limit).reverse();
}

/**
 * Append a ledger entry. Idempotent on (userId, refId).
 * @returns {{ok:boolean, balance:number, entry?:object, error?:string}}
 */
export function credit(store, userId, delta, reason, refId) {
  if (!store.userById(userId)) return { ok: false, error: 'no_user', balance: 0 };
  if (!Number.isFinite(delta) || delta === 0) return { ok: false, error: 'bad_delta', balance: balanceOf(store, userId) };
  if (refId && store.data.ledger.some((e) => e.userId === userId && e.refId === refId)) {
    return { ok: false, error: 'duplicate', balance: balanceOf(store, userId) };
  }
  const entry = { id: store.id('l_'), userId, delta, reason, refId: refId || null, at: Date.now() };
  store.data.ledger.push(entry);
  store.save();
  return { ok: true, balance: balanceOf(store, userId), entry };
}

/** Debit — fails if balance is insufficient. */
export function debit(store, userId, amount, reason, refId) {
  if (amount <= 0) return { ok: false, error: 'bad_amount', balance: balanceOf(store, userId) };
  const bal = balanceOf(store, userId);
  if (bal < amount) return { ok: false, error: 'insufficient', balance: bal };
  return credit(store, userId, -amount, reason, refId);
}

/** Owner-attributed kill reward. refId = match:round:killer:victim:killSeq */
export function awardKill(store, { killerId, victimId, matchId, round, seq }) {
  if (killerId === victimId) return { ok: false, error: 'self_kill' };
  const refId = `kill:${matchId}:${round}:${killerId}:${victimId}:${seq}`;
  return credit(store, killerId, KILL_REWARD, 'kill', refId);
}

// --- emote reward state (in-memory; per process) ---
const lastRewardAt = new Map();      // userId -> ts
const matchRewardState = new Map();  // `${matchId}:${userId}` -> { count, lastAt }

export function resetEmoteRewardState() {
  lastRewardAt.clear();
  matchRewardState.clear();
}

/**
 * Server-side evaluation of an emote play. The client only sends "I played emote X in match M".
 * Conditions: emote exists, user owns or emote is free, in a match, per-user cooldown,
 * per-match limit, minimum interval between rewarded plays.
 */
export function evaluateEmoteReward(store, { userId, emoteId, matchId, now = Date.now() }) {
  const emote = store.data.emotes.find((e) => e.id === emoteId);
  if (!emote) return { ok: false, error: 'unknown_emote' };
  const user = store.userById(userId);
  if (!user) return { ok: false, error: 'no_user' };
  const owned = emote.price === 0 || (user.ownedEmotes || []).includes(emote.id);
  if (!owned) return { ok: false, error: 'not_owned' };
  if (!matchId) return { ok: false, error: 'not_in_match' };

  const last = lastRewardAt.get(userId) || 0;
  if (now - last < EMOTE_COOLDOWN_MS) {
    return { ok: false, error: 'cooldown', retryInMs: EMOTE_COOLDOWN_MS - (now - last) };
  }
  const key = `${matchId}:${userId}`;
  const st = matchRewardState.get(key) || { count: 0, lastAt: 0 };
  if (st.count >= EMOTE_MATCH_LIMIT) return { ok: false, error: 'match_limit' };
  if (now - st.lastAt < EMOTE_MATCH_MIN_INTERVAL_MS) return { ok: false, error: 'too_fast' };

  lastRewardAt.set(userId, now);
  matchRewardState.set(key, { count: st.count + 1, lastAt: now });

  const refId = `emote:${matchId}:${userId}:${st.count + 1}`;
  const res = credit(store, userId, EMOTE_REWARD, 'emote', refId);
  if (!res.ok) return res;
  return { ok: true, balance: res.balance, reward: EMOTE_REWARD };
}

export function clearMatchRewardState(matchId) {
  for (const k of [...matchRewardState.keys()]) {
    if (k.startsWith(matchId + ':')) matchRewardState.delete(k);
  }
}
