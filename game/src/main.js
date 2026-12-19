// EMBERWING — Archipelago Run. A golden-hour bush-plane game over nine
// islands: thread the ring course, drop supplies on island camps, or land
// through a crosswind storm. Chase or cockpit view, keyboard and mouse,
// synthesized sound, no downloads. This file wires the world, flight model,
// missions, renderer, HUD and audio into one fixed-step loop.

import { clamp, lerp, wrapAngle, bodyAxes } from './math3.js';
import { buildProps, RINGS, DROP_TARGETS, RUNWAY, terrainHeight } from './world.js';
import { stepFlight } from './flight.js';
import { startMission, missionAircraft, stepMission, gustAt } from './missions.js';
import {
  Camera, drawSky, drawTerrain, drawRunway, drawRing, drawDropTarget,
  drawProps, drawClouds, drawAircraft, drawPoly, Particles,
} from './render.js';
import { drawHud, drawCockpit, drawTitle, drawResults } from './hud.js';
import { Controls } from './input.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
if (!ctx) document.getElementById('fallback').style.display = 'flex';

const props = buildProps();
const audio = new FlightAudio();
const particles = new Particles();
const cam = new Camera(1280, 720);

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cam.w = W; cam.h = H;
}
window.addEventListener('resize', resize);
resize();

const shotName = new URLSearchParams(location.search).get('shot');

const game = {
  mode: 'title',            // title | flying | results
  missionKind: 'rings',
  mission: startMission('rings'),
  plane: missionAircraft('rings'),
  cockpit: false,
  hover: -1,
  time: 0,
  propAngle: 0,
  camHeading: 0, camPitch: 0,
  shake: 0,
  banner: '', bannerSub: '', bannerAge: 99,
  popups: [],
  titleAngle: 2.4,
  resultAt: 0,
  contrailTimer: 0,
};

function banner(main, sub = '') {
  game.banner = main; game.bannerSub = sub; game.bannerAge = 0;
}
function popup(text, color = '#ffe9a8') {
  game.popups.push({ text, color, age: 0, dx: (Math.random() - 0.5) * 160 });
  if (game.popups.length > 3) game.popups.shift();
}

function beginMission(kind) {
  game.missionKind = kind;
  game.mission = startMission(kind);
  game.plane = missionAircraft(kind);
  game.mode = 'flying';
  game.camHeading = game.plane.heading;
  game.camPitch = game.plane.pitch;
  game.popups = [];
  particles.list = [];
  const names = { rings: 'RING RUN', drop: 'SUPPLY DROP', storm: 'STORM LANDING' };
  const subs = {
    rings: 'Follow the gold rings — centre hits pay double',
    drop: 'SPACE drops a crate — lead the target, mind the wind',
    storm: 'Crosswind from the west — crab in, land gentle, stop on the strip',
  };
  banner(names[kind], subs[kind]);
  audio.click();
}

const controls = new Controls(canvas, {
  onAnyInput: () => audio.unlock(),
  onHover: (x, y) => {
    game.hover = -1;
    if (game.mode !== 'title') return;
    for (let i = 0; i < 3; i++) {
      const cy = 238 + i * 108;
      if (x >= 64 && x <= 664 && y >= cy && y <= cy + 92) game.hover = i;
    }
    canvas.style.cursor = game.hover >= 0 ? 'pointer' : 'default';
  },
  onClick: (x, y) => {
    if (game.mode !== 'title') return;
    for (let i = 0; i < 3; i++) {
      const cy = 238 + i * 108;
      if (x >= 64 && x <= 664 && y >= cy && y <= cy + 92) {
        beginMission(['rings', 'drop', 'storm'][i]);
      }
    }
  },
});

