// Emberwing sorties: Ring Run, Supply Drop and Storm Landing. Each mission
// owns its start pose, objective tracking, scoring and medal thresholds;
// main.js feeds it the aircraft state and renders what it reports.

import { clamp, wrapAngle } from './math3.js';
import { RINGS, DROP_TARGETS, RUNWAY, terrainHeight } from './world.js';
import { newAircraft } from './flight.js';

export const MISSIONS = {
  rings: {
    kind: 'rings', title: 'RING RUN',
    start: { x: 0, y: 66, z: 790, heading: 0, speed: 54, throttle: 0.78 },
    par: 110,
  },
  drop: {
    kind: 'drop', title: 'SUPPLY DROP',
    start: { x: 0, y: 150, z: 980, heading: 0, speed: 52, throttle: 0.74 },
    par: 300, crates: 6,
  },
  storm: {
    kind: 'storm', title: 'STORM LANDING',
    start: { x: -1150, y: 330, z: -420, heading: 2.35, speed: 56, throttle: 0.7 },
    par: 240, wind: { x: 11, z: 3 },
  },
};

export function startMission(kind) {
  const def = MISSIONS[kind];
  const mission = {
    kind, title: def.title, def,
    time: 0, score: 0, next: 0, done: false, failed: false,
    objective: '', detail: '', target: null,
    cratesLeft: def.crates || 0, crates: [], drops: [],
    wind: def.wind ? { ...def.wind } : { x: 1.5, z: 0.5 },
    gustPhase: Math.random() * 10,
    result: null, prevPos: null, combo: 0,
  };
  refreshObjective(mission);
  return mission;
}

export function missionAircraft(kind) {
  return newAircraft(MISSIONS[kind].start);
}

function refreshObjective(m) {
  if (m.kind === 'rings') {
    m.objective = m.next < RINGS.length
      ? `Fly through ring ${m.next + 1} of ${RINGS.length}` : 'Course complete!';
    m.detail = 'Gold ring is next · centre hits pay bonus';
    m.target = RINGS[m.next] || null;
  } else if (m.kind === 'drop') {
    const t = DROP_TARGETS[m.next];
    m.objective = t ? `Drop a crate on ${t.name}` : 'All camps supplied!';
    m.detail = `Crates left ${m.cratesLeft} · SPACE to drop · lead the target`;
    m.target = t || null;
  } else {
    m.objective = 'Land on the home strip and stop';
    m.detail = 'Crosswind from the west · crab into it · gentle touchdown';
    m.target = { x: RUNWAY.x, z: RUNWAY.z };
  }
}

