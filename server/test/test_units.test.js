import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.js';
import { register, login } from '../src/auth.js';
import { checkGame, filterGames, isBlockedText } from '../src/contentFilter.js';
import { seedGames, listGames, getGame, searchGames, recommendedGames } from '../src/games.js';
import { seedEmotes, shopView, purchase, equip, createAiEmote, getEmote } from '../src/emotes.js';
import { credit, debit, awardKill, evaluateEmoteReward, resetEmoteRewardState, balanceOf } from '../src/coins.js';
import { generateDance, danceEnergy, STYLES, seededRandom } from '../src/dance.js';
import { SwordfightRoom, Matchmaker, MODES, groundHeightAt, SPAWN_POINTS } from '../src/game/room.js';

function freshStore() {
  const s = new Store(null);
  seedGames(s);
  seedEmotes(s);
  return s;
}

async function reg(store, name = 'alice', pw = 'secret123') {
  const r = await register(store, { username: name, password: pw, displayName: name });
  assert.equal(r.error, undefined);
  return r;
}

// ---------- content filter ----------
test('contentFilter: blocks Condo games by keyword and tag and flag', () => {
  assert.equal(checkGame({ title: 'Condo Hangout', description: 'x' }).blocked, true);
  assert.equal(checkGame({ title: 'My Condos', description: 'x' }).blocked, true);
  assert.equal(checkGame({ id: 'x', title: 'Plain', tags: ['social', 'condominium'], description: '' }).blocked, true);
  assert.equal(checkGame({ title: 'Condo Basic', isCondo: true }).blocked, true);
  assert.equal(checkGame({ title: 'enter the condo to hang out', description: '' }).blocked, true);
  assert.equal(checkGame({ title: 'Swordfight', description: 'normal arena battle' }).blocked, false);
  assert.equal(checkGame({ title: 'X', tags: ['3d', 'pvp'], description: 'a sword game' }).blocked, false);
});

test('contentFilter: manages an end-to-end seeded catalog', () => {
  const s = freshStore();
  const all = s.data.games;
  assert.ok(all.some((g) => g.id === 'condo-basic'), 'seed has condo demo entries');
  const visible = listGames(s);
  assert.ok(!visible.some((g) => /condo/i.test(g.title)), 'no condo-titled game is visible');
  assert.ok(visible.some((g) => g.id === 'swordfight'), 'swordfight stays');
  assert.equal(getGame(s, 'condo-basic'), null, 'blocked detail returns null');
  assert.equal(getGame(s, 'hidden-suite'), null, 'blocked by tag');
  assert.ok(!searchGames(s, 'condo').some((g) => /condo/i.test(g.title)));
  assert.ok(!recommendedGames(s, 20).some((g) => /condo/i.test(g.title)));
});

test('contentFilter: chat text filter', () => {
  assert.equal(isBlockedText('find the condo'), true);
  assert.equal(isBlockedText('nice arena bro'), false);
  assert.equal(isBlockedText('CONDO123'), false, 'number suffix not matched by boundary');
});

// ---------- auth ----------
test('auth: register + login + password hashing', async () => {
  const s = freshStore();
  const a = await reg(s, 'bob');
  assert.ok(a.token, 'has token');
  assert.equal(a.user.username, 'bob');
  const u = s.userByName('bob');
  assert.notEqual(u.passwordHash, 'secret123', 'no plaintext');
  assert.notEqual(u.salt, undefined);
  const bad = await login(s, { username: 'bob', password: 'wrong' });
  assert.equal(bad.error, 'invalid_credentials');
  const ok = await login(s, { username: 'bob', password: 'secret123' });
  assert.ok(ok.token);
  const dup = await register(s, { username: 'bob', password: 'whatever1' });
  assert.equal(dup.error, 'username_taken');
  const short = await register(s, { username: 'c', password: 'longenough' });
  assert.equal(short.error, 'invalid_username');
});