function handleFlightEvents(events) {
  const p = game.plane;
  for (const ev of events) {
    if (ev === 'stall') { audio.warning(); popup('STALL', '#ff7a5c'); }
    if (ev === 'engine-out') { banner('ENGINE OUT', 'Glide her down somewhere soft'); audio.sadTrombone(); }
    if (ev === 'touchdown') {
      const sink = p.touchdown ? p.touchdown.sink : 0;
      audio.touchdown(sink > 4.2);
      particles.burst([p.x, p.y - 1, p.z], 26, 'rgba(230,215,190,A)', 7, 1.1, 0.8, -2);
      if (sink <= 2) popup('GREASED IT', '#57e389');
      else if (sink <= 4.2) popup('TOUCHDOWN', '#ffe9a8');
      game.shake = Math.max(game.shake, sink * 0.12);
    }
    if (ev === 'hard-landing') { popup('HARD LANDING — hull damage', '#ff7a5c'); game.shake = 1; }
    if (ev === 'crash') {
      audio.crash(); game.shake = 2.2;
      particles.burst([p.x, p.y + 1, p.z], 90, 'rgba(255,140,50,A)', 15, 1.6, 1.1, -5);
      particles.burst([p.x, p.y + 2, p.z], 50, 'rgba(60,60,66,A)', 8, 2.4, 1.6, 2);
    }
    if (ev === 'liftoff') popup('AIRBORNE', '#9fe8ff');
    if (ev === 'overspeed') { game.shake = Math.max(game.shake, 0.35); audio.nearMiss(); }
  }
}

function handleMissionEvents(events) {
  const p = game.plane;
  for (const ev of events) {
    if (ev.type === 'ring' || ev.type === 'ring-centre') {
      audio.ringChime(ev.combo);
      popup(ev.type === 'ring-centre' ? `CENTRE! +${ev.pts}` : `+${ev.pts}`,
        ev.type === 'ring-centre' ? '#57e389' : '#ffe9a8');
      particles.burst([ev.ring.x, ev.ring.y, ev.ring.z], 42, 'rgba(255,200,80,A)', 11, 1.1, 0.6, -1);
      if (game.mission.next === RINGS.length - 1) banner('LAST RING', 'Bring her home');
    }
    if (ev.type === 'ring-near') { audio.nearMiss(); popup('SO CLOSE — swing back', '#9fe8ff'); }
    if (ev.type === 'crate-away') audio.dropWhistle();
    if (ev.type === 'crate-hit') {
      audio.crateLand(true);
      popup(`DELIVERED +${ev.pts}`, '#57e389');
      particles.burst([ev.crate.x, ev.crate.y + 2, ev.crate.z], 36, 'rgba(87,227,137,A)', 8, 1.2, 0.7, -3);
      banner('CAMP SUPPLIED', `${Math.round(ev.dist)} m from the marker`);
    }
    if (ev.type === 'crate-miss') {
      audio.crateLand(false);
      popup(`MISSED by ${Math.round(ev.dist)} m`, '#ff9a7a');
    }
    if (ev.type === 'mission-done') {
      audio.fanfare();
      particles.burst([p.x, p.y + 4, p.z], 80, 'rgba(255,210,90,A)', 13, 1.8, 0.7, -3);
      game.mode = 'results'; game.resultAt = game.time;
    }
    if (ev.type === 'mission-failed') {
      audio.sadTrombone();
      game.mode = 'results'; game.resultAt = game.time;
    }
  }
}

function stepSimulation(dt, input) {
  const p = game.plane, m = game.mission;
  const gust = gustAt(m, game.time);
  const flightEvents = stepFlight(p, {
    pitch: input.pitch, roll: input.roll,
    throttleDelta: input.throttleDelta, brake: input.brake,
    wind: m.wind, gust,
  }, dt);
  handleFlightEvents(flightEvents);
  handleMissionEvents(stepMission(m, p, dt, input.drop));
  if (p.stalled || (m.kind === 'storm' && p.y - Math.max(terrainHeight(p.x, p.z), 0) < 90 && p.sinkRate > 6)) {
    audio.warning();
  }
  // Wingtip contrails at speed, spray in the rain.
  game.contrailTimer -= dt;
  if (!p.onGround && p.speed > 44 && game.contrailTimer <= 0) {
    game.contrailTimer = 0.045;
    const axes = bodyAxes(p.heading, p.pitch, p.roll);
    for (const side of [-5.6, 5.6]) {
      particles.trail([
        p.x + axes.right[0] * side, p.y + axes.right[1] * side + 0.9,
        p.z + axes.right[2] * side,
      ], 'rgba(255,250,240,A)');
    }
  }
  for (const boat of props.boats) {
    boat.x += Math.sin(boat.heading) * boat.speed * dt;
    boat.z += -Math.cos(boat.heading) * boat.speed * dt;
    if (Math.abs(boat.x) > 1900 || Math.abs(boat.z) > 1900) boat.heading += Math.PI;
  }
}

