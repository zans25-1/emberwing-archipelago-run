// Emberwing HUD and screens: speed/altitude tapes, compass ribbon,
// artificial horizon, objective arrow, minimap, lit cockpit instruments,
// title and results. Drawn over the 3D view, never shaken by it.

import { clamp, lerp, DEG } from './math3.js';
import { altitudeFt, speedKt, headingDeg } from './flight.js';
import { RINGS, DROP_TARGETS, RUNWAY, terrainHeight } from './world.js';

const INK = '#fff7e8';
const AMBER = '#ffb84d';
const PANEL = 'rgba(10,18,30,0.62)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL; ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(ctx, str, x, y, size, color = INK, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// Vertical tape (speed left, altitude right) with a boxed current value.
function tape(ctx, x, cy, value, step, label, color) {
  const h = 230, w = 74;
  panel(ctx, x - w / 2, cy - h / 2, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x - w / 2, cy - h / 2, w, h, 10); ctx.clip();
  const pxPerUnit = h / (step * 6);
  const first = Math.floor((value - step * 3.4) / step) * step;
  for (let v = first; v < value + step * 3.4; v += step) {
    if (v < 0) continue;
    const y = cy + (value - v) * pxPerUnit;
    ctx.strokeStyle = 'rgba(255,240,210,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - w / 2 + 6, y); ctx.lineTo(x - w / 2 + 20, y); ctx.stroke();
    text(ctx, String(v), x + 12, y, 15, 'rgba(255,244,220,0.9)');
  }
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(x - w / 2 - 3, cy - 21, w + 6, 42, 8);
  ctx.fillStyle = 'rgba(20,26,38,0.94)'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
  text(ctx, String(value), x, cy, 27, color);
  text(ctx, label, x, cy - h / 2 - 17, 14, AMBER);
}

function compass(ctx, cx, y, heading) {
  const w = 380, h = 44;
  panel(ctx, cx - w / 2, y - h / 2, w, h, 10);
  const pxPerDeg = w / 110;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx - w / 2, y - h / 2, w, h, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let degRaw = Math.floor((heading - 70) / 5) * 5; degRaw <= heading + 70; degRaw += 5) {
    const deg = ((degRaw % 360) + 360) % 360;
    const x = cx + (degRaw - heading) * pxPerDeg;
    const major = deg % 45 === 0;
    ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, y + h / 2 - 4); ctx.lineTo(x, y + h / 2 - (major ? 16 : 10)); ctx.stroke();
    if (major) text(ctx, names[deg], x, y - 7, 19, deg === 0 ? '#ff7a5c' : INK);
    else if (deg % 30 === 0) text(ctx, String(deg / 10), x, y - 6, 13, 'rgba(255,244,220,0.75)');
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(cx - 9, y - h / 2 - 2); ctx.lineTo(cx + 9, y - h / 2 - 2); ctx.lineTo(cx, y - h / 2 + 11);
  ctx.closePath(); ctx.fillStyle = AMBER; ctx.fill();
  text(ctx, `${String(heading).padStart(3, '0')}°`, cx, y + h / 2 + 18, 17, AMBER);
}

// Artificial horizon ball that rolls and pitches with the aircraft.
function horizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-roll);
  const pitchPx = clamp(pitch / DEG, -40, 40) * (r / 34);
  ctx.fillStyle = '#3d7ab5'; ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a5c33'; ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#fff'; ctx.fillRect(-r * 1.6, pitchPx - 1.5, r * 3.2, 3);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2;
  for (const d of [-20, -10, 10, 20]) {
    const y = pitchPx - d * (r / 34), wHalf = d % 20 === 0 ? r * 0.42 : r * 0.26;
    ctx.beginPath(); ctx.moveTo(-wHalf, y); ctx.lineTo(wHalf, y); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29);
  ctx.strokeStyle = 'rgba(255,205,140,0.8)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 6.29); ctx.fillStyle = '#ffd24a'; ctx.fill();
}

