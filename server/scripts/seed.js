#!/usr/bin/env node
import { Store } from '../src/store.js';
import { seedGames } from '../src/games.js';
import { seedEmotes } from '../src/emotes.js';

const store = new Store(process.env.DB_FILE || null);
seedGames(store);
seedEmotes(store);
console.log('seeded: games=%d emotes=%d', store.data.games.length, store.data.emotes.length);
process.exit(0);