function placeCamera(dt) {
  const p = game.plane;
  if (game.mode === 'title') {
    // Scenic title pose: cruising in over the lagoon toward the home
    // island, village and strip ahead, gentle bank and bob.
    p.x = 540 + Math.sin(game.time * 0.05) * 60;
    p.z = 1180 - (game.time * 6 % 260);
    p.y = 152 + Math.sin(game.time * 0.4) * 7;
    p.heading = -0.52 + Math.sin(game.time * 0.11) * 0.05;
    p.pitch = 0.01; p.roll = -0.22 + Math.sin(game.time * 0.3) * 0.06;
    p.speed = 54; p.throttle = 0.74;
    game.camHeading = p.heading - 0.4; game.camPitch = 0;
  }
  const turn = 1 - Math.exp(-3.2 * dt);
  game.camHeading += wrapAngle(p.heading - game.camHeading) * turn;
  game.camPitch = lerp(game.camPitch, p.pitch, 1 - Math.exp(-2.4 * dt));
  const shakeX = game.shake > 0.02 ? (Math.random() - 0.5) * game.shake : 0;
  const shakeY = game.shake > 0.02 ? (Math.random() - 0.5) * game.shake : 0;
  if (game.cockpit && game.mode !== 'title') {
    const axes = bodyAxes(p.heading, p.pitch, p.roll);
    cam.place([
      p.x + axes.up[0] * 1.7 + axes.fwd[0] * 0.4,
      p.y + axes.up[1] * 1.7 + axes.fwd[1] * 0.4,
      p.z + axes.up[2] * 1.7 + axes.fwd[2] * 0.4,
    ], p.heading + shakeX * 0.01, p.pitch + shakeY * 0.01, p.roll, 72);
  } else {
    const axes = bodyAxes(game.camHeading, game.camPitch * 0.72, p.roll * 0.42);
    const back = 27, up = 7.5;
    cam.place([
      p.x - axes.fwd[0] * back + axes.up[0] * up,
      Math.max(p.y - axes.fwd[1] * back + axes.up[1] * up,
        Math.max(terrainHeight(p.x, p.z), 0) + 3),
      p.z - axes.fwd[2] * back + axes.up[2] * up,
    ], game.camHeading + shakeX * 0.008, game.camPitch * 0.72 - 0.055 + shakeY * 0.008,
    p.roll * 0.42, 68);
  }
}

function drawCrates() {
  for (const crate of game.mission.crates) {
    const s = 1.5;
    drawPoly(ctx, cam, [
      [crate.x - s, crate.y, crate.z - s], [crate.x + s, crate.y, crate.z - s],
      [crate.x + s, crate.y + 2.2, crate.z - s], [crate.x - s, crate.y + 2.2, crate.z - s],
    ], '#a9743c');
    drawPoly(ctx, cam, [
      [crate.x - s, crate.y + 2.2, crate.z - s], [crate.x + s, crate.y + 2.2, crate.z - s],
      [crate.x + s, crate.y + 2.2, crate.z + s], [crate.x - s, crate.y + 2.2, crate.z + s],
    ], '#c98d4e');
    if (!crate.landed) {
      const canopy = cam.project([crate.x, crate.y + 8.5, crate.z]);
      const box = cam.project([crate.x, crate.y + 2.2, crate.z]);
      if (canopy && box) {
        const r = clamp(340 / canopy[2], 4, 60);
        ctx.beginPath();
        ctx.arc(canopy[0], canopy[1], r, Math.PI, 0);
        ctx.closePath();
        ctx.fillStyle = '#ff7a2a'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(canopy[0] - r, canopy[1]); ctx.lineTo(box[0], box[1]);
        ctx.moveTo(canopy[0] + r, canopy[1]); ctx.lineTo(box[0], box[1]);
        ctx.moveTo(canopy[0], canopy[1] - r * 0.4); ctx.lineTo(box[0], box[1]);
        ctx.stroke();
      }
    }
  }
}

