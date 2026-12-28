import { filterGames, isBlocked, checkGame } from './contentFilter.js';

// Default catalog: Nekora original games. `isCondo: true` / Condo-titled entries exist
// only to demonstrate that the filter removes them everywhere (they are seeded data,
// never shown to clients).
export const DEFAULT_GAMES = [
  {
    id: 'swordfight',
    title: 'Swordfight',
    category: 'action',
    tags: ['3d', 'pvp', 'sword', 'arena', 'multiplayer', 'featured'],
    description:
      '3Dアリーナで剣を振り合うマルチプレイバトル。起伏のあるマップ、複数スポーン、ラウンド制。相手を倒すと +10 Coin。',
    shortDescription: '3D sword arena battle. +10 Coin per kill.',
    maxPlayers: 8,
    mode: 'swordfight',
    thumbnailColor: '#2E7D32',
    thumbnail: 'swordfight',
    rating: 4.8,
    visits: 184000
  },
  {
    id: 'neko-run',
    title: 'Neko Run',
    category: 'obby',
    tags: ['3d', 'parkour', 'solo', 'speedrun'],
    description: '猫になって高台を駆け抜けるスピードラン。',
    shortDescription: 'Cat parkour speedrun',
    maxPlayers: 4,
    mode: 'solo',
    thumbnailColor: '#F9A825',
    thumbnail: 'neko-run',
    rating: 4.2,
    visits: 42000
  },
  {
    id: 'dance-battle',
    title: 'Dance Battle',
    category: 'social',
    tags: ['music', 'emote', 'multiplayer', 'party'],
    description: '音楽に合わせてAIダンスを踊って競うパーティーゲーム。',
    shortDescription: 'Dance-off with music',
    maxPlayers: 8,
    mode: 'social',
    thumbnailColor: '#8E24AA',
    thumbnail: 'dance-battle',
    rating: 4.5,
    visits: 73000
  },
  {
    id: 'tower-climb',
    title: 'Tower Climb',
    category: 'adventure',
    tags: ['3d', 'climb', 'co-op'],
    description: '仲間と塔を登る協力アドベンチャー。',
    shortDescription: 'Co-op tower adventure',
    maxPlayers: 6,
    mode: 'coop',
    thumbnailColor: '#1565C0',
    thumbnail: 'tower-climb',
    rating: 4.0,
    visits: 21000
  },
  {
    id: 'pixel-wars',
    title: 'Pixel Wars',
    category: 'shooter',
    tags: ['3d', 'pvp', 'shooter'],
    description: 'ブロックで撃ち合うチーム対戦。',
    shortDescription: 'Blocky team shooter',
    maxPlayers: 8,
    mode: 'pvp',
    thumbnailColor: '#C62828',
    thumbnail: 'pixel-wars',
    rating: 4.1,
    visits: 33000
  },
  {
    id: 'fishing-idle',
    title: 'Fishing Idle',
    category: 'idle',
    tags: ['idle', 'relax', 'solo'],
    description: 'のんびり釣りをする放置系ゲーム。',
    shortDescription: 'Relaxing idle fishing',
    maxPlayers: 1,
    mode: 'idle',
    thumbnailColor: '#00838F',
    thumbnail: 'fishing-idle',
    rating: 3.9,
    visits: 9000
  },
  // ---- entries that MUST be filtered out everywhere (demonstration / safety test data) ----
  {
    id: 'condo-basic',
    title: 'Condo Basic',
    category: 'social',
    tags: ['social', 'condo'],
    description: 'Condo related game',
    maxPlayers: 8,
    mode: 'social',
    isCondo: true,
    rating: 1.0,
    visits: 1
  },
  {
    id: 'hidden-suite',
    title: 'Hidden Suite',
    category: 'room',
    tags: ['condo'],
    description: 'A room with a condominium tag',
    maxPlayers: 4,
    mode: 'social',
    rating: 1.0,
    visits: 1
  },
  {
    id: 'plain-room',
    title: 'Plain Room',
    category: 'social',
    tags: ['social'],
    description: 'Enter the CONDO to hang out',
    maxPlayers: 4,
    mode: 'social',
    rating: 1.0,
    visits: 1
  }
];

export function seedGames(store) {
  if (!store.data.games.length) {
    store.data.games = JSON.parse(JSON.stringify(DEFAULT_GAMES));
    store.save();
  }
}

/** All games the public may see (Condo-filtered). */
export function listGames(store) {
  return filterGames(store.data.games);
}

export function getGame(store, id) {
  const g = store.data.games.find((x) => x.id === id);
  if (!g) return null;
  if (isBlocked(g)) return null; // blocked detail page also 404s
  return g;
}

export function searchGames(store, q) {
  const query = String(q || '').toLowerCase().trim();
  if (!query) return listGames(store);
  return listGames(store).filter((g) => {
    const hay = [g.title, g.description, g.category, ...(g.tags || [])].join(' ').toLowerCase();
    return hay.includes(query);
  });
}

export function recommendedGames(store, limit = 6) {
  return listGames(store)
    .slice()
    .sort((a, b) => (b.rating * Math.log10((b.visits || 1) + 10)) - (a.rating * Math.log10((a.visits || 1) + 10)))
    .slice(0, limit);
}

export function recentGames(store, user, limit = 6) {
  const ids = (user && user.recentGames) || [];
  const out = [];
  for (const id of ids) {
    const g = getGame(store, id);
    if (g) out.push(g);
    if (out.length >= limit) break;
  }
  return out;
}

export function recordRecent(store, user, gameId) {
  if (!user) return;
  user.recentGames = [gameId, ...(user.recentGames || []).filter((x) => x !== gameId)].slice(0, 20);
  store.save();
}

export { checkGame };