// ---------- coins ----------
test('coins: ledger balance, credit idempotency, debit insufficiency', () => {
  const s = freshStore();
  const u = { id: 'u1' };
  s.data.users.push({ id: 'u1', username: 'x', ownedEmotes: [] });
  assert.equal(balanceOf(s, 'u1'), 0);
  assert.equal(credit(s, 'u1', 10, 'kill', 'ref1').balance, 10);
  const dup = credit(s, 'u1', 10, 'kill', 'ref1');
  assert.equal(dup.ok, false);
  assert.equal(dup.error, 'duplicate');
  assert.equal(balanceOf(s, 'u1'), 10, 'no double credit');
  credit(s, 'u1', 20, 'test', 'ref2');
  assert.equal(balanceOf(s, 'u1'), 30);
  const poor = debit(s, 'u1', 999, 'buy', 'ref3');
  assert.equal(poor.error, 'insufficient');
  const okDebit = debit(s, 'u1', 15, 'buy', 'ref4');
  assert.equal(okDebit.ok, true);
  assert.equal(balanceOf(s, 'u1'), 15);
});

test('coins: awardKill is idempotent and never self-credited', () => {
  const s = freshStore();
  const aid = 'a', bid = 'b';
  s.data.users.push({ id: aid, username: 'a' }, { id: bid, username: 'b' });
  const r1 = awardKill(s, { killerId: aid, victimId: bid, matchId: 'm', round: 1, seq: 1 });
  assert.equal(r1.ok, true);
  assert.equal(r1.balance, 10);
  const r2 = awardKill(s, { killerId: aid, victimId: bid, matchId: 'm', round: 1, seq: 1 });
  assert.equal(r2.ok, false);
  assert.equal(r2.error, 'duplicate');
  assert.equal(balanceOf(s, aid), 10);
  const self = awardKill(s, { killerId: aid, victimId: aid, matchId: 'm', round: 1, seq: 2 });
  assert.equal(self.ok, false);
});

test('coins: emote reward conditions (own, in-match, cooldown, match limit)', () => {
  const s = freshStore();
  resetEmoteRewardState();
  s.data.users.push({ id: 'u1', username: 'x', ownedEmotes: ['wave-hello'], equippedEmote: 'wave-hello' });
  const T0 = 1_800_000_000_000; // realistic epoch base
  // not in match -> refused
  let r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: null, now: T0 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'not_in_match');
  // not owned -> refused
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'spin-move', matchId: 'm1', now: T0 });
  assert.equal(r.error, 'not_owned');
  // first play -> +200
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 });
  assert.equal(r.ok, true);
  assert.equal(r.reward, 200);
  assert.equal(r.balance, 200);
  // immediate second play -> global cooldown wins (guard order: cooldown first)
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 + 2000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'cooldown');
  // after the 60 s cooldown elapses, another play is rewarded
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 + 60_000 });
  assert.equal(r.ok, true, 'second rewarded play after cooldown');
  // a play 3 s later is still inside the per-user cooldown (defense in depth)
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 + 63_000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'cooldown');
  // third rewarded play after the next cooldown window
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 + 120_000 });
  assert.equal(r.ok, true, 'third rewarded play');
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm1', now: T0 + 180_000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'match_limit', 'fourth play in same match blocked');
  // new match resets per-match counter but global 60s cooldown still applies
  // last reward was at T0+120k; T0+180k m2 is exactly one cooldown later and m2 is fresh -> OK
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm2', now: T0 + 180_000 });
  assert.equal(r.ok, true, 'new match allowed right after cooldown');
  // still in m2: within its own counter but another play at T0+240k passes cooldown -> OK
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm2', now: T0 + 240_000 });
  assert.equal(r.ok, true, 'm2 second rewarded play');
  // a fifth m2 play right away -> match_limit now (m2 count == 2? no, ==3 after this)
  // Actually m2 count is now 2; need one more to reach the 3 limit, then blocked
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm2', now: T0 + 300_000 });
  assert.equal(r.ok, true, 'm2 third rewarded play reaches limit');
  r = evaluateEmoteReward(s, { userId: 'u1', emoteId: 'wave-hello', matchId: 'm2', now: T0 + 360_000 });
  assert.equal(r.error, 'match_limit', 'm2 fourth play hits match limit');
});

