// Single source of truth for Condo-related content exclusion.
// Applied to every game list, search, recommendation and detail response.

// English + common variants. Word-boundary matched, case-insensitive.
const KEYWORDS = [
  'condo',
  'condos',
  'condominium',
  'condominiums',
  'condo game',
  'condo games',
  'condo map',
  'condo maps'
];

// Normalised (lowercase, collapsed spaces) tags/categories that mark a game as Condo-related.
const BLOCKED_TAGS = new Set(['condo', 'condos', 'condominium']);

const RE = new RegExp('(^|[^a-z0-9])(' + KEYWORDS.map(escape).join('|') + ')([^a-z0-9]|$)', 'i');

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function norm(s) {
  return String(s ?? '').toLowerCase().replace(/[_\-\s]+/g, ' ').trim();
}

/**
 * Returns { blocked: boolean, reason?: string } for a game object.
 * Checks title, description, tags, category, and an explicit isCondo flag.
 */
export function checkGame(game) {
  if (!game || typeof game !== 'object') return { blocked: false };
  if (game.isCondo === true) return { blocked: true, reason: 'flag:isCondo' };

  const fields = [
    ['title', game.title],
    ['description', game.description],
    ['category', game.category],
    ['shortDescription', game.shortDescription]
  ];
  for (const [name, value] of fields) {
    if (value && RE.test(norm(value))) return { blocked: true, reason: `keyword:${name}` };
  }

  const tags = Array.isArray(game.tags) ? game.tags : [];
  for (const t of tags) {
    if (BLOCKED_TAGS.has(norm(t))) return { blocked: true, reason: 'tag' };
    if (RE.test(norm(t))) return { blocked: true, reason: 'keyword:tag' };
  }
  return { blocked: false };
}

export function isBlocked(game) {
  return checkGame(game).blocked;
}

export function filterGames(list) {
  return (list || []).filter((g) => !isBlocked(g));
}

export function isBlockedText(text) {
  return RE.test(norm(text));
}

export const CONTENT_FILTER_KEYWORDS = KEYWORDS;
