// Emberwing renderer: a small software 3D pipeline on Canvas 2D —
// painter-sorted flat-shaded polygons, golden-hour fog, a built aircraft
// model, glowing course rings and the home runway. No libraries, no assets.

import { clamp, lerp, bodyAxes, vSub, vDot, vCross, vNorm, mixColor, rgb } from './math3.js';
import { terrainHeight, terrainColor, RUNWAY, WORLD_SIZE } from './world.js';

export const SUN_DIR = vNorm([-0.55, 0.42, -0.72]);   // low in the north-west
const FOG = [250, 205, 155];
const GRID = 104;

export class Camera {
  constructor(w, h) { this.w = w; this.h = h; }
  place(pos, heading, pitch, roll, fovDeg = 68) {
    this.pos = pos;
    const axes = bodyAxes(heading, pitch, roll);
    this.fwd = axes.fwd; this.right = axes.right; this.up = axes.up;
    this.focal = (this.h / 2) / Math.tan((fovDeg * Math.PI / 180) / 2);
    this.cx = this.w / 2; this.cy = this.h / 2;
  }
  // World point -> camera space [right, up, forward].
  toCam(p) {
    const d = vSub(p, this.pos);
    return [vDot(d, this.right), vDot(d, this.up), vDot(d, this.fwd)];
  }
  project(p) {
    const c = this.toCam(p);
    if (c[2] < 1.2) return null;
    return [this.cx + (c[0] / c[2]) * this.focal, this.cy - (c[1] / c[2]) * this.focal, c[2]];
  }
  depthOf(p) { return vDot(vSub(p, this.pos), this.fwd); }
}

// Clip a camera-space polygon against the near plane, then project it.
function clipProject(cam, pts) {
  let poly = pts.map((p) => cam.toCam(p));
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ain = a[2] >= 1.4, bin = b[2] >= 1.4;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (1.4 - a[2]) / (b[2] - a[2]);
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), 1.4]);
    }
  }
  if (out.length < 3) return null;
  return out.map((c) => [cam.cx + (c[0] / c[2]) * cam.focal, cam.cy - (c[1] / c[2]) * cam.focal]);
}