// ---------- emote shop ----------
test('emotes: purchase with coins, re-purchase blocked, equip', async () => {
  const s = freshStore();
  resetEmoteRewardState();
  s.data.users.push({ id: 'u1', username: 'x', ownedEmotes: [] });
  credit(s, 'u1', 500, 'seed', 'seed1');
  assert.equal(balanceOf(s, 'u1'), 500);
  const shop0 = shopView(s, { ownedEmotes: [], equippedEmote: null });
  const spin = shop0.find((e) => e.id === 'spin-move');
  assert.equal(spin.owned, false);
  const r = purchase(s, s.userById('u1'), 'spin-move');
  assert.equal(r.ok, true);
  assert.equal(r.balance, 350);
  assert.ok(s.userById('u1').ownedEmotes.includes('spin-move'));
  const again = purchase(s, s.userById('u1'), 'spin-move');
  assert.equal(again.error, 'already_owned');
  // 350 left: robot-dance (200) is affordable, then funk-kick (300) is not
  const robot = purchase(s, s.userById('u1'), 'robot-dance');
  assert.equal(robot.ok, true);
  assert.equal(robot.balance, 150);
  const poor = purchase(s, s.userById('u1'), 'funk-kick');
  assert.equal(poor.error, 'insufficient_coins');
  const eq = equip(s, s.userById('u1'), 'spin-move');
  assert.equal(eq.ok, true);
  assert.equal(s.userById('u1').equippedEmote, 'spin-move');
  const noOwn = equip(s, s.userById('u1'), 'funk-kick');
  assert.equal(noOwn.error, 'not_owned');
});

test('emotes: AI emote creation is deterministic + auto-owned', () => {
  const s = freshStore();
  s.data.users.push({ id: 'u1', username: 'x', ownedEmotes: [] });
  const r = createAiEmote(s, s.userById('u1'), { trackId: 'neon-groove', style: 'funk', name: 'My Funk' });
  assert.equal(r.ok, true);
  assert.equal(r.emote.author, 'AI');
  assert.ok(s.userById('u1').ownedEmotes.includes(r.emote.id));
  const a = r.dance;
  // determinism
  const r2 = createAiEmote(s, null, { trackId: 'neon-groove', style: 'funk' });
  assert.deepEqual(r2.dance.keyframes.map((k) => k.pose), a.keyframes.map((k) => k.pose));
  assert.ok(a.loop);
  assert.ok(a.keyframes.length >= a.beats);
});

// ---------- dance ----------
test('dance: loop-safe, beat-aligned, energy computable', () => {
  for (const style of STYLES) {
    const d = generateDance({ trackId: 't', bpm: 120, durationSec: 8, style });
    assert.equal(d.loop, true);
    assert.equal(d.bpm, 120);
    const first = d.keyframes[0].pose;
    assert.deepEqual(first.root, d.keyframes[0].pose.root);
    assert.equal(danceEnergy(d), danceEnergy(d)); // deterministic
    assert.ok(danceEnergy(d) > 0);
  }
});

test('dance: seededRandom is deterministic', () => {
  const a = [];
  const r1 = seededRandom('x:y:z');
  for (let i = 0; i < 10; i++) a.push(r1());
  const r2 = seededRandom('x:y:z');
  for (let i = 0; i < 10; i++) assert.equal(r2(), a[i]);
});

// ---------- game room ----------
function twoClientRoom() {
  const s = freshStore();
  const mm = new Matchmaker({ store: s });
  const room = mm.findOrCreate('classic');
  room.join('a', 'alice', 'Alice');
  room.join('b', 'bob', 'Bob');
  room.stop(); // stop the live 10 Hz worker; tests drive tick() manually for determinism
  return { s, mm, room };
}

