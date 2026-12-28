// AI dance generator.
// Generates an ORIGINAL dance routine locked to a track's tempo. Deterministic:
// same (trackId, style, bpm) always produces the same routine (so it can be stored
// as an emote and replayed identically). No existing choreography is copied —
// poses are composed from procedural primitives (bob, sway, arm pump, spin, …).

export const STYLES = ['groove', 'spin', 'robot', 'wave', 'funk'];
export const RIG_PARTS = ['root', 'torso', 'head', 'armL', 'armR', 'legL', 'legR'];

// Small deterministic PRNG (mulberry32) seeded from a string.
export function seededRandom(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function zeroPose() {
  return {
    root: { x: 0, y: 0, z: 0, yaw: 0 },
    torso: { x: 0, y: 0, z: 0 },
    head: { x: 0, y: 0, z: 0 },
    armL: { x: 0, y: 0, z: 0 },
    armR: { x: 0, y: 0, z: 0 },
    legL: { x: 0, y: 0, z: 0 },
    legR: { x: 0, y: 0, z: 0 }
  };
}

function clonePose(p) {
  const o = {};
  for (const k of Object.keys(p)) o[k] = { ...p[k] };
  return o;
}

const DEG = Math.PI / 180;

/**
 * Build a routine.
 * @param {object} opts { trackId, bpm, durationSec, style }
 * @returns {{bpm:number, style:string, loop:boolean, beats:number, fps:number, durationSec:number, keyframes:Array<{t:number, pose:object}>}}
 */
export function generateDance({ trackId = 'track', bpm = 120, durationSec = 16, style = 'groove' } = {}) {
  if (!STYLES.includes(style)) style = 'groove';
  const safeBpm = Math.min(200, Math.max(60, Number(bpm) || 120));
  const beatSec = 60 / safeBpm;
  // 8-beat phrase = 2 bars of 4/4; loop length rounded to whole phrases that fit duration
  const phrases = Math.max(1, Math.floor(durationSec / (beatSec * 8)));
  const beats = phrases * 8;
  const totalSec = beats * beatSec;
  const keyPerBeat = 2; // two keyframes per beat (on-beat and off-beat)
  const rand = seededRandom(`${trackId}:${style}:${safeBpm}`);
  const keyframes = [];

  // phrase-level pattern chosen once (so it repeats as a clean loop)
  const pattern = [];
  for (let b = 0; b < 8; b++) {
    pattern.push({
      armUp: rand() < 0.55,
      armSide: rand() < 0.5 ? 1 : -1,
      spin: style === 'spin' && (b === 3 || b === 7),
      bounce: 0.6 + rand() * 0.8,
      lean: (rand() - 0.5) * 2,
      knee: 10 + rand() * 25,
      headTilt: (rand() - 0.5) * 2,
      wave: style === 'wave',
      robot: style === 'robot'
    });
  }

  for (let i = 0; i < beats * keyPerBeat; i++) {
    const t = +(i * beatSec / keyPerBeat).toFixed(4);
    const beatInPhrase = Math.floor(i / keyPerBeat) % 8;
    const phase = (i % keyPerBeat) / keyPerBeat; // 0 or 0.5 (off-beat)
    const p = pattern[beatInPhrase];
    const pose = zeroPose();
    const s = phase === 0 ? 0 : 2; // sign for alternating side

    // beat bounce (vertical bob) — always on-beat, decays off-beat
    const amp = p.bounce;
    pose.root.y = phase === 0 ? 0 : +(amp * 0.08).toFixed(4);

    // torso sway + lean
    pose.torso.z = +(((phase === 0 ? 1 : -1) * 8 * p.lean)).toFixed(2);
    pose.torso.x = style === 'robot' ? (phase === 0 ? 0 : 8) : +((phase === 0 ? 4 : -2) * amp).toFixed(2);
    pose.torso.y = +(((s ? 1 : -1) * 6)).toFixed(2);

    // head
    pose.head.z = +(p.headTilt * 6).toFixed(2);
    pose.head.x = style === 'robot' ? (phase === 0 ? 0 : -6) : +(p.headTilt * 3).toFixed(2);

    // arms
    if (p.armUp) {
      pose.armR.x = phase === 0 ? -150 : -110;
      pose.armL.x = phase === 0 ? -20 : -60;
      pose.armR.z = +(p.armSide * 15).toFixed(2);
    } else {
      pose.armR.x = phase === 0 ? -70 : -30;
      pose.armL.x = phase === 0 ? -30 : -70;
      pose.armR.z = 20;
      pose.armL.z = -20;
    }
    pose.armL.z = +(style === 'wave' ? (phase === 0 ? -85 : -35) : pose.armL.z).toFixed(2);
    if (style === 'wave') pose.armR.z = phase === 0 ? 35 : 85;
    if (style === 'funk') { pose.armR.x = phase === 0 ? -95 : -45; pose.armL.x = phase === 0 ? -45 : -95; }
    if (style === 'robot') { pose.armR.x = phase === 0 ? -90 : 0; pose.armL.x = phase === 0 ? 0 : -90; }

    // legs
    pose.legL.x = phase === 0 ? p.knee : -p.knee * 0.4;
    pose.legR.x = phase === 0 ? -p.knee * 0.4 : p.knee;
    pose.legL.z = phase === 0 ? 4 : -4;
    pose.legR.z = phase === 0 ? -4 : 4;

    // root yaw: spin styles turn a quarter turn on spin beats
    if (p.spin) {
      pose.root.yaw = phase === 0 ? 90 : 90;
      pose.root.y = 0.12;
    } else if (style === 'groove') {
      pose.root.yaw = phase === 0 ? 0 : 6;
    }

    keyframes.push({ t, pose });
  }

  // loop-safe: the next loop starts at the first keyframe's pose
  return {
    bpm: safeBpm,
    style,
    loop: true,
    beats,
    fps: Math.round(safeBpm * keyPerBeat / 60),
    durationSec: +totalSec.toFixed(3),
    keyframes,
    generator: 'nekora-ai-dance-v1'
  };
}

/**
 * Analyse keyframe energy (Movement intensity per second) — used to label dances and
 * to drive the client's music-sync indicator.
 */
export function danceEnergy(dance) {
  let energy = 0;
  const k = dance.keyframes;
  for (let i = 0; i < k.length; i++) {
    const a = k[i].pose;
    const b = k[(i + 1) % k.length].pose;
    for (const part of RIG_PARTS) {
      for (const axis of ['x', 'y', 'z']) {
        if (a[part][axis] !== undefined) energy += Math.abs((b[part][axis] || 0) - (a[part][axis] || 0)) * DEG;
      }
    }
  }
  return +(energy / Math.max(1, dance.durationSec)).toFixed(2);
}