export function drawPoly(ctx, cam, pts, color) {
  const sp = clipProject(cam, pts);
  if (!sp) return false;
  ctx.beginPath();
  ctx.moveTo(sp[0][0], sp[0][1]);
  for (let i = 1; i < sp.length; i++) ctx.lineTo(sp[i][0], sp[i][1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  return true;
}

function fogged(color, depth) {
  const t = clamp(1 - Math.exp(-depth / 2100), 0, 0.92);
  return rgb(mixColor(color, FOG, t));
}
function shaded(color, normal, depth) {
  const lam = 0.55 + 0.45 * Math.max(0, vDot(normal, SUN_DIR));
  return fogged([color[0] * lam, color[1] * lam, color[2] * lam], depth);
}

// ---- terrain mesh, precomputed once -------------------------------------
let terrainMesh = null;
function buildTerrain() {
  const step = WORLD_SIZE / GRID;
  const heights = [];
  for (let j = 0; j <= GRID; j++) {
    heights.push([]);
    for (let i = 0; i <= GRID; i++) {
      const x = -WORLD_SIZE / 2 + i * step, z = -WORLD_SIZE / 2 + j * step;
      heights[j].push(terrainHeight(x, z));
    }
  }
  const quads = [];
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x0 = -WORLD_SIZE / 2 + i * step, z0 = -WORLD_SIZE / 2 + j * step;
    const hs = [heights[j][i], heights[j][i + 1], heights[j + 1][i + 1], heights[j + 1][i]];
    const avg = (hs[0] + hs[1] + hs[2] + hs[3]) / 4;
    const slope = Math.max(...hs) - Math.min(...hs);
    const pts = [
      [x0, Math.max(hs[0], 0), z0], [x0 + step, Math.max(hs[1], 0), z0],
      [x0 + step, Math.max(hs[2], 0), z0 + step], [x0, Math.max(hs[3], 0), z0 + step],
    ];
    // Smoothed normal from the height gradient: gentle ground shades
    // smoothly instead of showing every mesh facet.
    const gx = (hs[1] + hs[2] - hs[0] - hs[3]) / (2 * step);
    const gz = (hs[3] + hs[2] - hs[0] - hs[1]) / (2 * step);
    const n = vNorm([-gx, 1, -gz]);
    let color = terrainColor(avg, slope / step);
    const jitter = 0.96 + ((i * 31 + j * 57) % 9) * 0.01;
    color = [color[0] * jitter, color[1] * jitter, color[2] * jitter];
    if (avg < 0.6) {  // water: near-uniform lagoon, shallows glow turquoise
      color = (i * 7 + j * 13) % 5 < 2 ? [41, 113, 143] : [39, 110, 140];
      if (avg > -2.5) color = [62, 156, 164];
    }
    quads.push({ pts, color, normal: n, cx: x0 + step / 2, cz: z0 + step / 2 });
  }
  terrainMesh = quads;
}

export function drawSky(ctx, cam, storm) {
  const { w, h } = cam;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (storm) {
    g.addColorStop(0, '#33455c'); g.addColorStop(0.55, '#5d7186'); g.addColorStop(1, '#93a3ad');
  } else {
    g.addColorStop(0, '#2c5a8f'); g.addColorStop(0.45, '#7db1d8');
    g.addColorStop(0.78, '#f6c98b'); g.addColorStop(1, '#ffdca6');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (!storm) {
    const sun = cam.project([
      cam.pos[0] + SUN_DIR[0] * 4000, cam.pos[1] + SUN_DIR[1] * 4000, cam.pos[2] + SUN_DIR[2] * 4000,
    ]);
    if (sun) {
      const glow = ctx.createRadialGradient(sun[0], sun[1], 0, sun[0], sun[1], h * 0.55);
      glow.addColorStop(0, 'rgba(255,236,190,0.95)');
      glow.addColorStop(0.12, 'rgba(255,205,130,0.55)');
      glow.addColorStop(1, 'rgba(255,190,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.beginPath();
      ctx.arc(sun[0], sun[1], h * 0.026, 0, 6.29);
      ctx.fillStyle = '#ffe9bb'; ctx.fill();
    }
  }
}

export function drawTerrain(ctx, cam) {
  if (!terrainMesh) buildTerrain();
  const visible = [];
  for (const q of terrainMesh) {
    const dx = q.cx - cam.pos[0], dz = q.cz - cam.pos[2];
    const dist2 = dx * dx + dz * dz;
    if (dist2 > 2900 * 2900) continue;
    const depth = cam.depthOf([q.cx, 0, q.cz]);
    if (depth < -120) continue;
    visible.push({ q, depth, dist: Math.sqrt(dist2) });
  }
  visible.sort((a, b) => b.depth - a.depth);
  for (const { q, depth, dist } of visible) {
    drawPoly(ctx, cam, q.pts, shaded(q.color, q.normal, dist));
  }
}

// ---- runway, targets, rings ---------------------------------------------
export function drawRunway(ctx, cam, time) {
  const { x, z, length: L, width: W, elev } = RUNWAY;
  const y = elev + 0.25;
  drawPoly(ctx, cam, [[x - W / 2, y, z - L / 2], [x + W / 2, y, z - L / 2],
    [x + W / 2, y, z + L / 2], [x - W / 2, y, z + L / 2]], fogged([52, 54, 60], cam.depthOf([x, y, z])));
  const white = 'rgba(245,245,240,0.92)';
  for (let i = 0; i < 6; i++) {           // threshold piano keys, both ends
    const bx = x - W / 2 + 2.5 + i * (W - 5) / 6;
    for (const end of [-1, 1]) {
      const bz = z + end * (L / 2 - 14);
      drawPoly(ctx, cam, [[bx, y + 0.05, bz - 9], [bx + 2, y + 0.05, bz - 9],
        [bx + 2, y + 0.05, bz + 9], [bx, y + 0.05, bz + 9]], white);
    }
  }
  for (let d = -L / 2 + 34; d < L / 2 - 30; d += 26) {   // centreline dashes
    drawPoly(ctx, cam, [[x - 0.7, y + 0.05, z + d], [x + 0.7, y + 0.05, z + d],
      [x + 0.7, y + 0.05, z + d + 13], [x - 0.7, y + 0.05, z + d + 13]], white);
  }
  // Edge lights and PAPI, lit amber/red-white.
  for (let d = -L / 2; d <= L / 2; d += 34) {
    for (const side of [-1, 1]) {
      const s = cam.project([x + side * (W / 2 + 2), y + 0.8, z + d]);
      if (!s) continue;
      const r = clamp(90 / s[2], 1, 4.5);
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.29);
      ctx.fillStyle = '#ffd98a'; ctx.fill();
    }
  }
  for (let i = 0; i < 4; i++) {
    const s = cam.project([x - W / 2 - 8 - i * 3.4, y + 1, z + L / 2 - 60]);
    if (!s) continue;
    ctx.beginPath(); ctx.arc(s[0], s[1], clamp(110 / s[2], 1.2, 5), 0, 6.29);
    ctx.fillStyle = i < 2 ? '#ff5a4a' : '#ffffff'; ctx.fill();
  }
  // Windsock, streaming with the breeze.
  const sockX = x + W / 2 + 14, sockZ = z + 40;
  const top = cam.project([sockX, elev + 9, sockZ]);
  const base = cam.project([sockX, elev, sockZ]);
  if (top && base) {
    ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke();
    const wave = Math.sin(time * 3) * 0.15;
    const tip = cam.project([sockX + 6.5, elev + 8.4 + wave, sockZ + 1.5]);
    if (tip) {
      ctx.strokeStyle = '#ff7a2a'; ctx.lineWidth = clamp(320 / top[2], 2, 9);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }
}

export function drawDropTarget(ctx, cam, target, state, time) {
  const seg = 28, pts = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const px = target.x + Math.cos(a) * target.r, pz = target.z + Math.sin(a) * target.r;
    pts.push([px, Math.max(terrainHeight(px, pz), 0) + 1.2, pz]);
  }
  const color = state === 'done' ? '#57e389' : state === 'next' ? '#ffd24a' : 'rgba(120,220,255,0.75)';
  ctx.lineJoin = 'round';
  for (const [width, alpha] of [[7, 0.25], [3, 0.95]]) {
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      const s = cam.project(p);
      if (!s) { started = false; continue; }
      if (!started) { ctx.moveTo(s[0], s[1]); started = true; } else ctx.lineTo(s[0], s[1]);
    }
    ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = width;
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  if (state === 'next') {  // light pillar so the goal reads from altitude
    const bob = Math.sin(time * 2.4) * 3;
    const top = cam.project([target.x, target.y + 74 + bob, target.z]);
    const bot = cam.project([target.x, target.y + 2, target.z]);
    if (top && bot) {
      ctx.strokeStyle = 'rgba(255,210,74,0.5)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(bot[0], bot[1]); ctx.lineTo(top[0], top[1]); ctx.stroke();
      ctx.beginPath(); ctx.arc(top[0], top[1], 7, 0, 6.29);
      ctx.fillStyle = '#ffd24a'; ctx.fill();
    }
  }
}

export function drawRing(ctx, cam, ring, state, time) {
  const n = [ring.nx, ring.ny, ring.nz];
  const helper = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = vNorm(vCross(n, helper)), v = vCross(n, u);
  const seg = 30, pts = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push([
      ring.x + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * ring.r,
      ring.y + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * ring.r,
      ring.z + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * ring.r,
    ]);
  }
  const pulse = state === 'next' ? 0.75 + 0.25 * Math.sin(time * 5) : 1;
  const color = state === 'done' ? '87,227,137' : state === 'next' ? '255,190,60' : '90,215,255';
  const depth = Math.max(cam.depthOf([ring.x, ring.y, ring.z]), 4);
  const tube = clamp(420 / depth, 1.6, 13) * pulse;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const [wMul, alpha] of [[2.6, 0.22], [1, 0.95]]) {
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      const s = cam.project(p);
      if (!s) { started = false; continue; }
      if (!started) { ctx.moveTo(s[0], s[1]); started = true; } else ctx.lineTo(s[0], s[1]);
    }
    ctx.strokeStyle = `rgba(${color},${alpha})`;
    ctx.lineWidth = tube * wMul;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  if (state === 'next') {
    const bob = Math.sin(time * 3.2) * 2.2;
    const s = cam.project([ring.x, ring.y + ring.r + 9 + bob, ring.z]);
    if (s) {
      ctx.beginPath();
      ctx.moveTo(s[0] - 13, s[1] - 12); ctx.lineTo(s[0] + 13, s[1] - 12); ctx.lineTo(s[0], s[1] + 4);
      ctx.closePath(); ctx.fillStyle = '#ffbe3c'; ctx.fill();
      ctx.strokeStyle = 'rgba(60,35,0,0.7)'; ctx.lineWidth = 2; ctx.stroke();
    }
  }
}