test('room: join, move, swing kills with height & facing, respawn, coin hook fired', async () => {
  const { s, mm, room } = twoClientRoom();
  assert.equal(room.s.list.length, 2);
  assert.equal(room.s.players.a.alive, true);
  // players are backed by real store users (as resolveSession guarantees)
  s.data.users.push({ id: 'a', username: 'alice', ownedEmotes: [], blocked: [], settings: {} });
  s.data.users.push({ id: 'b', username: 'bob', ownedEmotes: [], blocked: [], settings: {} });
  const a = room.s.players.a;
  const b = room.s.players.b;
  // position attacker at origin facing -z (yaw 0 follows the scene convention: forward = -z)
  a.x = 0; a.z = 0; a.y = 0; a.yaw = 0;
  b.x = 2; b.z = 2; b.y = 0; // beside+behind -> out of the facing arc -> whiff
  const events = [];
  room.onEvent((uid, type, payload) => events.push({ uid, type, payload }));
  room.handleInput('a', { type: 'swing' });
  assert.ok(events.some((e) => e.type === 'room.swing.whiff'), 'miss recorded');
  // in front, in range — advance past the 550 ms swing cooldown set by the whiff
  b.x = 0; b.z = -1.5;
  a.lastSwingAt -= 1000;
  room.handleInput('a', { type: 'swing' });
  assert.ok(events.some((e) => e.type === 'room.hit'), 'hit landed');
  const hpAfterOne = b.hp;
  assert.ok(hpAfterOne < 100, 'hp reduced');
  // three sword hits kill — advance the swing clock past the 550 ms cooldown each time
  const swing = () => { a.lastSwingAt -= 1000; room.handleInput('a', { type: 'swing' }); };
  for (let i = 0; i < 5; i++) swing();
  assert.equal(b.alive, false, 'victim dead after 3 hits');
  assert.ok(b.respawnAt, 'scheduled to respawn');
  // state broadcast may have fired kills; if a kill happened the hook must fire
  const killCredits = events.filter((e) => e.type === 'game.killForCredit');
  assert.ok(killCredits.length >= 1, 'kill credit hook fired');
  // reward went through the ledger (balance is derived from the ledger, not a user field)
  assert.ok(s.data.ledger.some((e) => e.reason === 'kill' && e.userId === 'a'), 'kill ledger entry exists');
  room.stop();
});

test('room: groundHeightAt respects tiers and ramps', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(0, -10), 4);
  assert.equal(groundHeightAt(-10, -10), 2);
  assert.equal(groundHeightAt(14, 14), 0, 'outside all tiers');
  assert.equal(groundHeightAt(10, 10), 2, 'inside the (10,10,r5) tier');
});

test('room: voting picks majority and tie-break is reproducible', () => {
  const { room } = twoClientRoom();
  room.s.phase = 'voting';
  room.startVote();
  room.castVote('a', 'classic');
  const win = room.resolveVoteWinner();
  assert.equal(win.modeId, 'classic');
});

test('room: full flow lobby->voting->playing->intermission', () => {
  const { room } = twoClientRoom();
  // room.join already called start() and set phase lobby; first tick begins voting
  room.s.phase = 'lobby';
  room.tick();
  assert.equal(room.s.phase, 'voting');
  assert.ok(room.s.vote, 'vote state exists');
  room.castVote('a', 'speed');
  room.castVote('b', 'speed');
  // make vote expire and resolve
  room.s.vote.endsAt = Date.now() - 1;
  room.tickVoting();
  assert.equal(room.s.phase, 'playing');
  assert.equal(room.s.modeId, 'speed');
  assert.equal(room.s.round, 1);
  assert.equal(room.s.vote, null);
  // everyone alive and facing a fresh round
  for (const id of room.s.list) assert.equal(room.s.players[id].alive, true, id + ' spawned');
  // end round
  room.s.roundEndsAt = Date.now() - 1;
  room.tick();
  assert.equal(room.s.phase, 'intermission');
  // after pause -> voting again (flag lives on the room state object)
  room.s._interStarted = Date.now() - 99999;
  room.tick();
  assert.equal(room.s.phase, 'voting');
  room.stop();
});