function bar(ctx, x, y, w, frac, color, label, valueText) {
  text(ctx, label, x, y - 13, 13, AMBER, 'left');
  text(ctx, valueText, x + w, y - 13, 13, INK, 'right');
  ctx.beginPath(); ctx.roundRect(x, y, w, 13, 6);
  ctx.fillStyle = 'rgba(8,14,24,0.75)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
  const fw = Math.max(0, (w - 4) * clamp(frac, 0, 1));
  if (fw > 2) {
    ctx.beginPath(); ctx.roundRect(x + 2, y + 2, fw, 9, 4);
    ctx.fillStyle = color; ctx.fill();
  }
}

function minimap(ctx, cx, cy, r, p, mission) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29); ctx.clip();
  ctx.fillStyle = 'rgba(18,52,78,0.88)'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  const scale = r / 2100;
  const mx = (x) => cx + x * scale, mz = (z) => cy + z * scale;
  // Island blobs sampled from the real heightfield.
  for (let gz = -2000; gz <= 2000; gz += 130) {
    for (let gx = -2000; gx <= 2000; gx += 130) {
      const h = terrainHeight(gx, gz);
      if (h < 1) continue;
      ctx.beginPath(); ctx.arc(mx(gx), mz(gz), 130 * scale * 0.85, 0, 6.29);
      ctx.fillStyle = h > 70 ? 'rgba(210,205,195,0.9)' : 'rgba(86,150,92,0.9)';
      ctx.fill();
    }
  }
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(mx(RUNWAY.x) - 2, mz(RUNWAY.z - RUNWAY.length / 2), 4, RUNWAY.length * scale);
  if (mission.kind === 'rings') {
    RINGS.forEach((ring, i) => {
      ctx.beginPath(); ctx.arc(mx(ring.x), mz(ring.z), i === mission.next ? 6 : 4, 0, 6.29);
      ctx.fillStyle = i < mission.next ? '#57e389' : i === mission.next ? '#ffbe3c' : 'rgba(120,220,255,0.8)';
      ctx.fill();
    });
  }
  if (mission.kind === 'drop') {
    DROP_TARGETS.forEach((t, i) => {
      ctx.beginPath(); ctx.arc(mx(t.x), mz(t.z), i === mission.next ? 7 : 5, 0, 6.29);
      ctx.fillStyle = i < mission.next ? '#57e389' : i === mission.next ? '#ffd24a' : 'rgba(120,220,255,0.8)';
      ctx.fill();
    });
  }
  ctx.translate(mx(p.x), mz(p.z)); ctx.rotate(p.heading);
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6, 8); ctx.lineTo(0, 4); ctx.lineTo(-6, 8);
  ctx.closePath(); ctx.fillStyle = '#ffb84d'; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29);
  ctx.strokeStyle = 'rgba(255,205,140,0.7)'; ctx.lineWidth = 2.5; ctx.stroke();
  text(ctx, 'N', cx, cy - r - 13, 15, AMBER);
}