// ---- props: trees, village, lighthouse, turbines, boats, rocks ----------
function collectBox(faces, cx, cy, cz, w, h, d, rot, colors) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const corner = (lx, ly, lz) => [cx + lx * cos - lz * sin, cy + ly, cz + lx * sin + lz * cos];
  const c = [
    corner(-w / 2, 0, -d / 2), corner(w / 2, 0, -d / 2), corner(w / 2, 0, d / 2), corner(-w / 2, 0, d / 2),
    corner(-w / 2, h, -d / 2), corner(w / 2, h, -d / 2), corner(w / 2, h, d / 2), corner(-w / 2, h, d / 2),
  ];
  const quads = [
    [4, 5, 6, 7, colors.top], [0, 1, 5, 4, colors.side], [1, 2, 6, 5, colors.side],
    [2, 3, 7, 6, colors.side], [3, 0, 4, 7, colors.side],
  ];
  for (const [a, b, cc, dd, color] of quads) {
    const pts = [c[a], c[b], c[cc], c[dd]];
    const normal = vNorm(vCross(vSub(pts[1], pts[0]), vSub(pts[3], pts[0])));
    faces.push({ pts, color, normal });
  }
  return c;
}

export function drawProps(ctx, cam, props, time) {
  const faces = [];
  const near = (x, z, range) => {
    const dx = x - cam.pos[0], dz = z - cam.pos[2];
    return dx * dx + dz * dz < range * range && cam.depthOf([x, 0, z]) > -60;
  };
  for (const t of props.trees) {
    if (!near(t.x, t.z, 1700)) continue;
    const h = 11 * t.s, r = 4.2 * t.s;
    const green = t.hue < 0.5 ? [34, 102, 52] : [46, 122, 58];
    for (let i = 0; i < 5; i++) {
      const a1 = (i / 5) * 6.283, a2 = ((i + 1) / 5) * 6.283;
      const pts = [
        [t.x + Math.cos(a1) * r, t.y + h * 0.25, t.z + Math.sin(a1) * r],
        [t.x + Math.cos(a2) * r, t.y + h * 0.25, t.z + Math.sin(a2) * r],
        [t.x, t.y + h, t.z],
      ];
      faces.push({ pts, color: green, normal: vNorm(vCross(vSub(pts[1], pts[0]), vSub(pts[2], pts[0]))) });
    }
  }
  for (const house of props.houses) {
    if (!near(house.x, house.z, 1900)) continue;
    const wall = house.tone < 0.5 ? [244, 236, 220] : [238, 214, 182];
    const roof = house.tone < 0.5 ? [186, 84, 54] : [160, 70, 52];
    const c = collectBox(faces, house.x, house.y - 0.5, house.z, house.w, house.h, house.d, house.rot,
      { top: roof, side: wall });
    const ridgeY = house.y - 0.5 + house.h + house.d * 0.32;
    const ridgeA = [(c[4][0] + c[7][0]) / 2, ridgeY, (c[4][2] + c[7][2]) / 2];
    const ridgeB = [(c[5][0] + c[6][0]) / 2, ridgeY, (c[5][2] + c[6][2]) / 2];
    for (const pts of [[c[4], c[5], ridgeB, ridgeA], [c[6], c[7], ridgeA, ridgeB],
      [c[5], c[6], ridgeB], [c[7], c[4], ridgeA]]) {
      faces.push({ pts, color: roof, normal: vNorm(vCross(vSub(pts[1], pts[0]), vSub(pts[2], pts[0]))) });
    }
  }
  for (const rock of props.rocks) {
    if (!near(rock.x, rock.z, 1400)) continue;
    collectBox(faces, rock.x, rock.y - rock.s * 0.4, rock.z, rock.s * 1.6, rock.s, rock.s * 1.2, rock.rot,
      { top: [130, 124, 114], side: [104, 100, 94] });
  }
  // Lighthouse with a sweeping beam.
  const lh = props.lighthouse;
  if (near(lh.x, lh.z, 3200)) {
    for (let band = 0; band < 4; band++) {
      const r = 7 - band * 0.9;
      collectBox(faces, lh.x, lh.y + band * 11, lh.z, r * 2, 11, r * 2, band * 0.2,
        { top: [40, 44, 52], side: band % 2 ? [216, 64, 52] : [246, 244, 238] });
    }
    const lamp = cam.project([lh.x, lh.y + 47, lh.z]);
    if (lamp) {
      const beamA = time * 0.7;
      const tip = cam.project([lh.x + Math.cos(beamA) * 420, lh.y + 30, lh.z + Math.sin(beamA) * 420]);
      if (tip) {
        ctx.beginPath();
        ctx.moveTo(lamp[0], lamp[1] - 6); ctx.lineTo(tip[0], tip[1] - 26);
        ctx.lineTo(tip[0], tip[1] + 26); ctx.lineTo(lamp[0], lamp[1] + 6);
        ctx.closePath(); ctx.fillStyle = 'rgba(255,240,180,0.16)'; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(lamp[0], lamp[1], clamp(300 / lamp[2], 2, 8), 0, 6.29);
      ctx.fillStyle = '#fff2b8'; ctx.fill();
    }
  }
  // Wind turbines on the west ridge, blades turning.
  for (const tb of props.turbines) {
    if (!near(tb.x, tb.z, 2600)) continue;
    const hub = [tb.x, tb.y + 46, tb.z];
    const base = cam.project([tb.x, tb.y, tb.z]), hubS = cam.project(hub);
    if (!base || !hubS) continue;
    ctx.strokeStyle = 'rgba(240,244,248,0.95)';
    ctx.lineWidth = clamp(500 / hubS[2], 1.5, 7);
    ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(hubS[0], hubS[1]); ctx.stroke();
    ctx.lineWidth = clamp(260 / hubS[2], 1.2, 5);
    for (let b = 0; b < 3; b++) {
      const a = time * 1.6 + tb.phase + b * 2.094;
      const tip = cam.project([hub[0] + Math.cos(a) * 21, hub[1] + Math.sin(a) * 21, hub[2]]);
      if (!tip) continue;
      ctx.beginPath(); ctx.moveTo(hubS[0], hubS[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    }
  }
  for (const boat of props.boats) {
    if (!near(boat.x, boat.z, 2200)) continue;
    collectBox(faces, boat.x, -0.5, boat.z, 5, 2.6, 15, -boat.heading,
      { top: [240, 240, 238], side: boat.tone < 0.5 ? [200, 70, 54] : [52, 96, 160] });
    collectBox(faces, boat.x, 2.1, boat.z, 3.6, 2.4, 5, -boat.heading,
      { top: [250, 250, 248], side: [236, 234, 228] });
  }
  faces.sort((a, b) => cam.depthOf(b.pts[0]) - cam.depthOf(a.pts[0]));
  for (const f of faces) {
    drawPoly(ctx, cam, f.pts, shaded(f.color, f.normal, Math.abs(cam.depthOf(f.pts[0]))));
  }
}

export function drawClouds(ctx, cam, props, time, storm) {
  const sorted = [...props.clouds]
    .map((c) => ({ c, depth: cam.depthOf([c.x, c.y, c.z]) }))
    .filter((e) => e.depth > 30 && e.depth < 3400)
    .sort((a, b) => b.depth - a.depth);
  for (const { c } of sorted) {
    const driftX = ((c.x + time * c.drift + 2100) % 4200) - 2100;
    for (let i = 0; i < c.puffs; i++) {
      const a = c.seed + i * 2.4;
      const px = driftX + Math.cos(a) * c.s * 0.55;
      const py = c.y + Math.sin(a * 1.7) * c.s * 0.1;
      const pz = c.z + Math.sin(a) * c.s * 0.3;
      const s = cam.project([px, py, pz]);
      if (!s) continue;
      const r = (c.s * 0.42 / s[2]) * cam.focal;
      if (r < 3) continue;
      const g = ctx.createRadialGradient(s[0], s[1] - r * 0.25, 0, s[0], s[1], r);
      const tint = storm ? '90,102,116' : '255,246,235';
      g.addColorStop(0, `rgba(${tint},${storm ? 0.55 : 0.75})`);
      g.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.29); ctx.fill();
    }
  }
}

// ---- the aircraft ---------------------------------------------------------
// Local space: x right, y up, z forward. Ember-orange bush plane with a
// cream stripe, bubble canopy, spinning prop and tundra tyres.
export function drawAircraft(ctx, cam, p, time, propAngle) {
  const axes = bodyAxes(p.heading, p.pitch, p.roll);
  const origin = [p.x, p.y, p.z];
  const local = (lx, ly, lz) => [
    origin[0] + axes.right[0] * lx + axes.up[0] * ly + axes.fwd[0] * lz,
    origin[1] + axes.right[1] * lx + axes.up[1] * ly + axes.fwd[1] * lz,
    origin[2] + axes.right[2] * lx + axes.up[2] * ly + axes.fwd[2] * lz,
  ];
  const faces = [];
  const addBox = (cx, cy, cz, w, h, d, color) => {
    const c = [
      local(cx - w / 2, cy - h / 2, cz - d / 2), local(cx + w / 2, cy - h / 2, cz - d / 2),
      local(cx + w / 2, cy - h / 2, cz + d / 2), local(cx - w / 2, cy - h / 2, cz + d / 2),
      local(cx - w / 2, cy + h / 2, cz - d / 2), local(cx + w / 2, cy + h / 2, cz - d / 2),
      local(cx + w / 2, cy + h / 2, cz + d / 2), local(cx - w / 2, cy + h / 2, cz + d / 2),
    ];
    const quads = [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [0, 3, 2, 1]];
    for (const q of quads) {
      const pts = q.map((i) => c[i]);
      const normal = vNorm(vCross(vSub(pts[1], pts[0]), vSub(pts[3], pts[0])));
      faces.push({ pts, color, normal });
    }
  };
  const orange = [232, 104, 34], cream = [250, 240, 218], dark = [44, 48, 56];
  addBox(0, 0, 1.6, 1.5, 1.5, 3.4, orange);            // engine cowling + cabin
  addBox(0, 0.12, -1.9, 1.05, 1.1, 3.8, orange);       // rear fuselage
  addBox(0, -0.28, 0.2, 1.56, 0.34, 6.4, cream);       // cheatline stripe
  addBox(0, 0.95, 0.9, 1.24, 0.85, 2.2, [52, 92, 122]); // bubble canopy glass
  addBox(0, 0.92, 0.35, 11.4, 0.22, 1.9, orange);      // main wing
  addBox(-5.35, 0.92, 0.35, 0.85, 0.26, 1.94, cream);  // wingtips
  addBox(5.35, 0.92, 0.35, 0.85, 0.26, 1.94, cream);
  addBox(0, 0.42, -3.9, 3.9, 0.18, 1.15, orange);      // tailplane
  addBox(0, 1.25, -3.95, 0.2, 1.7, 1.3, orange);       // fin
  addBox(0, 1.72, -4.05, 0.24, 0.75, 0.9, cream);      // fin flash
  addBox(-1.15, -1.25, 1.7, 0.55, 1.1, 0.55, dark);    // tundra tyres
  addBox(1.15, -1.25, 1.7, 0.55, 1.1, 0.55, dark);
  addBox(0, -0.75, -3.6, 0.34, 0.7, 0.34, dark);       // tailwheel
  faces.sort((a, b) => cam.depthOf(b.pts[0]) - cam.depthOf(a.pts[0]));
  for (const f of faces) {
    const lam = 0.5 + 0.5 * Math.max(0, vDot(f.normal, SUN_DIR));
    drawPoly(ctx, cam, f.pts, rgb([f.color[0] * lam, f.color[1] * lam, f.color[2] * lam]));
  }
  // Propeller: blurred disc plus two blades at the spin angle.
  const hub = local(0, 0.1, 3.45);
  const hubS = cam.project(hub);
  if (hubS) {
    const r = (1.85 / hubS[2]) * cam.focal;
    ctx.beginPath(); ctx.arc(hubS[0], hubS[1], r, 0, 6.29);
    ctx.fillStyle = 'rgba(30,30,36,0.20)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,210,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    for (const off of [0, Math.PI]) {
      const tip = local(Math.cos(propAngle + off) * 1.8, 0.1 + Math.sin(propAngle + off) * 1.8, 3.45);
      const tipS = cam.project(tip);
      if (!tipS) continue;
      ctx.strokeStyle = 'rgba(24,24,30,0.85)';
      ctx.lineWidth = clamp(r * 0.14, 2, 9); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hubS[0], hubS[1]); ctx.lineTo(tipS[0], tipS[1]); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.beginPath(); ctx.arc(hubS[0], hubS[1], clamp(r * 0.16, 2, 8), 0, 6.29);
    ctx.fillStyle = '#f4e3c2'; ctx.fill();
  }
  // Nav lights: red left, green right, strobing white tail.
  const lights = [
    [local(-5.75, 0.92, 0.35), '#ff4444'], [local(5.75, 0.92, 0.35), '#44ff77'],
  ];
  if (Math.sin(time * 7) > 0.72) lights.push([local(0, 0.5, -4.55), '#ffffff']);
  for (const [pos, color] of lights) {
    const s = cam.project(pos);
    if (!s) continue;
    ctx.beginPath(); ctx.arc(s[0], s[1], clamp(46 / s[2], 1.6, 5), 0, 6.29);
    ctx.fillStyle = color; ctx.fill();
  }
}

// ---- particles ------------------------------------------------------------
export class Particles {
  constructor() { this.list = []; }
  burst(pos, count, color, speed = 9, life = 0.9, size = 0.5, gravity = -4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, b = Math.random() * 3.14 - 1.57;
      const v = speed * (0.35 + Math.random() * 0.85);
      this.list.push({
        x: pos[0], y: pos[1], z: pos[2],
        vx: Math.cos(a) * Math.cos(b) * v, vy: Math.sin(b) * v + speed * 0.25,
        vz: Math.sin(a) * Math.cos(b) * v,
        life: life * (0.6 + Math.random() * 0.7), age: 0, color, size, gravity,
      });
    }
    if (this.list.length > 700) this.list.splice(0, this.list.length - 700);
  }
  trail(pos, color) {
    this.list.push({
      x: pos[0], y: pos[1], z: pos[2], vx: 0, vy: -0.4, vz: 0,
      life: 1.05, age: 0, color, size: 0.3, gravity: 0,
    });
  }
  update(dt) {
    for (const pt of this.list) {
      pt.age += dt;
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    }
    this.list = this.list.filter((pt) => pt.age < pt.life);
  }
  draw(ctx, cam) {
    for (const pt of this.list) {
      const s = cam.project([pt.x, pt.y, pt.z]);
      if (!s) continue;
      const fade = 1 - pt.age / pt.life;
      const r = clamp((pt.size * (1 + pt.age * 1.6) / s[2]) * cam.focal, 0.8, 26);
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.29);
      ctx.fillStyle = pt.color.replace('A', String(0.42 * fade));
      ctx.fill();
    }
  }
}
