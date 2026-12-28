// JSON-file store with atomic writes. Fine for dev/demo; swap for a DB in production.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function emptyDb() {
  return {
    users: [],
    sessions: {},
    games: [],
    emotes: [],
    ledger: [],
    chat: [],
    reports: [],
    matches: [],
    meta: { version: 1 }
  };
}

export class Store {
  constructor(file) {
    this.file = file;
    this.data = emptyDb();
    this.load();
  }

  load() {
    if (!this.file) return;
    try {
      if (fs.existsSync(this.file)) {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      }
    } catch (e) {
      console.error('[store] load failed, starting empty:', e.message);
      this.data = emptyDb();
    }
  }

  save() {
    if (!this.file) return;
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = this.file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  id(prefix = '') {
    return prefix + crypto.randomBytes(9).toString('hex');
  }

  userById(id) {
    return this.data.users.find((u) => u.id === id) || null;
  }

  userByName(name) {
    const n = String(name).trim().toLowerCase();
    return this.data.users.find((u) => u.username.toLowerCase() === n) || null;
  }
}
