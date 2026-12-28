import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Store } from './store.js';
import { register, login, resolveSession, revokeSession, publicUser } from './auth.js';
import { seedGames, listGames, getGame, searchGames, recommendedGames, recentGames, recordRecent } from './games.js';
import { seedEmotes, shopView, purchase, equip, createAiEmote, getEmote, ownsEmote } from './emotes.js';
import { balanceOf, historyOf } from './coins.js';
import { listTracks, getTrack, trackFilePath, trackExists, REFERENCE_URLS, parseWavPcm16Mono, estimateBpmFromPcm } from './music.js';
import { generateDance } from './dance.js';
import { Matchmaker } from './game/room.js';
import { RealtimeHub } from './realtime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8080);
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');

const store = new Store(DB_FILE);
seedGames(store);
seedEmotes(store);

const matchmaker = new Matchmaker({ store });
const hub = new RealtimeHub({ store, matchmaker });

// ---------- helpers ----------
function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
  });
  res.end(data);
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (ch) => {
      size += ch.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(ch);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  const m = h.match(/^Bearer (.+)$/);
  return m ? m[1] : null;
}

function authUser(req) {
  return resolveSession(store, bearer(req));
}

// Simple in-memory rate limit (per key per window).
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) || { count: 0, reset: now + windowMs };
  if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
  b.count += 1;
  buckets.set(key, b);
  return b.count <= max;
}

function serveFile(res, filePath, contentType) {
  try {
    const stat = fs.statSync(filePath);
    const range = null;
    res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    json(res, 404, { error: 'not_found' });
  }
}

// ---------- route table ----------
const routes = [];
function route(method, pattern, handler) {
  routes.push({ method, pattern, handler });
}

// health
route('GET', /^\/health$/, async (req, res) => json(res, 200, { ok: true, service: 'nekora', time: Date.now() }));

// auth
route('POST', /^\/auth\/register$/, async (req, res) => {
  if (!rateLimit('reg:' + (req.socket.remoteAddress || 'x'), 20, 60_000)) return json(res, 429, { error: 'rate_limited' });
  const body = await readBody(req);
  const r = await register(store, body);
  if (r.error) return json(res, r.status || 400, { error: r.error });
  json(res, 201, r);
});
route('POST', /^\/auth\/login$/, async (req, res) => {
  if (!rateLimit('login:' + (req.socket.remoteAddress || 'x'), 40, 60_000)) return json(res, 429, { error: 'rate_limited' });
  const body = await readBody(req);
  const r = await login(store, body);
  if (r.error) return json(res, r.status || 401, { error: r.error });
  json(res, 200, r);
});
route('POST', /^\/auth\/logout$/, async (req, res) => {
  revokeSession(store, bearer(req));
  json(res, 200, { ok: true });
});
route('GET', /^\/me$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  json(res, 200, { user: publicUser(u), balance: balanceOf(store, u.id) });
});

// games
route('GET', /^\/games$/, async (req, res, url) => {
  const q = url.searchParams.get('q');
  const data = q ? searchGames(store, q) : listGames(store);
  json(res, 200, { games: data });
});
route('GET', /^\/games\/search$/, async (req, res, url) => {
  json(res, 200, { games: searchGames(store, url.searchParams.get('q') || '') });
});
route('GET', /^\/games\/recommended$/, async (req, res) => {
  json(res, 200, { games: recommendedGames(store, 6) });
});
route('GET', /^\/games\/recent$/, async (req, res) => {
  const u = authUser(req);
  json(res, 200, { games: recentGames(store, u || { recentGames: [] }, 6) });
});
route('GET', /^\/games\/([^/]+)$/, async (req, res, url, m) => {
  const g = getGame(store, decodeURIComponent(m[1]));
  if (!g) return json(res, 404, { error: 'not_found' });
  json(res, 200, { game: g });
});
route('POST', /^\/games\/([^/]+)\/visit$/, async (req, res, url, m) => {
  const u = authUser(req);
  const g = getGame(store, decodeURIComponent(m[1]));
  if (!g) return json(res, 404, { error: 'not_found' });
  if (u) recordRecent(store, u, g.id);
  json(res, 200, { ok: true });
});

// coins
route('GET', /^\/coins$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  json(res, 200, { balance: balanceOf(store, u.id), history: historyOf(store, u.id, 50) });
});

// emotes
route('GET', /^\/emotes$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 200, { emotes: shopView(store, { ownedEmotes: [], equippedEmote: null }) });
  json(res, 200, { emotes: shopView(store, u) });
});
route('POST', /^\/emotes\/([^/]+)\/purchase$/, async (req, res, url, m) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const r = purchase(store, u, decodeURIComponent(m[1]));
  if (!r.ok) return json(res, r.status || 400, { error: r.error, balance: r.balance });
  json(res, 200, r);
});
route('POST', /^\/emotes\/equip$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const body = await readBody(req);
  const r = equip(store, u, body.emoteId ?? null);
  if (!r.ok) return json(res, r.status || 400, { error: r.error });
  json(res, 200, r);
});
route('GET', /^\/emotes\/([^/]+)\/dance$/, async (req, res, url, m) => {
  const e = getEmote(store, decodeURIComponent(m[1]));
  if (!e) return json(res, 404, { error: 'not_found' });
  json(res, 200, { emote: { id: e.id, name: e.name, bpm: e.bpm, style: e.style }, dance: e.dance });
});
route('POST', /^\/emotes\/ai$/, async (req, res) => {
  const u = authUser(req);
  const body = await readBody(req);
  const r = createAiEmote(store, u, body);
  if (!r.ok) return json(res, r.status || 400, { error: r.error });
  json(res, 200, r);
});

