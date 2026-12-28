import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;

export async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = await scrypt(String(password), salt, 32);
  return { salt, hash: hash.toString('hex') };
}

export async function verifyPassword(user, password) {
  const { hash } = await hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createSession(store, userId) {
  const token = newToken();
  store.data.sessions[tokenHash(token)] = { userId, expiresAt: Date.now() + TOKEN_TTL_MS };
  store.save();
  return token;
}

export function resolveSession(store, token) {
  if (!token) return null;
  const s = store.data.sessions[tokenHash(token)];
  if (!s) return null;
  if (s.expiresAt < Date.now()) {
    delete store.data.sessions[tokenHash(token)];
    store.save();
    return null;
  }
  return store.userById(s.userId);
}

export function revokeSession(store, token) {
  if (!token) return;
  delete store.data.sessions[tokenHash(token)];
  store.save();
}

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,20}$/;

export function validUsername(name) {
  return USERNAME_RE.test(name || '');
}

export function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 6 && pw.length <= 128;
}

export async function register(store, { username, password, displayName }) {
  if (!validUsername(username)) return { error: 'invalid_username', status: 400 };
  if (!validPassword(password)) return { error: 'invalid_password', status: 400 };
  if (store.userByName(username)) return { error: 'username_taken', status: 409 };
  const { salt, hash } = await hashPassword(password);
  const user = {
    id: store.id('u_'),
    username,
    displayName: (displayName || username).slice(0, 32),
    salt,
    passwordHash: hash,
    coins: 0,
    createdAt: Date.now(),
    settings: { hideChat: false, muteVoice: false, notifications: true, privateProfile: false },
    equippedEmote: null,
    ownedEmotes: [],
    blocked: [],
    avatar: null
  };
  store.data.users.push(user);
  store.save();
  const token = createSession(store, user.id);
  return { token, user: publicUser(user) };
}

export async function login(store, { username, password }) {
  const user = store.userByName(username);
  if (!user) return { error: 'invalid_credentials', status: 401 };
  if (!(await verifyPassword(user, password))) return { error: 'invalid_credentials', status: 401 };
  const token = createSession(store, user.id);
  return { token, user: publicUser(user) };
}

export function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    coins: u.coins,
    settings: u.settings,
    equippedEmote: u.equippedEmote,
    ownedEmotes: u.ownedEmotes || [],
    blocked: u.blocked || [],
    avatar: u.avatar || null,
    createdAt: u.createdAt
  };
}