// Advance mission logic one fixed step. Returns event strings for audio,
// banners and particles: ring, ring-centre, crate-away, crate-hit,
// crate-miss, mission-done, mission-failed.
export function stepMission(m, p, dt, wantDrop) {
  const events = [];
  if (m.done || m.failed) return events;
  m.time += dt;

  // Crates fall with a parachute: fast at first, then a gentle sway down.
  for (const crate of m.crates) {
    if (crate.landed) continue;
    crate.vy = Math.max(crate.vy - 9.81 * dt, -7.5);
    crate.vx += (m.wind.x * 0.7 - crate.vx) * 0.35 * dt;
    crate.vz += (m.wind.z * 0.7 - crate.vz) * 0.35 * dt;
    crate.x += crate.vx * dt; crate.y += crate.vy * dt; crate.z += crate.vz * dt;
    const ground = Math.max(terrainHeight(crate.x, crate.z), 0);
    if (crate.y <= ground + 1) {
      crate.y = ground + 1; crate.landed = true;
      const target = DROP_TARGETS[m.next];
      if (target) {
        const dist = Math.hypot(crate.x - target.x, crate.z - target.z);
        const hit = dist <= target.r;
        m.drops.push({ dist, hit });
        if (hit) {
          const pts = Math.round(400 + 600 * (1 - dist / target.r));
          m.score += pts; m.next++;
          events.push({ type: 'crate-hit', crate, pts, dist });
          if (m.next >= DROP_TARGETS.length) finish(m, p, events, true);
        } else {
          events.push({ type: 'crate-miss', crate, dist });
          if (m.cratesLeft <= 0 && m.crates.every((c) => c.landed)) {
            finish(m, p, events, false, 'Out of crates');
          }
        }
      }
      refreshObjective(m);
    }
  }

  if (m.kind === 'drop' && wantDrop && m.cratesLeft > 0 && !p.onGround) {
    m.cratesLeft--;
    m.crates.push({
      x: p.x, y: p.y - 2, z: p.z,
      vx: Math.sin(p.heading) * p.speed, vy: p.vy - 2,
      vz: -Math.cos(p.heading) * p.speed, landed: false,
    });
    events.push({ type: 'crate-away' });
    refreshObjective(m);
  }

  if (m.kind === 'rings' && m.next < RINGS.length && m.prevPos) {
    const ring = RINGS[m.next];
    const side = (q) => (q.x - ring.x) * ring.nx + (q.y - ring.y) * ring.ny + (q.z - ring.z) * ring.nz;
    const before = side(m.prevPos), after = side(p);
    if (before < 0 && after >= 0) {
      const t = before / (before - after);
      const cx = m.prevPos.x + (p.x - m.prevPos.x) * t;
      const cy = m.prevPos.y + (p.y - m.prevPos.y) * t;
      const cz = m.prevPos.z + (p.z - m.prevPos.z) * t;
      const off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
      if (off <= ring.r) {
        m.combo++;
        const centre = off < ring.r * 0.38;
        const pts = 300 + Math.round(300 * (1 - off / ring.r)) + (centre ? 200 : 0);
        m.score += pts; m.next++;
        events.push({ type: centre ? 'ring-centre' : 'ring', ring, pts, combo: m.combo });
        if (m.next >= RINGS.length) finish(m, p, events, true);
        refreshObjective(m);
      } else if (off <= ring.r * 1.7) {
        events.push({ type: 'ring-near', ring });
        m.combo = 0;
      }
    }
  }

  if (m.kind === 'storm' && p.landed && !p.crashed) {
    const onStrip = Math.abs(p.x - RUNWAY.x) <= RUNWAY.width / 2 + 4
      && Math.abs(p.z - RUNWAY.z) <= RUNWAY.length / 2 + 10;
    finish(m, p, events, onStrip, onStrip ? null : 'Down, but not on the strip');
  }
  if (p.crashed) finish(m, p, events, false, 'The archipelago wins this one');
  if (m.kind !== 'storm' && p.landed && !p.crashed && m.time > 8) {
    // Landed away from the objective: sortie over, scored as it stands.
    if (m.kind === 'rings') finish(m, p, events, m.next >= RINGS.length, 'You put her down early');
    if (m.kind === 'drop' && m.crates.every((c) => c.landed)) {
      finish(m, p, events, m.next >= DROP_TARGETS.length, 'You put her down early');
    }
  }
  m.prevPos = { x: p.x, y: p.y, z: p.z };
  return events;
}

function finish(m, p, events, good, failReason) {
  if (m.done || m.failed) return;
  const timeBonus = good ? Math.max(0, Math.round((m.def.par - m.time) * 6)) : 0;
  const hullBonus = good ? Math.round((100 - p.damage) * 3) : 0;
  const fuelBonus = good ? Math.round(p.fuel * 2) : 0;
  m.score += timeBonus + hullBonus + fuelBonus;
  let stars = 0;
  if (good) {
    stars = 1;
    if (m.time < m.def.par * 1.15 && p.damage < 35) stars = 2;
    if (m.time < m.def.par * 0.85 && p.damage < 12 && p.fuel > 25) stars = 3;
  }
  const mins = Math.floor(m.time / 60), secs = Math.floor(m.time % 60);
  m.result = {
    good, stars, score: m.score,
    title: good ? 'SORTIE COMPLETE' : 'SORTIE OVER',
    sub: good ? subtitleFor(m) : (failReason || 'Better luck next sortie'),
    lines: [
      ['Time', `${mins}:${String(secs).padStart(2, '0')}  (par ${Math.floor(m.def.par / 60)}:${String(m.def.par % 60).padStart(2, '0')})`],
      ['Time bonus', `+${timeBonus}`],
      ['Hull bonus', `+${hullBonus}`],
      ['Fuel bonus', `+${fuelBonus}`],
    ],
  };
  if (good) m.done = true; else m.failed = true;
  events.push({ type: good ? 'mission-done' : 'mission-failed' });
}

function subtitleFor(m) {
  if (m.kind === 'rings') return 'Every ring threaded. The islands approve.';
  if (m.kind === 'drop') return 'Three camps fed for another week.';
  return 'Down safe in a crosswind. Textbook.';
}

// Gust model for the storm: smooth wander plus sharp little kicks.
export function gustAt(m, t) {
  if (m.kind !== 'storm') return Math.sin(t * 0.6 + m.gustPhase) * 0.35;
  return Math.sin(t * 0.9 + m.gustPhase) * 1.7
    + Math.sin(t * 2.7 + m.gustPhase * 2) * 1.1
    + Math.sin(t * 6.1) * 0.45;
}

export { clamp, wrapAngle };
