// Balance bot: weak, average and greedy autopilots fly the real Ring Run
// through the same flight model and mission logic the browser uses.
// Run: node tools/balance-bot.mjs

import { stepFlight } from '../game/src/flight.js';
import { startMission, missionAircraft, stepMission, gustAt } from '../game/src/missions.js';
import { makeRng, clamp, wrapAngle } from '../game/src/math3.js';

const POLICIES = {
  weak:    { react: 0.45, noise: 0.34, targetSpeed: 44, bankLimit: 0.5 },
  average: { react: 0.8,  noise: 0.14, targetSpeed: 54, bankLimit: 0.85 },
  greedy:  { react: 1.0,  noise: 0.05, targetSpeed: 66, bankLimit: 1.1 },
};

function flyRings(policy, seed) {
  const rng = makeRng(seed);
  const mission = startMission('rings');
  const plane = missionAircraft('rings');
  const dt = 1 / 60;
  let firstRingAt = null;
  // Waypoint pilot: for each ring, fly to an approach gate behind it, then
  // through the ring. A miss loops back to the gate, like a human would.
  let phase = 'gate';
  let seenNext = 0;
  for (let t = 0; t < 420; t += dt) {
    const ring = mission.target;
    if (!ring) break;
    if (mission.next !== seenNext) { seenNext = mission.next; phase = 'gate'; }
    const gate = { x: ring.x - ring.nx * 380, y: ring.y, z: ring.z - ring.nz * 380 };
    const through = { x: ring.x + ring.nx * 70, y: ring.y + ring.ny * 70, z: ring.z + ring.nz * 70 };
    const gateDist = Math.hypot(gate.x - plane.x, gate.y - plane.y, gate.z - plane.z);
    const throughDist = Math.hypot(through.x - plane.x, through.y - plane.y, through.z - plane.z);
    const fwdDot = Math.sin(plane.heading) * ring.nx - Math.cos(plane.heading) * ring.nz;
    if (phase === 'gate' && gateDist < 170 && fwdDot > 0.35) phase = 'through';
    if (phase === 'through' && throughDist < 60) phase = 'gate';  // missed: loop back
    const target = phase === 'gate' ? gate : through;
    const speedGoal = phase === 'gate' ? policy.targetSpeed - 8 : policy.targetSpeed;
    const bearing = Math.atan2(target.x - plane.x, -(target.z - plane.z));
    const headingErr = wrapAngle(bearing - plane.heading);
    const dist = Math.hypot(target.x - plane.x, target.z - plane.z);
    const desiredPitch = clamp(Math.atan2(target.y - plane.y, Math.max(dist, 60)), -0.4, 0.35);
    // Stick-direct control, like a hand on the yoke: aileron proportional
    // to heading error (capped per policy), elevator to pitch error.
    const aileronCap = policy.bankLimit * 0.78;
    const input = {
      pitch: clamp((desiredPitch - plane.pitch) * 3.6, -1, 1) * policy.react
        + (rng() - 0.5) * policy.noise,
      roll: clamp(headingErr * 1.9, -aileronCap, aileronCap) * (0.55 + policy.react * 0.45)
        + (rng() - 0.5) * policy.noise,
      throttleDelta: clamp((speedGoal - plane.speed) * 0.06, -0.55, 0.55),
      brake: false, wind: mission.wind, gust: gustAt(mission, t),
    };
    stepFlight(plane, input, dt);
    const events = stepMission(mission, plane, dt, false);
    for (const ev of events) {
      if ((ev.type === 'ring' || ev.type === 'ring-centre') && firstRingAt === null) {
        firstRingAt = t;
      }
    }
    if (process.env.BOT_DEBUG && Math.abs(t % 5) < dt) {
      console.log(t.toFixed(0), phase, 'next', mission.next,
        'pos', plane.x.toFixed(0), plane.y.toFixed(0), plane.z.toFixed(0),
        'tg', target.x.toFixed(0), target.z.toFixed(0), 'dist', dist.toFixed(0),
        'hdg', (plane.heading * 57.3).toFixed(0), 'roll', plane.roll.toFixed(2),
        'spd', plane.speed.toFixed(0));
    }
    if (mission.done || mission.failed) break;
  }
  return {
    done: mission.done, rings: mission.next, time: mission.time,
    score: mission.score, fuel: Math.round(plane.fuel),
    damage: Math.round(plane.damage), firstRingAt,
  };
}

let failures = 0;
for (const [name, policy] of Object.entries(POLICIES)) {
  const runs = [11, 23, 37, 41, 53].map((seed) => flyRings(policy, seed));
  const finished = runs.filter((r) => r.done).length;
  const times = runs.map((r) => r.time.toFixed(0)).join('/');
  const scores = runs.map((r) => r.score).join('/');
  console.log(
    `${name.padEnd(8)} finished ${finished}/5  times ${times}s  scores ${scores}` +
    `  first-ring ${runs[0].firstRingAt?.toFixed(1)}s  fuel-left ${runs.map((r) => r.fuel).join('/')}`,
  );
  if (name === 'average' && finished < 3) { console.error('FAIL: average bot cannot finish'); failures++; }
  if (name === 'greedy' && finished < 4) { console.error('FAIL: greedy bot cannot finish'); failures++; }
  if (name === 'weak' && finished === 5 && runs.every((r) => r.time < 130)) {
    console.error('FAIL: weak bot finishes too easily — course is trivial'); failures++;
  }
}
process.exit(failures ? 1 : 0);
