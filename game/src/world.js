// The Emberwing archipelago: a seeded island heightfield, the home runway,
// the ring course, supply-drop targets and every placed prop. Pure data and
// maths — no DOM — so the balance bot can fly the same world headlessly.

import { clamp, lerp, makeRng, smoothstep } from './math3.js';

export const WORLD_SIZE = 4200;          // metres, square, centred on 0,0
export const SEA_LEVEL = 0;
export const RUNWAY = {
  x: 0, z: 620, heading: 0,             // strip runs north from the village
  length: 340, width: 26, elev: 7,
};

// Island peaks: [x, z, radius, height]. The home island sits south, the
// course threads north between a volcano, twin islets and a lighthouse rock.
const ISLANDS = [
  [0, 760, 560, 46],        // home island (runway + village)
  [-820, 180, 430, 88],     // west ridge
  [780, 60, 470, 120],      // volcano
  [-420, -620, 380, 64],    // twin islet west
  [430, -700, 400, 74],     // twin islet east
  [-80, -1280, 520, 96],    // far north massif
  [1180, -980, 330, 58],
  [-1260, -1020, 360, 70],
  [1240, 720, 380, 52],
  [-1240, 860, 400, 60],
  [60, -260, 240, 30],      // low sand cay mid-course
];

// Deterministic value noise for craggy coastlines.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, z, scale) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}

export function terrainHeight(x, z) {
  let h = -14;
  for (const [ix, iz, r, peak] of ISLANDS) {
    const dx = x - ix, dz = z - iz;
    const d2 = (dx * dx + dz * dz) / (r * r);
    if (d2 < 4) h += peak * Math.exp(-d2 * 1.9);
  }
  const detail = (valueNoise(x, z, 190) - 0.5) * 26
    + (valueNoise(x, z, 64) - 0.5) * 9
    + (valueNoise(x, z, 23) - 0.5) * 2.6;
  h += detail * clamp((h + 12) / 40, 0, 1);
  // Flatten the airfield bench so the strip sits on honest ground.
  const rx = Math.abs(x - RUNWAY.x), rz = Math.abs(z - RUNWAY.z);
  const bench = smoothstep(150, 60, rx) * smoothstep(300, 210, rz);
  h = lerp(h, RUNWAY.elev, bench);
  return h;
}

export function isOnRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin
    && Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// Ring course: eight gates threading the archipelago north then home.
// Each ring faces the incoming pilot: normal points back along the course.
export const RINGS = [
  { x: 0,    y: 95,  z: 300,  r: 24 },
  { x: -330, y: 130, z: -60,  r: 23 },
  { x: -120, y: 95,  z: -330, r: 22 },
  { x: 300,  y: 150, z: -470, r: 23 },
  { x: 560,  y: 210, z: -120, r: 24 },
  { x: 330,  y: 130, z: 260,  r: 22 },
  { x: -60,  y: 105, z: 520,  r: 23 },
  { x: 0,    y: 70,  z: 760,  r: 25 },
].map((ring, i, all) => {
  const prev = i === 0 ? { x: 0, y: 60, z: 620 } : all[i - 1];
  const dx = ring.x - prev.x, dy = ring.y - prev.y, dz = ring.z - prev.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { ...ring, nx: dx / len, ny: dy / len, nz: dz / len };
});

// Supply-drop target zones on three outlying settlements.
export const DROP_TARGETS = [
  { x: -760, z: 210, r: 46, name: 'West Ridge camp' },
  { x: 430, z: -700, r: 46, name: 'Twin Islet village' },
  { x: -90, z: -1240, r: 52, name: 'North Massif station' },
].map((t) => ({ ...t, y: Math.max(terrainHeight(t.x, t.z), 2) }));

// Placed props, all from one seed so every pilot sees the same islands.
export function buildProps() {
  const rng = makeRng(20261219);
  const trees = [], houses = [], clouds = [], boats = [], rocks = [];
  let guard = 0;
  while (trees.length < 420 && guard++ < 6000) {
    const x = (rng() - 0.5) * WORLD_SIZE * 0.92;
    const z = (rng() - 0.5) * WORLD_SIZE * 0.92;
    const h = terrainHeight(x, z);
    if (h < 3 || h > 78 || isOnRunway(x, z, 46)) continue;
    trees.push({ x, z, y: h, s: 0.8 + rng() * 0.9, hue: rng() });
  }
  guard = 0;
  while (rocks.length < 90 && guard++ < 3000) {
    const x = (rng() - 0.5) * WORLD_SIZE * 0.95;
    const z = (rng() - 0.5) * WORLD_SIZE * 0.95;
    const h = terrainHeight(x, z);
    if (h < -3 || h > 14) continue;
    rocks.push({ x, z, y: Math.max(h, -1), s: 2 + rng() * 5, rot: rng() * 6.28 });
  }
  // Village beside the strip: white walls, terracotta roofs, lit windows.
  for (let i = 0; i < 26; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (52 + rng() * 90);
    const z = RUNWAY.z + 60 + rng() * 210;
    houses.push({
      x, z, y: terrainHeight(x, z), w: 9 + rng() * 7, d: 8 + rng() * 6,
      h: 5 + rng() * 4, rot: (rng() - 0.5) * 0.5, tone: rng(),
    });
  }
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rng() - 0.5) * WORLD_SIZE, z: (rng() - 0.5) * WORLD_SIZE,
      y: 240 + rng() * 190, s: 60 + rng() * 130, drift: 1.5 + rng() * 2.5,
      puffs: 4 + Math.floor(rng() * 4), seed: rng() * 100,
    });
  }
  for (let i = 0; i < 9; i++) {
    boats.push({
      x: (rng() - 0.5) * 2600, z: (rng() - 0.5) * 2600,
      heading: rng() * 6.28, speed: 3 + rng() * 4, tone: rng(),
    });
  }
  const lighthouse = { x: 1180, z: -980, y: Math.max(terrainHeight(1180, -980), 4) };
  const turbines = [-880, -760, -640].map((x) => ({
    x, z: 300, y: Math.max(terrainHeight(x, 300), 6), phase: rng() * 6.28,
  }));
  return { trees, houses, clouds, boats, rocks, lighthouse, turbines };
}

// Colour ramp for terrain by height and slope, golden-hour palette.
export function terrainColor(h, slope) {
  if (h < 0.6) return [38, 110, 138];                    // lagoon shallows
  if (h < 2.4) return [232, 205, 150];                   // sand
  if (h < 26) return slope > 0.55 ? [96, 128, 74] : [74, 148, 82];
  if (h < 58) return slope > 0.6 ? [112, 104, 88] : [58, 122, 70];
  if (h < 92) return slope > 0.5 ? [128, 112, 96] : [84, 110, 78];
  return [238, 240, 244];                                // snow caps
}