function drawRain() {
  ctx.strokeStyle = 'rgba(200,220,240,0.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < 130; i++) {
    const x = ((i * 173 + game.time * 620) % (W + 80)) - 40;
    const y = ((i * 269 + game.time * 980) % (H + 60)) - 30;
    ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 22);
  }
  ctx.stroke();
}

function render(input) {
  const p = game.plane, m = game.mission;
  const storm = m.kind === 'storm' && game.mode !== 'title';
  drawSky(ctx, cam, storm);
  drawTerrain(ctx, cam);
  drawRunway(ctx, cam, game.time);
  if (m.kind === 'rings' || game.mode === 'title') {
    RINGS.forEach((ring, i) => {
      const state = game.mode === 'title'
        ? (i === 0 ? 'next' : 'todo')
        : i < m.next ? 'done' : i === m.next ? 'next' : 'todo';
      if (cam.depthOf([ring.x, ring.y, ring.z]) > -40) drawRing(ctx, cam, ring, state, game.time);
    });
  }
  if (m.kind === 'drop' && game.mode !== 'title') {
    DROP_TARGETS.forEach((t, i) => {
      drawDropTarget(ctx, cam, t, i < m.next ? 'done' : i === m.next ? 'next' : 'todo', game.time);
    });
  }
  drawProps(ctx, cam, props, game.time);
  drawCrates();
  particles.draw(ctx, cam);
  if (!game.cockpit || game.mode === 'title') {
    drawAircraft(ctx, cam, p, game.time, game.propAngle);
  }
  drawClouds(ctx, cam, props, game.time, storm);
  if (storm) drawRain();

  if (game.mode === 'title') {
    drawTitle(ctx, W, H, game.hover);
  } else {
    if (game.cockpit) drawCockpit(ctx, W, H, p, input, game.time);
    drawHud(ctx, W, H, p, m, {
      banner: game.banner, bannerSub: game.bannerSub, bannerAge: game.bannerAge,
      popups: game.popups,
      showControls: !shotName && m.time < 14,
      cockpit: game.cockpit,
      windText: m.kind === 'storm' && !p.onGround
        ? `WIND ${Math.round(Math.hypot(m.wind.x, m.wind.z) * 1.944)} kt crosswind` : '',
    });
    if (game.mode === 'results' && m.result) drawResults(ctx, W, H, m.result);
  }
}

