// The DART electric multiple unit: fully modelled body shells with see-through windows, interior, bogies, pantograph and sliding doors.
import * as THREE from 'three';
import { SolidB } from './build.js';
import { M, enhance } from './materials.js';
import { RECT } from './signs.js';
import { clamp, lerp, Rng } from './util.js';
import { TRACK_D } from './terrain.js';

export const CAR_L = 20.4, CAR_GAP = 0.42, CARS = 6, TRAIN_L = CARS * CAR_L + (CARS - 1) * CAR_GAP;
export const FLOOR = 1.12, DOOR_X = [5.1, -5.1], DOOR_W = 1.36, HW = 1.43;
const HL = CAR_L / 2;
// body profile, right-hand side, bottom to roof centre: [z, y]
const PROF = [[1.33, 0.86], [1.41, 1.0], [1.43, 1.3], [1.43, 1.98], [1.425, 2.4], [1.405, 2.92], [1.375, 3.16], [1.3, 3.38], [1.12, 3.58], [0.82, 3.71], [0.42, 3.78], [0, 3.8]];
const PN = PROF.map((p, i) => { const a = PROF[Math.max(0, i - 1)], b = PROF[Math.min(PROF.length - 1, i + 1)]; let nz = b[1] - a[1], ny = a[0] - b[0]; if (i === PROF.length - 1) { nz = 0; ny = 1; } const l = Math.hypot(nz, ny); return [nz / l, ny / l]; });
const IW0 = 3, IW1 = 5; // window band between profile indices

/** quad with per-vertex normals and automatic winding */
export function Q(b, p, n, uv) {
  const N = Array.isArray(n[0]) ? n : [n, n, n, n], [A, B, C, D] = p;
  const e1 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], e2 = [D[0] - B[0], D[1] - B[1], D[2] - B[2]], g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const s = N.reduce((a, q) => a + q[0] * g[0] + q[1] * g[1] + q[2] * g[2], 0), U = uv || [[0, 0], [1, 0], [1, 1], [0, 1]], v = p.map((q, i) => b.v(...q, ...N[i], ...U[i]));
  if (s >= 0) { b.tri(v[0], v[1], v[2]); b.tri(v[0], v[2], v[3]); } else { b.tri(v[0], v[2], v[1]); b.tri(v[0], v[3], v[2]); }
}
const LIV = {
  dart: { side: 0x3f9b3a, low: 0x1f4f35, band: 0x15191b, roof: 0x6d7375, front: 0xf2c21a, door: 0xf0c51e, line: 0xd8e6d0 },
  dmu: { side: 0xd9dcdc, low: 0x1e5a46, band: 0x191d20, roof: 0x5c6264, front: 0xf2c21a, door: 0x2f8c5a, line: 0x2f8c5a },
};

