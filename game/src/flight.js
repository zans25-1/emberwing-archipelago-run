// Emberwing flight model: throttle, lift, stall, banked turns, fuel and
// damage. Pure simulation with no DOM, stepped at a fixed rate by main.js
// and by the headless balance bot, so both fly identical physics.

import { clamp, wrapAngle, DEG } from './math3.js';
import { terrainHeight, isOnRunway, RUNWAY } from './world.js';

export const STALL_SPEED = 21;      // m/s, below this the wing lets go
export const MAX_SPEED = 92;
export const CRUISE = 52;

export function newAircraft(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading || 0, pitch: start.pitch || 0, roll: 0,
    speed: start.speed ?? CRUISE, throttle: start.throttle ?? 0.72,
    vy: 0, fuel: 100, damage: 0, onGround: !!start.onGround,
    stalled: false, crashed: false, landed: false, engineOut: false,
    gForce: 1, sinkRate: 0, time: 0,
  };
}

// input: { pitch: -1..1 (pull +), roll: -1..1 (right +), throttleDelta,
//          brake: bool, wind: {x,z} m/s, gust: number }
// Returns events that happened this step: 'stall','touchdown','crash',
// 'hard-landing','engine-out','overspeed'.
export function stepFlight(p, input, dt) {
  const events = [];
  p.time += dt;
  const wind = input.wind || { x: 0, z: 0 };

  // Throttle lever with a little inertia, like a real quadrant.
  p.throttle = clamp(p.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  if (p.fuel <= 0 && !p.engineOut) { p.engineOut = true; events.push('engine-out'); }
  const thrust = p.engineOut ? 0 : p.throttle * 15.5;

  // Fuel burn: full power drinks, idle sips. A sortie is a decision.
  if (!p.engineOut) p.fuel = Math.max(0, p.fuel - dt * (0.08 + p.throttle * p.throttle * 0.55));

  const authority = clamp(p.speed / 38, 0.25, 1.15);
  if (!p.onGround) {
    // Pitch: elevator plus the nose-drop of a stall and trim stability.
    const wasStalled = p.stalled;
    p.stalled = p.speed < STALL_SPEED;
    if (p.stalled && !wasStalled) events.push('stall');
    p.pitch += input.pitch * 0.85 * authority * dt;
    p.pitch += -p.pitch * 0.22 * dt;                       // trim to level
    if (p.stalled) p.pitch -= 0.55 * dt;                   // nose drops
    p.pitch = clamp(p.pitch, -0.95, 0.75);

    // Roll: ailerons, then the bank itself turns the aircraft.
    p.roll += input.roll * 2.1 * authority * dt;
    p.roll += -p.roll * 0.55 * dt;                         // dihedral
    p.roll = clamp(p.roll, -1.25, 1.25);
    // Arcade-honest turn: real coordinated-turn rate, scaled up so a
    // committed bank actually brings the nose around inside the course.
    const turnRate = (14.5 * Math.tan(p.roll)) / Math.max(p.speed, 16);
    p.heading = wrapAngle(p.heading + turnRate * dt);
    p.gForce = 1 / Math.max(Math.cos(p.roll), 0.35);
  } else {
    p.roll += -p.roll * 6 * dt;
    p.pitch += -p.pitch * 6 * dt;
    if (Math.abs(input.roll) > 0.1 && p.speed > 4) {
      p.heading = wrapAngle(p.heading + input.roll * 0.35 * dt * clamp(p.speed / 20, 0, 1));
    }
  }

  // Speed: thrust against drag, gravity along the flight path, induced
  // drag in a hard bank. Diving buys speed, climbing spends it.
  const drag = 0.0016 * p.speed * p.speed + 0.9 / Math.max(p.speed, 8)
    + Math.abs(Math.sin(p.roll)) * 1.6;
  let accel = thrust - drag - 9.81 * Math.sin(p.pitch) * 0.82;
  if (p.onGround) {
    accel -= 1.1;                                          // rolling friction
    if (input.brake) accel -= 7;
    if (p.speed < 0.4 && thrust < 2) accel = Math.max(accel, -p.speed / dt);
  }
  p.speed = clamp(p.speed + accel * dt, 0, MAX_SPEED + 18);
  if (p.speed > MAX_SPEED && Math.random() < dt * 2) events.push('overspeed');

  // Vertical: flight-path climb minus stall sink.
  const stallSink = p.stalled ? (STALL_SPEED - p.speed) * 0.85 + 2.5 : 0;
  const lowSpeedSink = p.speed < 30 ? (30 - p.speed) * 0.12 : 0;
  p.vy = p.onGround ? 0 : p.speed * Math.sin(p.pitch) - stallSink - lowSpeedSink;
  p.sinkRate = -p.vy;

  const gust = input.gust || 0;
  const vx = Math.sin(p.heading) * p.speed * Math.cos(p.pitch) + wind.x;
  const vz = -Math.cos(p.heading) * p.speed * Math.cos(p.pitch) + wind.z;
  p.x += vx * dt;
  p.z += vz * dt;
  p.y += (p.vy + gust) * dt;
  p.x = clamp(p.x, -2600, 2600);
  p.z = clamp(p.z, -2600, 2600);
  p.y = Math.min(p.y, 640);

  // Ground contact: runway landings, field landings, water, and crashes.
  const ground = Math.max(terrainHeight(p.x, p.z), 0);
  const gearY = ground + 1.6;
  if (p.y <= gearY && !p.crashed) {
    const onStrip = isOnRunway(p.x, p.z, 2);
    const aligned = Math.abs(wrapAngle(p.heading - RUNWAY.heading)) < 0.35
      || Math.abs(wrapAngle(p.heading - RUNWAY.heading - Math.PI)) < 0.35;
    const sink = p.sinkRate;
    if (!p.onGround) {
      if (sink > 9 || Math.abs(p.roll) > 0.85 || (ground <= 0.1 && sink > 5)) {
        p.crashed = true; p.damage = 100; events.push('crash');
      } else {
        if (sink > 4.2) { p.damage = Math.min(100, p.damage + (sink - 4.2) * 9); events.push('hard-landing'); }
        events.push('touchdown');
        p.touchdown = { sink, onStrip, aligned, x: p.x, z: p.z, speed: p.speed };
      }
    }
    p.y = gearY;
    if (!p.crashed) {
      p.onGround = true;
      if (ground <= 0.1) {           // water drag stops you fast, and soaks you
        p.speed = Math.max(0, p.speed - 26 * dt);
        if (p.speed < 3) p.landed = true;
      } else if (!onStrip && p.speed > 26) {
        p.damage = Math.min(100, p.damage + 14 * dt);   // rough field
        p.speed = Math.max(0, p.speed - 9 * dt);
      }
      if (p.speed < 2.5 && p.throttle < 0.25) p.landed = true;
    }
  } else if (p.onGround && p.speed > 30 && p.pitch > 0.04) {
    p.onGround = false; p.landed = false;                // rotation: airborne
    events.push('liftoff');
  } else if (p.y > gearY + 2) {
    p.onGround = false;
  }
  if (p.damage >= 100 && !p.crashed) { p.crashed = true; events.push('crash'); }
  return events;
}

export const altitudeFt = (p) => Math.max(0, Math.round(p.y * 3.281));
export const speedKt = (p) => Math.round(p.speed * 1.944);
export const headingDeg = (p) => ((Math.round(p.heading / DEG) % 360) + 360) % 360;