export function drawHud(ctx, w, h, p, mission, view) {
  const kt = speedKt(p), ft = altitudeFt(p), hdg = headingDeg(p);
  compass(ctx, w / 2, 44, hdg);
  tape(ctx, 76, h / 2, kt, 20, 'SPEED kt', kt < 48 ? '#ff7a5c' : '#9fe8ff');
  tape(ctx, w - 76, h / 2, ft, 200, 'ALT ft', '#ffe9a8');
  if (!view.cockpit) horizon(ctx, w / 2, h - 104, 62, p.pitch, p.roll);

  // Throttle / fuel / hull, bottom left.
  const bx = 34, bw = 196;
  if (!view.cockpit) {
  bar(ctx, bx, h - 118, bw, p.throttle, '#ffb84d', 'THROTTLE  W/S', `${Math.round(p.throttle * 100)}%`);
  bar(ctx, bx, h - 82, bw, p.fuel / 100, p.fuel < 22 ? '#ff5a4a' : '#57e389', 'FUEL', `${Math.round(p.fuel)}%`);
  bar(ctx, bx, h - 46, bw, 1 - p.damage / 100, p.damage > 55 ? '#ff5a4a' : '#9fe8ff', 'HULL', `${Math.round(100 - p.damage)}%`);
  }

  // Mission card, top left.
  panel(ctx, 24, 24, 356, 104, 12);
  text(ctx, mission.title, 44, 50, 21, AMBER, 'left', 800);
  text(ctx, mission.objective, 44, 80, 17, INK, 'left', 600);
  text(ctx, mission.detail, 44, 106, 14.5, 'rgba(255,240,215,0.85)', 'left', 600);

  // Score + clock, top right.
  panel(ctx, w - 244, 24, 220, 78, 12);
  text(ctx, `SCORE ${mission.score}`, w - 134, 52, 24, '#ffe9a8');
  const t = Math.max(0, mission.time);
  text(ctx, `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, w - 134, 84, 18, INK);

  minimap(ctx, w - 118, h - 118, 86, p, mission);

  // Objective direction arrow, top centre under the compass.
  if (mission.target) {
    const dx = mission.target.x - p.x, dz = mission.target.z - p.z;
    const dist = Math.hypot(dx, dz);
    const bearing = Math.atan2(dx, -dz);
    let rel = bearing - p.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const ax = w / 2, ay = 118;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.beginPath();
    ctx.moveTo(0, -17); ctx.lineTo(11, 9); ctx.lineTo(0, 3); ctx.lineTo(-11, 9);
    ctx.closePath(); ctx.fillStyle = '#ffbe3c'; ctx.fill();
    ctx.strokeStyle = 'rgba(60,35,0,0.8)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    text(ctx, dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`, ax + 52, ay, 16, AMBER, 'left');
  }

  // Centre reticle + flight-path marker.
  ctx.strokeStyle = 'rgba(255,247,232,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 15, 0, 6.29); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 - 30, h / 2); ctx.lineTo(w / 2 - 19, h / 2);
  ctx.moveTo(w / 2 + 19, h / 2); ctx.lineTo(w / 2 + 30, h / 2);
  ctx.stroke();

  // Warnings stack, centre top-third, honest and loud.
  const warnings = [];
  if (p.stalled) warnings.push(['STALL — nose down, add power', '#ff5a4a']);
  if (p.engineOut) warnings.push(['ENGINE OUT — glide to a field', '#ff5a4a']);
  else if (p.fuel < 18) warnings.push(['LOW FUEL', '#ffb84d']);
  const agl = p.y - Math.max(terrainHeight(p.x, p.z), 0);
  if (!p.onGround && agl < 55 && p.sinkRate > 7) warnings.push(['TERRAIN — PULL UP', '#ff5a4a']);
  if (p.speed > 92) warnings.push(['OVERSPEED — ease the dive', '#ffb84d']);
  if (view.windText) warnings.push([view.windText, '#9fe8ff']);
  warnings.slice(0, 2).forEach(([msg, color], i) => {
    const y = h * 0.3 + i * 46;
    const tw = ctx.measureText(msg).width;
    panel(ctx, w / 2 - Math.max(190, tw / 2 + 30), y - 20, Math.max(380, tw + 60), 40, 10);
    text(ctx, msg, w / 2, y, 21, color, 'center', 800);
  });

  // Transient banner + score popups.
  if (view.banner && view.bannerAge < 2.6) {
    const a = clamp(2.6 - view.bannerAge, 0, 1);
    ctx.globalAlpha = a;
    text(ctx, view.banner, w / 2, h * 0.245, 44, '#ffe9a8', 'center', 900);
    if (view.bannerSub) text(ctx, view.bannerSub, w / 2, h * 0.245 + 42, 20, INK, 'center', 600);
    ctx.globalAlpha = 1;
  }
  for (const pop of view.popups) {
    ctx.globalAlpha = clamp(1.6 - pop.age, 0, 1);
    text(ctx, pop.text, w / 2 + pop.dx, h * 0.42 - pop.age * 46, 30, pop.color, 'center', 900);
    ctx.globalAlpha = 1;
  }

  // Controls reminder, bottom centre, fades after the first seconds.
  if (view.showControls) {
    panel(ctx, w / 2 - 330, h - 52, 660, 38, 10);
    text(ctx, '↑↓ pitch · ←→ / A D bank · W S throttle · SPACE drop · C cockpit · R restart · M mute',
      w / 2, h - 33, 16, 'rgba(255,244,220,0.92)', 'center', 600);
  }
}