function body(B, L, cab) {
  const { paint, glass, inner, matte } = B, xF = cab ? 8.05 : HL - 0.05, xB = -HL + 0.05;
  // windows & doors laid out along the side
  const segs = []; let x = xB; const add = (t, x1) => { if (x1 > x + 0.01) segs.push([t, x, x1]); x = x1; };
  const winRun = (a, e, n) => { const w = (e - a) / n; for (let i = 0; i < n; i++) { add('solid', a + i * w + 0.1); add('win', a + (i + 1) * w - 0.1); } };
  winRun(xB + 0.35, -DOOR_X[0] - DOOR_W / 2 - 0.12, 2); add('solid', -DOOR_X[0] - DOOR_W / 2); add('door', -DOOR_X[0] + DOOR_W / 2);
  winRun(-DOOR_X[0] + DOOR_W / 2 + 0.12, DOOR_X[0] - DOOR_W / 2 - 0.12, 5); add('solid', DOOR_X[0] - DOOR_W / 2); add('door', DOOR_X[0] + DOOR_W / 2);
  if (cab) { winRun(DOOR_X[0] + DOOR_W / 2 + 0.12, 7.2, 1); add('solid', xF); } else { winRun(DOOR_X[0] + DOOR_W / 2 + 0.12, HL - 0.4, 2); add('solid', xF); }
  const colAt = (i) => (i < 2 ? L.low : i < IW0 ? L.side : i < IW1 ? L.band : i < 6 ? L.side : L.roof);
  for (const sd of [-1, 1]) {
    const pt = (i, X, inset = 0) => [X, PROF[i][1], sd * (PROF[i][0] - inset)], nm = (i) => [0, PN[i][1], sd * PN[i][0]];
    for (const [t, a, e] of segs) {
      for (let i = 0; i < PROF.length - 1; i++) {
        if (t === 'win' && i >= IW0 && i < IW1) continue; if (t === 'door' && i >= 1 && i < 6) continue;
        paint.c(colAt(i)); Q(paint, [pt(i, a), pt(i, e), pt(i + 1, e), pt(i + 1, a)], [nm(i), nm(i), nm(i + 1), nm(i + 1)]);
      }
      if (t === 'win') {
        glass.c(0xffffff); for (let i = IW0; i < IW1; i++) Q(glass, [pt(i, a, 0.018), pt(i, e, 0.018), pt(i + 1, e, 0.018), pt(i + 1, a, 0.018)], [nm(i), nm(i), nm(i + 1), nm(i + 1)]);
        // reveals
        matte.c(0x181a1b); const y0 = PROF[IW0][1], y1 = PROF[IW1][1], z = sd * 1.42, zi = sd * 1.31; Q(matte, [[a, y0, z], [e, y0, z], [e, y0, zi], [a, y0, zi]], [0, 1, 0]); Q(matte, [[a, y1, z], [e, y1, z], [e, y1, zi], [a, y1, zi]], [0, -1, 0]); Q(matte, [[a, y0, z], [a, y1, z], [a, y1, zi], [a, y0, zi]], [1, 0, 0]); Q(matte, [[e, y0, z], [e, y1, z], [e, y1, zi], [e, y0, zi]], [-1, 0, 0]);
      }
      if (t === 'door') { matte.c(0xb8bdb9); const y0 = FLOOR, y1 = PROF[6][1], z = sd * 1.41, zi = sd * 1.28; Q(matte, [[a, y0, z], [a, y1, z], [a, y1, zi], [a, y0, zi]], [1, 0, 0]); Q(matte, [[e, y0, z], [e, y1, z], [e, y1, zi], [e, y0, zi]], [-1, 0, 0]); Q(matte, [[a, y1, z], [e, y1, z], [e, y1, zi], [a, y1, zi]], [0, -1, 0]); matte.c(0xe8c020); matte.box(a, FLOOR - 0.08, Math.min(sd * 1.28, sd * 1.455), e, FLOOR, Math.max(sd * 1.28, sd * 1.455)); }
      // interior wall lining
      const zi = sd * 1.31; inner.c(0xdfe3e0); const pan = (y0, y1, c) => { inner.c(c); Q(inner, [[a, y0, zi], [e, y0, zi], [e, y1, zi], [a, y1, zi]], [0, 0, -sd]); };
      if (t === 'solid') { pan(FLOOR, 1.98, 0xb9c2bd); pan(1.98, 3.2, 0xe4e7e4); } else if (t === 'win') { pan(FLOOR, 1.98, 0xb9c2bd); pan(2.92, 3.2, 0xe4e7e4); }
      inner.c(0xe9ece9); Q(inner, [[a, 3.2, zi], [e, 3.2, zi], [e, 3.34, sd * 0.95], [a, 3.34, sd * 0.95]], [0, -0.9, -sd * 0.4]); Q(inner, [[a, 3.34, sd * 0.95], [e, 3.34, sd * 0.95], [e, 3.36, 0], [a, 3.36, 0]], [0, -1, 0]);
    }
    // livery sweep line + gutter
    paint.c(L.line); Q(paint, [[xB, 1.9, sd * 1.436], [xF, 1.9, sd * 1.436], [xF, 1.955, sd * 1.436], [xB, 1.955, sd * 1.436]], [0, 0, sd]);
  }
  // end walls
  const wall = (X, nx, y1 = 1e9) => { paint.c(0x22282a); const c = paint.v(X, 2.2, 0, nx, 0, 0, 0, 0), v = []; for (let i = 0; i < PROF.length; i++) v.push(paint.v(X, PROF[i][1], PROF[i][0], nx, 0, 0, 0, 0)); for (let i = PROF.length - 2; i >= 0; i--) v.push(paint.v(X, PROF[i][1], -PROF[i][0], nx, 0, 0, 0, 0)); v.push(v[0]); for (let i = 0; i < v.length - 1; i++) nx > 0 ? paint.tri(c, v[i + 1], v[i]) : paint.tri(c, v[i], v[i + 1]); };
  wall(xB, -1); if (!cab) wall(xF, 1);
  inner.c(0xcdd4d0); Q(inner, [[xB + 0.06, FLOOR, -1.31], [xB + 0.06, FLOOR, 1.31], [xB + 0.06, 3.3, 1.31], [xB + 0.06, 3.3, -1.31]], [1, 0, 0]); inner.c(0x2b3a34); inner.box(xB + 0.06, FLOOR, -0.42, xB + 0.1, 3.05, 0.42);
  const xi = cab ? 7.45 : xF - 0.06; inner.c(0xcdd4d0); Q(inner, [[xi, FLOOR, -1.31], [xi, FLOOR, 1.31], [xi, 3.3, 1.31], [xi, 3.3, -1.31]], [-1, 0, 0]); inner.c(0x2b3a34); inner.box(xi - 0.05, FLOOR, -0.42, xi, 3.05, 0.42);
  inner.c(0x4d5558); Q(inner, [[xB, FLOOR, -1.31], [xi, FLOOR, -1.31], [xi, FLOOR, 1.31], [xB, FLOOR, 1.31]], [0, 1, 0]);
  matte.c(0x1b1d1e); matte.box(xB + 0.2, 0.84, -1.33, xF, 0.9, 1.33); // floor pan
}