// music
route('GET', /^\/music$/, async (req, res) => {
  json(res, 200, { tracks: listTracks(), referenceUrls: REFERENCE_URLS });
});
route('GET', /^\/music\/([^/]+)\/analysis$/, async (req, res, url, m) => {
  const id = decodeURIComponent(m[1]);
  const t = getTrack(id);
  if (!t) return json(res, 404, { error: 'not_found' });
  const dance = generateDance({ trackId: t.id, bpm: t.bpm, durationSec: t.durationSec, style: t.style });
  json(res, 200, { track: t, dance });
});

// avatar
route('GET', /^\/avatar$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  json(res, 200, { avatar: u.avatar || defaultAvatar() });
});
route('POST', /^\/avatar$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const body = await readBody(req);
  u.avatar = sanitizeAvatar(body);
  store.save();
  json(res, 200, { avatar: u.avatar });
});
route('GET', /^\/avatar\/lookup$/, async (req, res, url) => {
  // Best-effort public Roblox avatar lookup. Uses only public endpoints; falls back locally.
  const userId = url.searchParams.get('userId');
  if (!userId) return json(res, 400, { error: 'missing_userId' });
  const result = await lookupRobloxAvatar(userId);
  json(res, 200, result);
});

function defaultAvatar() {
  return { bodyColor: '#3F51B5', shirtColor: '#E53935', hatColor: '#FFB300', face: 'smile', username: '' };
}
function sanitizeAvatar(b) {
  const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
  return {
    bodyColor: hex(b.bodyColor, '#3F51B5'),
    shirtColor: hex(b.shirtColor, '#E53935'),
    hatColor: hex(b.hatColor, '#FFB300'),
    face: ['smile', 'cool', 'cat', 'wink'].includes(b.face) ? b.face : 'smile',
    username: typeof b.username === 'string' ? b.username.slice(0, 32) : ''
  };
}

async function lookupRobloxAvatar(userId) {
  // Public endpoint per Roblox docs; failures fall back gracefully (no private data accessed).
  const fallback = { source: 'local', avatar: defaultAvatar() };
  try {
    const url = `https://users.roblox.com/v1/users/${encodeURIComponent(userId)}`;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4000);
    const r = await fetch(url, { signal: controller.signal, headers: { 'Accept': 'application/json' } });
    clearTimeout(t);
    if (!r.ok) return { ...fallback, error: 'upstream_' + r.status };
    const data = await r.json();
    return {
      source: 'roblox',
      roblox: { id: data.id, name: data.name, displayName: data.displayName, created: data.created },
      avatar: { ...defaultAvatar(), username: data.displayName || data.name }
    };
  } catch (e) {
    return { ...fallback, error: 'unreachable' };
  }
}

// settings (REST convenience; also WS)
route('POST', /^\/settings$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const body = await readBody(req);
  for (const k of ['hideChat', 'muteVoice', 'notifications', 'privateProfile']) {
    if (typeof body[k] === 'boolean') u.settings[k] = body[k];
  }
  store.save();
  json(res, 200, { settings: u.settings });
});

// safety
route('POST', /^\/report$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const body = await readBody(req);
  const rep = { id: store.id('r_'), reporterId: u.id, targetId: String(body.targetId || ''), text: String(body.text || '').slice(0, 500), at: Date.now() };
  store.data.reports.push(rep); store.save();
  json(res, 200, { ok: true, id: rep.id });
});
route('POST', /^\/block$/, async (req, res) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const body = await readBody(req);
  const target = String(body.targetId || '');
  if (!store.userById(target) || target === u.id) return json(res, 400, { error: 'invalid_target' });
  if (!(u.blocked || []).includes(target)) { u.blocked = [...(u.blocked || []), target]; store.save(); }
  json(res, 200, { blocked: u.blocked });
});
route('DELETE', /^\/block\/([^/]+)$/, async (req, res, url, m) => {
  const u = authUser(req);
  if (!u) return json(res, 401, { error: 'unauthorized' });
  const target = decodeURIComponent(m[1]);
  u.blocked = (u.blocked || []).filter((x) => x !== target);
  store.save();
  json(res, 200, { blocked: u.blocked });
});

// ---------- static music / avatars ----------
function handleStatic(req, res, url) {
  if (url.pathname.startsWith('/music/') && url.pathname.endsWith('.mp3')) {
    const id = path.basename(url.pathname, '.mp3');
    const fp = trackFilePath(id);
    if (fp && trackExists(id)) return serveFile(res, fp, 'audio/mpeg');
    return json(res, 404, { error: 'track_not_synthesised', hint: 'run server/scripts/synth_music.py' });
  }
  return false;
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (handleStatic(req, res, url) !== false) return;
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.pattern);
    if (m) {
      try { return await r.handler(req, res, url, m); }
      catch (e) { return json(res, 400, { error: 'bad_request', message: String(e?.message || e) }); }
    }
  }
  json(res, 404, { error: 'not_found' });
});

hub.attach(server);

server.listen(PORT, () => {
  console.log(`[nekora] listening on :${PORT}  (db: ${DB_FILE})`);
  console.log(`[nekora] games=${listGames(store).length}  emotes=${store.data.emotes.length}`);
});

export { server, store, matchmaker, hub };