// Lit cockpit: panel, six-pack gauges, moving yoke, pillars and the nose.
export function drawCockpit(ctx, w, h, p, input, time) {
  // Windscreen pillars and glareshield.
  ctx.fillStyle = '#1c2129';
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(0, h * 0.34); ctx.lineTo(w * 0.16, h * 0.62); ctx.lineTo(w * 0.2, h);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w, h); ctx.lineTo(w, h * 0.34); ctx.lineTo(w * 0.84, h * 0.62); ctx.lineTo(w * 0.8, h);
  ctx.closePath(); ctx.fill();
  const panelY = h * 0.66;
  const grad = ctx.createLinearGradient(0, panelY, 0, h);
  grad.addColorStop(0, '#2a313d'); grad.addColorStop(1, '#141920');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, h); ctx.lineTo(w * 0.17, panelY);
  ctx.quadraticCurveTo(w / 2, panelY - h * 0.045, w * 0.83, panelY);
  ctx.lineTo(w * 0.86, h); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,184,77,0.5)'; ctx.lineWidth = 2.5; ctx.stroke();

  // Engine cowling + prop blur ahead of the windscreen.
  ctx.fillStyle = '#c85a20';
  ctx.beginPath();
  ctx.moveTo(w * 0.4, panelY + 6);
  ctx.quadraticCurveTo(w / 2, panelY - h * 0.1, w * 0.6, panelY + 6);
  ctx.lineTo(w * 0.58, panelY + h * 0.05); ctx.lineTo(w * 0.42, panelY + h * 0.05);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(w / 2, panelY - h * 0.055, h * 0.13, 0, 6.29);
  ctx.fillStyle = 'rgba(25,25,32,0.16)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.3)'; ctx.lineWidth = 2; ctx.stroke();

  const gauge = (cx, cy, r, label, valueText, frac, color) => {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29);
    ctx.fillStyle = '#0d1117'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,184,77,0.75)'; ctx.lineWidth = 2.5; ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
      ctx.lineTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
      ctx.stroke();
    }
    const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 6.29); ctx.fillStyle = '#ffb84d'; ctx.fill();
    text(ctx, label, cx, cy + r * 0.52, 12, AMBER);
    text(ctx, valueText, cx, cy - r * 0.5, 16, INK);
  };
  const gy = panelY + h * 0.145, gr = Math.min(58, w * 0.045);
  gauge(w * 0.3, gy, gr, 'KNOTS', String(speedKt(p)), speedKt(p) / 190, '#9fe8ff');
  horizon(ctx, w * 0.42, gy, gr, p.pitch, p.roll);
  gauge(w * 0.54, gy, gr, 'ALT FT', String(altitudeFt(p)), (altitudeFt(p) % 1000) / 1000, '#ffe9a8');
  gauge(w * 0.66, gy, gr, 'HEADING', `${String(headingDeg(p)).padStart(3, '0')}°`, headingDeg(p) / 360, '#ffb84d');
  gauge(w * 0.78, gy, gr * 0.8, 'FUEL', `${Math.round(p.fuel)}%`, p.fuel / 100, p.fuel < 22 ? '#ff5a4a' : '#57e389');

  // Yoke that moves with the pilot's hands.
  const yokeX = w / 2 + input.roll * 26, yokeY = h * 0.93 - input.pitch * 16;
  ctx.strokeStyle = '#0d1117'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(w / 2, h * 1.02); ctx.lineTo(yokeX, yokeY); ctx.stroke();
  ctx.save(); ctx.translate(yokeX, yokeY); ctx.rotate(input.roll * 0.6);
  ctx.strokeStyle = '#232a35'; ctx.lineWidth = 15;
  ctx.beginPath(); ctx.arc(0, 0, 52, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-52, 6); ctx.lineTo(-52, 30); ctx.moveTo(52, 6); ctx.lineTo(52, 30); ctx.stroke();
  ctx.restore(); ctx.lineCap = 'butt';
  if (Math.sin(time * 2) > 0 && p.fuel < 18 && !p.engineOut) {
    text(ctx, 'LOW FUEL', w * 0.78, gy - gr - 18, 15, '#ff5a4a', 'center', 800);
  }
}