export const SEATS = []; // [x, z, facing(+1/-1)]
function interior(B, cab) {
  const { inner, lamp, metal } = B, seat = (x, z, f, real = true) => {
    const c = 0x1d5b52, s = (X0, y0, z0, X1, y1, z1) => inner.box(Math.min(X0, X1), y0, z0, Math.max(X0, X1), y1, z1);
    inner.c(0x24706a); s(x - 0.02 * f, FLOOR + 0.38, z - 0.215, x + 0.42 * f, FLOOR + 0.47, z + 0.215); inner.c(0x1f625c); s(x - 0.1 * f, FLOOR + 0.42, z - 0.215, x - 0.0 * f, FLOOR + 1.08, z + 0.215); inner.c(0x8fc63f); s(x - 0.095 * f, FLOOR + 1.0, z - 0.17, x + 0.015 * f, FLOOR + 1.16, z + 0.17);
    inner.c(0x8b9390); s(x + 0.05 * f, FLOOR, z - 0.04, x + 0.15 * f, FLOOR + 0.38, z + 0.04); if (real) SEATS.push([x + 0.17 * f, z, f]);
  };
  const bays = [-9.35, -7.75, -3.55, -1.95, -0.35, 1.25, 2.85].filter((x) => !cab || x < 7), first = SEATS.length === 0;
  const pairs = [[-9.4, 1], [-7.0, -1], [-3.95, 1], [-2.35, -1], [-1.95, 1], [-0.35, -1], [0.05, 1], [1.65, -1], [2.05, 1], [3.7, -1]]; if (!cab) pairs.push([6.6, 1], [9.35, -1]);
  for (const [x, f] of pairs) for (const z of [-1.06, -0.6, 0.6, 1.06]) seat(x, z, f, first);
  for (const dx of DOOR_X) for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = dx + sx * (DOOR_W / 2 + 0.16); if (cab && x > 7) continue; inner.c(0xf0c51e); inner.cyl(x, FLOOR, sz * 0.42, 0.018, 3.3, 0.018, 8, false); inner.cyl(x, FLOOR + 0.8, sz * 0.82, 0.015, 3.3, 0.015, 6, false); inner.c(0x93a39d); inner.box(x - 0.015, FLOOR, Math.min(sz * 0.42, sz * 1.3), x + 0.015, FLOOR + 0.85, Math.max(sz * 0.42, sz * 1.3)); }
  const xe = cab ? 7.3 : 9.6; inner.c(0xf0c51e); for (const sz of [-0.48, 0.48]) inner.beam(-9.6, 3.08, sz, xe, 3.08, sz, 0.03); for (let x = -9; x < xe; x += 1.5) for (const sz of [-0.48, 0.48]) { inner.c(0xf0c51e); inner.beam(x, 3.08, sz, x, 3.35, sz, 0.02); inner.c(0x202628); inner.box(x + 0.5, 2.86, sz - 0.02, x + 0.62, 3.02, sz + 0.02); }
  lamp.c(0xfff4e2); for (const sz of [-0.62, 0.62]) { lamp.box(-9.5, 3.325, sz - 0.06, xe, 3.338, sz + 0.06); }
}
function under(B, cab, L) {
  const { matte, metal, paint } = B, R = new Rng(cab ? 3 : 9);
  for (const bx of [-7.1, 7.1]) {
    matte.c(0x24272a); for (const z of [-1.0, 1.0]) { matte.box(bx - 1.75, 0.5, z - 0.07, bx + 1.75, 0.72, z + 0.07); matte.box(bx - 0.5, 0.34, z - 0.09, bx + 0.5, 0.56, z + 0.09); for (const ax of [-1.15, 1.15]) { matte.c(0x2e3235); matte.box(bx + ax - 0.17, 0.3, z - 0.13, bx + ax + 0.17, 0.62, z + 0.13); matte.c(0x15171a); matte.cyl(bx + ax * 0.55, 0.52, z * 0.98, 0.11, 0.84, 0.11, 10); matte.c(0x24272a); } }
    matte.box(bx - 0.25, 0.45, -1, bx + 0.25, 0.68, 1); matte.cyl(bx, 0.6, 0, 0.4, 0.86, 0.4, 14);
    for (const ax of [-1.15, 1.15]) for (const z of [-0.8, 0.8]) { // wheels: axis along z
      const X = bx + ax, r = 0.42, n = 24, z0 = z - 0.065, z1 = z + 0.065, rim = (c, zf, nz, r0, r1) => { metal.c(c); for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, e = ((i + 1) / n) * 6.2832; Q(metal, [[X + Math.cos(a) * r0, r + Math.sin(a) * r0, zf], [X + Math.cos(e) * r0, r + Math.sin(e) * r0, zf], [X + Math.cos(e) * r1, r + Math.sin(e) * r1, zf], [X + Math.cos(a) * r1, r + Math.sin(a) * r1, zf]], [0, 0, nz]); } };
      metal.c(0xa0a4a6); for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, e = ((i + 1) / n) * 6.2832; Q(metal, [[X + Math.cos(a) * r, r + Math.sin(a) * r, z0], [X + Math.cos(e) * r, r + Math.sin(e) * r, z0], [X + Math.cos(e) * r, r + Math.sin(e) * r, z1], [X + Math.cos(a) * r, r + Math.sin(a) * r, z1]], [[Math.cos(a), Math.sin(a), 0], [Math.cos(e), Math.sin(e), 0], [Math.cos(e), Math.sin(e), 0], [Math.cos(a), Math.sin(a), 0]]); }
      for (const [zf, nz] of [[z0, -1], [z1, 1]]) { rim(0x8d9193, zf, nz, r * 0.86, r); rim(0x5a3f30, zf, nz, 0, r * 0.86); }
      metal.c(0x4a3a30); if (z > 0) metal.beam(X, r, -0.8, X, r, 0.8, 0.14);
    }
  }
  for (let x = -4.6; x < 4.4;) { const w = R.range(0.9, 2.1); for (const z of [-1, 1]) { matte.c(R.pick([0x2c3134, 0x3a4043, 0x25292b, 0x41484a])); matte.box(x, 0.36 + R.range(0, 0.12), Math.min(z * 0.35, z * 1.27), Math.min(4.6, x + w - 0.1), 0.86, Math.max(z * 0.35, z * 1.27)); matte.c(0x1a1c1e); if (w > 1.3) for (let q = 0; q < 5; q++) matte.box(x + 0.15 + q * 0.16, 0.5, Math.min(z * 1.27, z * 1.285), x + 0.22 + q * 0.16, 0.78, Math.max(z * 1.27, z * 1.285)); } x += w; }
  // couplers + gangway bellows
  matte.c(0x121415); matte.box(-HL - 0.24, 1.0, -0.62, -HL + 0.1, 3.25, 0.62); metal.c(0x3a3e40); metal.box(-HL - 0.24, 0.72, -0.14, -HL + 0.4, 0.95, 0.14); if (!cab) { matte.box(HL - 0.1, 1.0, -0.62, HL + 0.24, 3.25, 0.62); metal.box(HL - 0.4, 0.72, -0.14, HL + 0.24, 0.95, 0.14); }
  // roof equipment
  const roofBox = (x0, x1, hw, h, c) => { paint.c(c); paint.box(x0, 3.66, -hw, x1, 3.76 + h, hw, 0b11111); matte.c(0x2a2e30); for (let q = x0 + 0.15; q < x1 - 0.15; q += 0.22) matte.box(q, 3.77 + h, -hw + 0.1, q + 0.09, 3.785 + h, hw - 0.1, 16); };
  roofBox(2.9, 5.3, 0.78, 0.2, 0x7b8385); roofBox(-5.3, -2.9, 0.78, 0.2, 0x7b8385); paint.c(0x5e6668); for (let x = -8.5; x < (cab ? 7 : 8.6); x += 1.6) if (Math.abs(x) < 2.6 || Math.abs(x) > 5.5) paint.box(x, 3.62, -1.0, x + 0.05, 3.765, 1.0, 0b11111);
}
function panto(B) {
  const { metal, matte } = B, x = 0; matte.c(0x7a2f22); for (const a of [-0.7, 0.7]) for (const z of [-0.5, 0.5]) { for (let k = 0; k < 4; k++) matte.cyl(x + a, 3.78 + k * 0.07, z, 0.075, 3.82 + k * 0.07, 0.05, 10); }
  metal.c(0x8a2f26); for (const z of [-0.5, 0.5]) metal.beam(x - 0.8, 4.1, z, x + 0.8, 4.1, z, 0.06); for (const a of [-0.8, 0.8]) metal.beam(x + a, 4.1, -0.5, x + a, 4.1, 0.5, 0.06);
  for (const z of [-0.14, 0.14]) { metal.beam(x - 0.75, 4.14, z * 2.4, x + 0.55, 4.5, z, 0.05); metal.beam(x + 0.55, 4.5, z, x - 0.25, 4.76, z * 1.8, 0.035); } metal.c(0x30343a); for (const a of [-0.42, -0.12]) metal.beam(x + a, 4.755, -0.82, x + a, 4.755, 0.82, 0.05, 0.03); for (const z of [-1, 1]) for (const a of [-0.42, -0.12]) metal.beam(x + a, 4.755, z * 0.82, x + a, 4.62, z * 1.0, 0.035);
}
export const noseX = (y) => (y < 1.0 ? 10.12 - (1.0 - y) * 0.25 : y < 1.95 ? 10.12 : 10.12 - Math.pow((y - 1.95) / 1.85, 1.35) * 1.25);
function nose(B, L) {
  const { paint, glass, matte, metal, head, tail } = B, X0 = 8.05, ny = 22, nz = 20;
  const wAt = (y) => { for (let i = 1; i < PROF.length; i++) if (y <= PROF[i][1]) { const a = PROF[i - 1], c = PROF[i], t = (y - a[1]) / (c[1] - a[1]); return lerp(a[0], c[0], t); } return 0.02; };
  // parametric surface: u across (-1..1), v up. Sides run back from the nose corner to X0.
  const P = (u, v) => { const y = lerp(0.86, 3.795, v), w = wAt(y), k = Math.pow(Math.abs(u), 5); return [lerp(noseX(y), noseX(y) - 0.5, k) - Math.pow(Math.abs(u), 2.4) * 0.16, y, u * w * (1 - 0.055 * (1 - k * 0.35))]; };
  const Nn = (u, v) => { const e = 0.004, a = P(Math.max(-1, u - e), v), b = P(Math.min(1, u + e), v), c = P(u, Math.max(0, v - e)), d = P(u, Math.min(1, v + e)); const p = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [d[0] - c[0], d[1] - c[1], d[2] - c[2]]; let n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; const l = Math.hypot(...n) || 1; n = n.map((x) => x / l); return n[0] < 0 ? n.map((x) => -x) : n; };
  const vy = (y) => (y - 0.86) / 2.935, vs = [0.86, 1.0, 1.2, 1.4, 1.6, 1.8, 1.96, 2.2, 2.45, 2.7, 2.92, 3.02, 3.1, 3.24, 3.4, 3.52, 3.62, 3.7, 3.76, 3.795].map(vy), us = [-1, -0.97, -0.9, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 0.9, 0.97, 1];
  for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < us.length - 1; i++) {
    const um = Math.abs((us[i] + us[i + 1]) / 2), ym = 0.86 + ((vs[j] + vs[j + 1]) / 2) * 2.935, p = [P(us[i], vs[j]), P(us[i + 1], vs[j]), P(us[i + 1], vs[j + 1]), P(us[i], vs[j + 1])], n = [Nn(us[i], vs[j]), Nn(us[i + 1], vs[j]), Nn(us[i + 1], vs[j + 1]), Nn(us[i], vs[j + 1])];
    const win = ym > 1.96 && ym < 3.02 && um < 0.9; if (win) { glass.c(0xffffff); Q(glass, p, n); continue; }
    paint.c(ym > 1.96 && ym < 3.1 ? 0x111415 : ym > 3.02 && ym < 3.4 && um < 0.9 ? 0x0c0e0f : ym > 3.52 ? L.roof : ym > 3.1 ? 0x15191b : ym < 1.0 ? 0x1c2022 : um > 0.97 ? L.side : L.front); Q(paint, p, n);
  }
  // cab side panels between X0 and the nose edge
  for (const sd of [-1, 1]) for (let j = 0; j < PROF.length - 1; j++) { const a = PROF[j], c = PROF[j + 1], e0 = P(sd, vy(a[1])), e1 = P(sd, vy(Math.min(3.795, c[1]))), n0 = [0.05, PN[j][1], sd * PN[j][0]], n1 = [0.05, PN[j + 1][1], sd * PN[j + 1][0]];
    const mid = (p, q, t) => p.map((x, i) => lerp(x, q[i], t)), A = [X0, a[1], sd * a[0]], C = [X0, c[1], sd * c[0]]; const win = j >= IW0 && j < IW1;
    for (const [t0, t1, w] of [[0, 0.16, 0], [0.16, 0.62, 1], [0.62, 1, 0]]) { const q = [mid(A, e0, t0), mid(A, e0, t1), mid(C, e1, t1), mid(C, e1, t0)]; if (win && w) { glass.c(0xffffff); Q(glass, q, [n0, n0, n1, n1]); } else { paint.c(j < 2 ? L.low : win ? L.band : j < IW0 ? L.side : j < 6 ? L.side : L.roof); Q(paint, q, [n0, n0, n1, n1]); } } }
  // cab back wall, simple desk & seat visible through the windscreen
  matte.c(0x3a4143); matte.box(7.5, FLOOR, -1.3, 7.55, 3.4, 1.3); matte.c(0x1c2022); matte.box(8.9, FLOOR, -1.25, 9.7, 2.0, 1.25); matte.c(0x26302f); matte.box(8.05, FLOOR + 0.4, -0.75, 8.55, FLOOR + 0.52, -0.2); matte.box(8.0, FLOOR + 0.5, -0.72, 8.12, FLOOR + 1.25, -0.23);
  // light clusters, coupler, obstacle deflector, lamp irons, wipers
  for (const sd of [-1, 1]) {
    const y = 1.42, z = sd * 0.94, X = P(z / 1.35, vy(y))[0]; matte.c(0x101213); matte.box(X - 0.1, y - 0.13, Math.min(z - 0.3, z + 0.3), X + 0.02, y + 0.13, Math.max(z - 0.3, z + 0.3)); const disc = (b, c, zz, r) => { b.c(c); const o = b.v(X + 0.035, y, zz, 1, 0, 0, 0.5, 0.5), v = []; for (let i = 0; i <= 18; i++) { const a = (i / 18) * 6.2832; v.push(b.v(X + 0.03, y + Math.cos(a) * r, zz + Math.sin(a) * r, 1, 0, 0, 0, 0)); } for (let i = 0; i < 18; i++) b.tri(o, v[i + 1], v[i]); }; disc(head, 0xfff6e0, z - sd * 0.13, 0.1); disc(tail, 0xff2016, z + sd * 0.14, 0.085);
    matte.c(0x0c0d0e); const wx = noseX(2.0) + 0.03; matte.beam(wx, 1.97, sd * 0.18, wx - 0.33, 2.72, sd * 0.62, 0.025); matte.beam(noseX(2.3) + 0.02, 2.28, sd * 0.56, noseX(2.95) + 0.03, 2.93, sd * 0.66, 0.02);
    metal.c(0x2c3032); metal.beam(10.0, 0.95, sd * 0.35, 10.0, 0.45, sd * 0.35, 0.06);
  }
  matte.c(0x17191b); matte.box(9.3, 0.26, -1.2, 9.95, 0.86, 1.2); matte.c(0xe0b41c); for (let i = -5; i < 5; i++) if (i % 2 === 0) matte.box(9.945, 0.3, i * 0.24, 9.96, 0.8, i * 0.24 + 0.24);
  metal.c(0x3c4144); metal.box(9.8, 0.78, -0.2, 10.45, 1.0, 0.2); metal.c(0x6c7274); metal.box(10.35, 0.72, -0.24, 10.5, 1.06, 0.24); matte.c(0x101112); for (const z of [-0.45, 0.45]) matte.beam(9.9, 0.9, z, 10.1, 0.5, z * 1.1, 0.05);
}