// Staged scenes for the entry screenshots: real game state, frozen mid-sortie.
function stageShot(name) {
  const scenes = {
    cover: () => {
      beginMission('rings');
      Object.assign(game.plane, { x: -208, y: 110, z: -214, heading: 0.66, pitch: 0.0, roll: 0.18, speed: 57, throttle: 0.8, fuel: 86 });
      game.mission.next = 2; game.mission.score = 1750; game.mission.time = 52;
      game.mission.objective = 'Fly through ring 3 of 8';
      game.mission.target = RINGS[2];
      banner('RING 2 THREADED', 'Centre hit — keep her smooth');
      popup('+600', '#57e389');
    },
    cockpit: () => {
      beginMission('rings');
      Object.assign(game.plane, { x: 22, y: 102, z: 1006, heading: -0.05, pitch: -0.06, roll: 0.07, speed: 44, throttle: 0.42, fuel: 71 });
      game.mission.next = 7; game.mission.score = 4300; game.mission.time = 118;
      game.mission.objective = 'Fly through ring 8 of 8';
      game.mission.target = RINGS[7];
      game.cockpit = true;
      game.bannerAge = 99;
    },
    drop: () => {
      beginMission('drop');
      Object.assign(game.plane, { x: 322, y: 178, z: -528, heading: 0.46, pitch: -0.03, roll: 0.14, speed: 49, throttle: 0.68, fuel: 78 });
      game.mission.next = 1; game.mission.score = 920; game.mission.time = 96;
      game.mission.cratesLeft = 4;
      game.mission.objective = 'Drop a crate on Twin Islet village';
      game.mission.detail = 'Crates left 4 · SPACE to drop · lead the target';
      game.mission.target = DROP_TARGETS[1];
      game.mission.crates.push({ x: 398, y: 108, z: -638, vx: 8, vy: -7, vz: -14, landed: false });
      banner('CRATE AWAY', 'Parachute open — watch her drift');
    },
    storm: () => {
      beginMission('storm');
      Object.assign(game.plane, { x: 64, y: 92, z: 1130, heading: -0.13, pitch: -0.06, roll: 0.14, speed: 41, throttle: 0.38, fuel: 64 });
      game.mission.score = 0; game.mission.time = 132;
      game.bannerAge = 99;
    },
  };
  if (scenes[name]) {
    scenes[name]();
    game.camHeading = game.plane.heading;
    game.camPitch = game.plane.pitch;
    game.time = 37.5;
    if (game.bannerAge < 90) game.bannerAge = 0.4;
    for (let i = 0; i < 16; i++) {
      particles.trail([
        game.plane.x - Math.sin(game.plane.heading) * i * 2.2 + (i % 2 ? 5 : -5),
        game.plane.y + 1 - i * 0.06,
        game.plane.z + Math.cos(game.plane.heading) * i * 2.2,
      ], 'rgba(255,250,240,A)');
    }
    for (const pt of particles.list) pt.age = Math.random() * 0.9;
  }
}
if (shotName) stageShot(shotName);

let last = performance.now();
let accumulator = 0;
const STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const input = controls.read();

  if (input.mute) { audio.setMuted(!audio.muted); popup(audio.muted ? 'MUTED' : 'SOUND ON'); }
  if (game.mode === 'title' && input.pick >= 0) beginMission(['rings', 'drop', 'storm'][input.pick]);
  if (game.mode === 'flying') {
    if (input.cockpit) { game.cockpit = !game.cockpit; audio.click(); }
    if (input.restart) beginMission(game.missionKind);
    if (input.escape) { game.mode = 'title'; game.cockpit = false; }
  } else if (game.mode === 'results') {
    if (input.enter || input.restart) beginMission(game.missionKind);
    if (input.escape) { game.mode = 'title'; game.cockpit = false; }
    if (input.pick >= 0) beginMission(['rings', 'drop', 'storm'][input.pick]);
  }

  if (!shotName) {
    game.time += dt;
    game.bannerAge += dt;
    game.shake *= Math.exp(-3.4 * dt);
    for (const pop of game.popups) pop.age += dt;
    game.popups = game.popups.filter((pop) => pop.age < 1.7);
    if (game.mode === 'title') game.titleAngle += dt * 0.075;
    if (game.mode === 'flying') {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP && steps < 5) {
        stepSimulation(STEP, input);
        accumulator -= STEP; steps++;
        if (game.mode !== 'flying') break;
      }
      if (steps === 5) accumulator = 0;
    }
    particles.update(dt);
    const rpm = game.plane.engineOut ? 0 : 0.3 + game.plane.throttle;
    game.propAngle += dt * (6 + rpm * 46);
    audio.update(game.plane, game.mode === 'flying');
  } else {
    game.propAngle = 0.7;
  }

  placeCamera(shotName ? 1 : dt);
  render(input);
  controls.endFrame();
}
requestAnimationFrame(frame);