export const MISSION_CARDS = [
  { key: '1', name: 'RING RUN', blurb: 'Thread 8 golden rings around the islands, against the clock.' },
  { key: '2', name: 'SUPPLY DROP', blurb: 'Drop crates on 3 island camps. Lead the target, mind the wind.' },
  { key: '3', name: 'STORM LANDING', blurb: 'Crosswind, gusts and rain. Bring her home, gently.' },
];

export function drawTitle(ctx, w, h, hover) {
  const grad = ctx.createLinearGradient(0, 0, h * 0.7, 0);
  grad.addColorStop(0, 'rgba(8,16,30,0.72)');
  grad.addColorStop(1, 'rgba(8,16,30,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w * 0.72, h);
  text(ctx, 'EMBERWING', 64, 104, 76, '#ffe9a8', 'left', 900);
  text(ctx, 'A R C H I P E L A G O   R U N', 68, 152, 24, AMBER, 'left', 800);
  text(ctx, 'One bush plane, nine islands, golden hour. Pick a sortie:', 68, 196, 19, INK, 'left', 600);
  MISSION_CARDS.forEach((card, i) => {
    const y = 238 + i * 108, x = 64, cw = 600, ch = 92;
    ctx.beginPath(); ctx.roundRect(x, y, cw, ch, 14);
    ctx.fillStyle = hover === i ? 'rgba(255,150,50,0.28)' : 'rgba(10,18,30,0.68)';
    ctx.fill();
    ctx.strokeStyle = hover === i ? '#ffb84d' : 'rgba(255,205,140,0.45)';
    ctx.lineWidth = hover === i ? 3 : 1.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 42, y + ch / 2, 25, 0, 6.29);
    ctx.fillStyle = '#ff8a2a'; ctx.fill();
    text(ctx, card.key, x + 42, y + ch / 2 + 1, 26, '#1c1206', 'center', 900);
    text(ctx, card.name, x + 86, y + 30, 27, '#ffe9a8', 'left', 900);
    text(ctx, card.blurb, x + 86, y + 62, 16.5, 'rgba(255,244,220,0.92)', 'left', 600);
  });
  text(ctx, '↑↓ pitch · ←→ bank · W S throttle · SPACE drop · C cockpit · M mute',
    68, h - 44, 17, 'rgba(255,244,220,0.9)', 'left', 600);
  text(ctx, 'Press 1, 2 or 3 — or click a sortie. Mouse steers too: hold and drag.',
    68, h - 74, 16, 'rgba(255,244,220,0.75)', 'left', 600);
}

export function drawResults(ctx, w, h, result) {
  ctx.fillStyle = 'rgba(8,14,26,0.58)';
  ctx.fillRect(0, 0, w, h);
  const cw = 560, ch = 430, x = w / 2 - cw / 2, y = h / 2 - ch / 2;
  panel(ctx, x, y, cw, ch, 18);
  text(ctx, result.title, w / 2, y + 56, 40, result.good ? '#ffe9a8' : '#ff9a7a', 'center', 900);
  text(ctx, result.sub, w / 2, y + 98, 18, INK, 'center', 600);
  // Medal stars pop in one by one.
  for (let i = 0; i < 3; i++) {
    const sx = w / 2 + (i - 1) * 92, sy = y + 162;
    const on = i < result.stars;
    ctx.save(); ctx.translate(sx, sy);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5;
      const r = k % 2 === 0 ? 34 : 15;
      if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = on ? '#ffbe3c' : 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = on ? '#a86e00' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();
  }
  result.lines.forEach((line, i) => {
    text(ctx, line[0], x + 70, y + 232 + i * 36, 18, 'rgba(255,240,215,0.85)', 'left', 600);
    text(ctx, line[1], x + cw - 70, y + 232 + i * 36, 18, INK, 'right', 800);
  });
  text(ctx, `SCORE  ${result.score}`, w / 2, y + ch - 66, 30, '#ffe9a8', 'center', 900);
  text(ctx, 'ENTER fly again · ESC sortie board', w / 2, y + ch - 28, 16, 'rgba(255,244,220,0.85)');
}

export { lerp };