function leaf(B, L) { // one sliding door leaf, x in [-.5,.5]*w, outward normal -z (left side)
  const { paint, glass, inner } = B, w = DOOR_W / 4 + 0.005, z = -1.45, y0 = FLOOR + 0.01, y1 = 3.14, c = L.door; paint.c(c);
  const P = (x0, x1, a, e, col = c) => { paint.c(col); Q(paint, [[x0, a, z], [x1, a, z], [x1, e, z], [x0, e, z]], [0, 0, -1]); inner.c(0xd5dad6); Q(inner, [[x0, a, z + 0.05], [x1, a, z + 0.05], [x1, e, z + 0.05], [x0, e, z + 0.05]], [0, 0, 1]); };
  P(-w, w, y0, 1.8); P(-w, w, 2.95, y1); P(-w, -w + 0.09, 1.8, 2.95); P(w - 0.09, w, 1.8, 2.95); glass.c(0xffffff); Q(glass, [[-w + 0.09, 1.8, z + 0.01], [w - 0.09, 1.8, z + 0.01], [w - 0.09, 2.95, z + 0.01], [-w + 0.09, 2.95, z + 0.01]], [0, 0, -1]);
  paint.c(0x16191a); for (const x of [-w, w - 0.012]) paint.box(x, y0, z - 0.006, x + 0.012, y1, z + 0.055);
}

const KEYS = ['paint', 'matte', 'metal', 'inner', 'glass', 'lamp', 'head', 'tail'];
const mk = () => Object.fromEntries(KEYS.map((k) => [k, new SolidB()]));
export function trainMaterials() {
  if (M.inner) return;
  M.inner = enhance(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), (sh) => { sh.uniforms.uIn = { value: 1 }; sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3( 1., .97, .9 ) * mix( .5, .62, uNight );').replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= .28; reflectedLight.indirectSpecular *= .2;'); }, 'inner');
  const em = (c, k) => { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setRGB(k * c[0], k * c[1], k * c[2]); return enhance(m, null, 'lamp'); };
  M.lamp = em([1, 1, 1], 2.4); M.head = em([1, 1, 1], 26); M.headOff = em([1, 1, 1], 0.5); M.tail = em([1, 1, 1], 9); M.tailOff = em([1, 1, 1], 0.12);
  M.paint.envMapIntensity = 0.9;
}

/** Renders any number of trains with instancing. */
export class TrainRenderer {
  constructor(scene) {
    trainMaterials(); this.scene = scene; this.root = new THREE.Group(); scene.add(this.root); this.sets = {}; const CAP = { cab: 14, mid: 36, pan: 18, leaf: 420, hl: 10, tl: 10 };
    for (const [ln, L] of Object.entries(LIV)) {
      const cab = mk(), mid = mk(), pan = mk(), lf = mk(); body(cab, L, true); interior(cab, true); under(cab, true, L); nose(cab, L); body(mid, L, false); interior(mid, false); under(mid, false, L); panto(pan); leaf(lf, L);
      const set = {}; for (const [n, B] of [['cab', cab], ['mid', mid], ['pan', pan], ['leaf', lf]]) set[n] = KEYS.filter((k) => !B[k].empty() && k !== 'head' && k !== 'tail').map((k) => this.im(B[k].geometry(), M[k], CAP[n], k));
      for (const k of ['head', 'tail']) { set[k] = [this.im(cab[k].geometry(), M[k], 12, k)]; set[k + 'Off'] = [this.im(cab[k].geometry(), M[k + 'Off'], 12, k)]; } this.sets[ln] = set;
    }
    this.lastO = new THREE.Vector3(1e9, 0, 0); this._m = new THREE.Matrix4(); this._l = new THREE.Matrix4(); this.signs = new Map();
  }
  im(g, mat, cap, k) { const m = new THREE.InstancedMesh(g, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = k !== 'glass' && k !== 'lamp' && k !== 'inner' && k !== 'head' && k !== 'tail'; m.receiveShadow = true; if (k === 'glass') m.renderOrder = 4; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(m); return m; }
  begin(cam) { this.o = [Math.round(cam.x), 0, Math.round(cam.z)]; this.root.position.set(...this.o); this.root.updateMatrixWorld(true); for (const S of Object.values(this.sets)) for (const k in S) for (const m of S[k]) m.count = 0; for (const s of this.signs.values()) s.seen = false; }
  put(list, m) { for (const im of list) if (im.count < im.instanceMatrix.count) im.setMatrixAt(im.count++, m); }
  /** t: {livery, cars:[{x,y,z,rx,rz,ry}], doors: open 0..1 (left), doorsR, dest, hideLead} */
  draw(t, cam) {
    const S = this.sets[t.livery || 'dart'], o = this.o, m = this._m, l = this._l, n = t.cars.length;
    for (let i = 0; i < n; i++) {
      const c = t.cars[i], last = i === n - 1, flip = last ? -1 : 1, first = i === 0; if (Math.hypot(c.x - cam.x, c.z - cam.z) > 1700) continue;
      const rx = c.rx * flip, rz = c.rz * flip, sl = (c.sl || 0) * flip;
      m.set(rx, -rx * sl, -rz, c.x - o[0], sl, 1, 0, c.y, rz, -rz * sl, rx, c.z - o[2], 0, 0, 0, 1); c.m ||= new THREE.Matrix4(); c.m.copy(m);
      const end = first || last; if (!(t.hideLead && first)) { this.put(end ? S.cab : S.mid, m); if (end) { this.put(first ? S.head : S.headOff, m); this.put(first ? S.tailOff : S.tail, m); } }
      if (!end && i % 2 === 1) this.put(S.pan, m);
      for (const sd of [-1, 1]) { const open = clamp(sd * flip < 0 ? t.doors || 0 : 0, 0, 1), out = Math.min(1, open * 5) * 0.06, sl2 = Math.max(0, (open - 0.1) / 0.9) * (DOOR_W / 2 + 0.01); for (const dx of DOOR_X) for (const q of [-1, 1]) { const X = dx + q * (DOOR_W / 4 + sl2); if (sd < 0) l.set(1, 0, 0, X, 0, 1, 0, 0, 0, 0, 1, -out, 0, 0, 0, 1); else l.set(-1, 0, 0, X, 0, 1, 0, 0, 0, 0, -1, out, 0, 0, 0, 1); l.premultiply(m); if (!(t.hideLead && first && dx > 6)) this.put(S.leaf, l); } }
      if (end && t.dest) this.sign(t, first ? 0 : 1, m, !(t.hideLead && first));
    }
  }
  sign(t, k, m, vis) { const id = t.id + ':' + k; let s = this.signs.get(id); if (!s || s.dest !== t.dest) { if (s) this.root.remove(s.mesh); const r = RECT['dst:' + t.dest]; if (!r) return; const g = new THREE.PlaneGeometry(1.5, 0.25), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? r[2] : r[0], uv.getY(i) ? r[3] : r[1]); g.setAttribute('aData', new THREE.BufferAttribute(new Uint8Array([0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0]), 4)); g.rotateX(-0.62); g.rotateY(Math.PI / 2); g.translate(noseX(3.22) + 0.045, 3.22, 0); s = { mesh: new THREE.Mesh(g, M.sign), dest: t.dest }; s.mesh.matrixAutoUpdate = false; s.mesh.frustumCulled = false; this.root.add(s.mesh); this.signs.set(id, s); } s.seen = vis; s.mesh.matrix.copy(m); s.mesh.matrixWorldNeedsUpdate = true; }
  end() { for (const S of Object.values(this.sets)) for (const k in S) for (const m of S[k]) { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; } for (const s of this.signs.values()) s.mesh.visible = s.seen; this.root.updateMatrixWorld(true); }
}

const _a = {}, _b = {};
/** Places the cars of a train on its path. sFront = position of the leading nose; dir = +1/-1. */
export function placeCars(P, sFront, dir, n, out = [], lat = -TRACK_D * dir, sway = null) {
  for (let i = 0; i < n; i++) {
    const sc = sFront - dir * (CAR_L / 2 + i * (CAR_L + CAR_GAP)), f = P.at(sc + dir * 7.1, lat, _a), r = P.at(sc - dir * 7.1, lat, _b), dx = f.x - r.x, dz = f.z - r.z, l = Math.hypot(dx, dz), c = (out[i] ||= {});
    c.x = (f.x + r.x) / 2; c.z = (f.z + r.z) / 2; c.y = (f.y + r.y) / 2; c.rx = dx / l; c.rz = dz / l; c.sl = (f.y - r.y) / l; c.s = sc;
  }
  out.length = n; return out;
}
