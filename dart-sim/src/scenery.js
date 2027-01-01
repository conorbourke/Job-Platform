// Trackside world generator. The line is divided into 200 m chunks, each deterministic and streamed in time slices.
import * as THREE from 'three';
import { clamp, lerp, smooth, Rng, hash2, noise2 } from './util.js';
import { PATHS, JN_S, H_LEVEL, H_OVER, H_FOOT, sdf, nearest, baseHeight, DSTEP } from './geo.js';
import { crossSection, groundAt, wallDist, heightAt, landuse, PROFILE_POINTS, PLAT_HALF, PLAT_OUT, CORR, TRACK_D } from './terrain.js';
import { MB, Wires, Glows } from './build.js';
import { SignB } from './signs.js';
import { M } from './materials.js';
import * as BL from './buildings.js';
import { SP } from './trees.js';
import { CUT } from './textures.js';

export const CH = 200;
const AL = (x) => (x < 0 ? -1 : 1);
const PAVED = new Set(['city', 'docks', 'industrial']), TIGHT = new Set(['city', 'docks', 'terrace', 'town', 'industrial']);

// ------------------------------------------------------------------ street plans (lateral distances in metres)
export const PLAN = {
  suburb: { roads: [46, 104], rows: [['semi', 34, 1, 16, 8.5], ['semi', 58, -1, 16, 8.5], ['semi', 92, 1, 16, 8.5], ['semi', 116, -1, 16, 8.5]], max: 132, back: 'garden' },
  victorian: { roads: [40, 98], rows: [['terr', 32, 1, 6.2, 9.5], ['terr', 48, -1, 6.2, 9.5], ['terr', 90, 1, 6.2, 9.5], ['terr', 106, -1, 6.2, 9.5]], max: 126, back: 'garden' },
  terrace: { roads: [33, 82], rows: [['terr', 27.5, 1, 5.4, 9], ['terr', 38.5, -1, 5.4, 9], ['terr', 76.5, 1, 5.4, 9], ['terr', 87.5, -1, 5.4, 9]], max: 104, back: 'yard' },
  town: { roads: [34, 88], rows: [['shop', 28, 1, 6.6, 11], ['shop', 40, -1, 6.6, 11], ['terr', 82, 1, 6.2, 10], ['terr', 94, -1, 6.2, 10]], max: 112, back: 'yard' },
  city: { roads: [33, 92], rows: [['city', 26.5, 1, 15, 13], ['city', 39.5, -1, 18, 17], ['city', 85, 1, 20, 18], ['city', 99, -1, 24, 20]], max: 126, back: 'yard' },
  docks: { roads: [44, 112], rows: [['office', 36, 1, 36, 20], ['office', 52, -1, 38, 24], ['office', 103, 1, 38, 22], ['office', 121, -1, 40, 24]], max: 150, back: 'plaza' },
  modern: { roads: [41, 98], rows: [['apt', 32, 1, 32, 14], ['apt', 50, -1, 32, 14], ['apt', 89, 1, 34, 14], ['apt', 107, -1, 34, 14]], max: 126, back: 'garden' },
  industrial: { roads: [60], rows: [['shed', 50, 1, 44, 28], ['shed', 70, -1, 48, 34]], max: 112, back: 'yard' },
  villas: { roads: [60], rows: [['villa', 48, 1, 27, 11], ['villa', 73, -1, 29, 12], ['villa', 108, -1, 34, 12]], max: 126, back: 'garden' },
  prom: { roads: [40, 118], rows: [['terr', 32, 1, 6.2, 9.5], ['terr', 48, -1, 6.2, 9.5], ['hotel', 107, 1, 15, 15]], max: 118, back: 'garden' },
  harbour: { roads: [27], rows: [], max: 60 },
};
export const planAt = (P, s, side) => { const z = P.zoneAt(s); return PLAN[(side < 0 ? z.L : z.R)[2]]; };
const lim = (P, s, side) => { const A = side < 0 ? P.LIML : P.LIMR; return A[clamp(Math.round(s / DSTEP), 0, P.n - 1)]; };

// ------------------------------------------------------------------ cross streets
function buildCross(P) {
  const out = [], start = P.name === 'A' ? JN_S + 150 : 0;
  if (P.name === 'H') { for (const u of H_LEVEL) out.push({ s: Math.round(P.unitToS(u)), kind: 'level' }); for (const u of H_OVER) out.push({ s: Math.round(P.unitToS(u)), kind: 'over' }); for (const u of H_FOOT) out.push({ s: Math.round(P.unitToS(u)), kind: 'foot' }); }
  else { out.push({ s: 33900, kind: 'over' }, { s: 34700, kind: 'over' }, { s: 36300, kind: 'over' }); }
  const clear = (s, g) => out.every((c) => c.kind === 'foot' || Math.abs(c.s - s) > g) && P.stations.every((st) => Math.abs(st.s - s) > PLAT_HALF + 16);
  for (let k = 0, s = start + 60; s < P.len - 40; k++, s += 20) {
    const z = P.zoneAt(s), via = z.L[0] === 'via', pl = PLAN[z.L[2]] || PLAN[z.R[2]];
    if (z.L[0] === 'bridge' || z.L[0] === 'tunnel' || (!pl && !via)) continue;
    const gap = via ? 110 : 170 + hash2(k, 7) * 70; if (!clear(s, gap)) continue;
    out.push({ s, kind: via ? 'under' : 'side' });
  }
  return out.sort((a, b) => a.s - b.s);
}
for (const P of Object.values(PATHS)) P.CROSS = buildCross(P);
const crossNear = (P, s, r, kinds) => P.CROSS.find((c) => Math.abs(c.s - s) < r && (!kinds || kinds.includes(c.kind)));

/** Carriageway height for a parallel road. */
export const roadY = (P, s, d) => Math.max(groundAt(P, s, d), groundAt(P, s, d - 3.2), groundAt(P, s, d + 3.2)) + 0.13;
/** Height of a cross street at lateral distance d (handles bridges / crossings). */
export function crossY(P, c, d) {
  const e = P.elev(c.s), g = groundAt(P, c.s, d) + 0.1, ad = Math.abs(d);
  if (c.kind === 'over') { const deck = e + 6.25, side = d < 0 ? P.groundL(c.s) : P.groundR(c.s), base = ad < 24 ? Math.max(side, ad > 20 ? g : side) + 0.1 : g; return Math.max(base, deck - Math.max(0, ad - 7.5) * 0.075); }
  if (c.kind === 'level') return lerp(e + 0.03, g, smooth(4.5, 12, ad));
  if (c.kind === 'under') return (d < 0 ? P.groundL(c.s) : P.groundR(c.s)) + 0.1;
  return g;
}

export class Chunk {
  constructor(P, idx, trees) { this.P = P; this.idx = idx; this.s0 = idx * CH; this.s1 = Math.min(P.len, this.s0 + CH); this.treesSys = trees; this.trees = []; this.cars = []; this.grass = []; this.meshes = []; this.group = new THREE.Group(); this.done = false; const o = P.at((this.s0 + this.s1) / 2, 0); this.o = [Math.round(o.x), 0, Math.round(o.z)]; }

  // world-space strip between two lateral offsets (signed), heights per s
  strip(b, sA, sB, d0, h0a, h0b, d1, h1a, h1b, u0, u1) {
    if (d1 < d0) { [d0, d1] = [d1, d0]; [h0a, h1a] = [h1a, h0a]; [h0b, h1b] = [h1b, h0b]; [u0, u1] = [u1, u0]; }
    const P = this.P, a = P.at(sA, d0, this.q1 ||= {}), c = P.at(sA, d1, this.q2 ||= {}), e = P.at(sB, d1, this.q3 ||= {}), f = P.at(sB, d0, this.q4 ||= {});
    b.frame(0, 0, 0); b.quad(a.x, h0a, a.z, c.x, h1a, c.z, e.x, h1b, e.z, f.x, h0b, f.z, u0 / b.tw, sA / b.th, u1 / b.tw, sB / b.th);
    if (Math.abs(h1a - h0a) > 2 * (d1 - d0)) { const i = (b.nv - 4) * 2, T = b.T, lo = Math.min(h0a, h1a), v = (h) => (h - lo) / b.th; T[i] = T[i + 2] = sA / b.tw; T[i + 4] = T[i + 6] = sB / b.tw; T[i + 1] = v(h0a); T[i + 3] = v(h1a); T[i + 5] = v(h1a); T[i + 7] = v(h0a); } // walls: courses run along the track
  }
  tf(b, s, d, y) { const o = this.P.at(s, d); b.frame(o.x, y ?? o.y, o.z, o.tx, o.tz); return o; }
  tree(R, sp, s, d, sc, y) { const o = this.P.at(s, d); this.trees.push([sp, o.x, (y ?? groundAt(this.P, s, d)) - 0.1, o.z, sc, R.range(0, 6.28), R.range(0.72, 1.12), R.range(0.9, 1.08)]); }

  *build() {
    const { P, s0, s1, o } = this, R = new Rng(this.idx * 7919 + (P.name === 'A' ? 5e5 : 0) + 1);
    const b = (this.b = new MB(...o)), c = (this.c = new MB(...o, true)), w = (this.w = new Wires(...o)), g = (this.g = new Glows(...o)), sg = (this.sg = new SignB(...o)); this.R = R;
    this.ribbon(b, c, R); yield;
    this.track(b); yield;
    this.structures(b, c, sg); yield;
    this.ohle(b, w); yield;
    this.boundary(b, c, sg, R); yield;
    for (const side of [-1, 1]) { yield* this.landuse(side); yield; }
    this.crossStreets(b, c, sg, g); yield;
    const add = (m) => { this.meshes.push(m); this.group.add(m); };
    if (!b.empty()) add(b.mesh(M.surface)); yield;
    if (!c.empty()) { const m = c.mesh(M.leaf); m.customDepthMaterial = M.cutDepth; add(m); }
    if (!sg.empty()) add(sg.mesh(M.sign)); if (w.w.length) add(w.mesh(M.wire)); if (g.i.length) add(g.mesh(M.glow));
    if (this.grass.length) { const m = this.treesSys.grassBatch(this.grass, o); add(m); this.grassMesh = m; } this.grass = null;
    if (this.trees.length) { add(this.treesSys.batch(this.trees, o)); this.treesSys.add(this.trees); }
    this.b = this.c = this.w = this.g = this.sg = null; this.done = true;
  }
  dispose() { for (const m of this.meshes) m.geometry.dispose(); if (this.trees.length) this.treesSys.remove(this.trees); this.group.removeFromParent(); }

  // ---------------------------------------------------------------- ground ribbon
  ribbon(b, c, R) {
    const { P, s0, s1 } = this, NP = PROFILE_POINTS, step = 5, n = Math.ceil((s1 - s0) / step);
    for (const side of [-1, 1]) {
      let D0 = new Float64Array(NP), H0 = new Float64Array(NP), D1 = new Float64Array(NP), H1 = new Float64Array(NP);
      crossSection(P, s0, side, D0, H0);
      for (let k = 0; k < n; k++) {
        const sa = s0 + k * step, sb = Math.min(s1, sa + step), info = P.zoneAt((sa + sb) / 2)[side < 0 ? 'L' : 'R'], type = info[0], lu = info[2], lm = Math.min(lim(P, sa, side), lim(P, sb, side));
        crossSection(P, sb, side, D1, H1);
        const water = type === 'bridge', under = type === 'via', ground = PAVED.has(lu) ? (lu === 'city' ? 'paving' : 'asphalt') : lu === 'fields' ? 'farm' : 'grass';
        const wallL = hash2(P.ZI[Math.round(sa / DSTEP)], side + 3) < 0.55 ? 'granite' : 'brickbrown';
        let u = 0;
        for (let i = 0; i < NP - 1; i++) {
          let L = 'ballast', t = 0xffffff, ao = 1;
          if (under) { L = i < 3 ? 'gravel' : ground; if (i < 4) t = 0xb8b4ae; ao = i < 3 ? 0.35 : i < 4 ? 0.7 : 1; }
          else if (water) { L = Math.min(H0[i], H1[i]) > 1.2 ? 'paving' : 'gravel'; t = L === 'paving' ? 0xe0dcd4 : 0x8a8474; }
          else if (i === 0) t = 0xf4ece2; else if (i === 1) t = 0xd8d0c6; else if (i === 2) { L = 'gravel'; t = 0xc8c0b4; }
          else if (type === 'wall') { if (i === 3) { L = wallL; ao = 0.85; } else if (i === 4) { L = 'concrete'; } else L = i < 6 ? 'grass' : ground; }
          else if (type === 'rock' || type === 'tunnel') L = i < 7 ? 'rock' : 'grass';
          else if (type === 'sea') { L = i === 3 ? 'concrete' : i === 4 ? 'granite' : i === 5 ? 'rock' : 'sand'; if (i === 5) t = 0xb0aca4; }
          else if (type === 'seaemb') { L = i === 3 ? 'gravel' : i < 6 ? 'grass' : i === 6 ? 'rock' : 'sand'; }
          else if (type === 'cut' || type === 'emb') L = i < 7 ? 'grass' : ground; else L = i < 5 && !PAVED.has(lu) ? 'grass' : i < 4 ? 'gravel' : ground;
          const d0 = Math.min(lm, D0[i]), d1 = Math.min(lm, D0[i + 1]), e0 = Math.min(lm, D1[i]), e1 = Math.min(lm, D1[i + 1]), len = Math.hypot(D0[i + 1] - D0[i], H0[i + 1] - H0[i]);
          if (d1 - d0 < 0.005 && e1 - e0 < 0.005 && len < 0.05) { u += len; continue; }
          if (d0 >= lm && e0 >= lm) break;
          b.m(L, t, lu === 'city' || lu === 'town' ? 0.12 : 0, ao); if (L === 'asphalt' || L === 'paving') b.glow(0.1);
          // endpoints may have different lateral offsets at either end, so build the quad directly
          const q = [P.at(sa, side * d0, {}), P.at(sa, side * d1, {}), P.at(sb, side * e1, {}), P.at(sb, side * e0, {})], uv = [u / b.tw, (u + len) / b.tw, sa / b.th, sb / b.th]; b.frame(0, 0, 0);
          const lift = P.name === 'A' && i < 3 && sa < JN_S + 300 ? -0.02 : 0;
          // on steep faces the courses of brick and stone must run along the track, so the texture is turned a quarter
          if (L === 'rock' || L === 'granite' || L === 'brickbrown') { const y = [H0[i], H0[i + 1], H1[i + 1], H1[i]], o = side > 0 ? [3, 0, 1, 2] : [0, 3, 2, 1], s2 = side > 0 ? [sb, sa] : [sa, sb]; b.quad(...o.flatMap((k2) => [q[k2].x, y[k2], q[k2].z]), s2[0] / b.tw, u / b.th, s2[1] / b.tw, (u + len) / b.th); }
          else if (side > 0) b.quad(q[0].x, H0[i] + lift, q[0].z, q[1].x, H0[i + 1] + lift, q[1].z, q[2].x, H1[i + 1] + lift, q[2].z, q[3].x, H1[i] + lift, q[3].z, uv[0], uv[2], uv[1], uv[3]);
          else b.quad(q[1].x, H0[i + 1] + lift, q[1].z, q[0].x, H0[i] + lift, q[0].z, q[3].x, H1[i] + lift, q[3].z, q[2].x, H1[i + 1] + lift, q[2].z, uv[1], uv[2], uv[0], uv[3]);
          u += len;
          // dense grass: recorded as instances, drawn only close to the camera
          if (L === 'grass' && i < 9 && lm > 12) { const area = len * step, cnt = Math.min(64, Math.round(area * (i < 7 ? 3.4 : 1.1))); for (let q2 = 0; q2 < cnt; q2++) { const t1 = R.next(), t2 = R.next(), ss = lerp(sa, sb, t1), dd = side * lerp(lerp(D0[i], D1[i], t1), lerp(D0[i + 1], D1[i + 1], t1), t2), hh = lerp(lerp(H0[i], H1[i], t1), lerp(H0[i + 1], H1[i + 1], t1), t2); const px = lerp(q[0].x, q[3].x, t1), pz = lerp(q[0].z, q[3].z, t1), qx = lerp(q[1].x, q[2].x, t1), qz = lerp(q[1].z, q[2].z, t1); const patch = noise2(ss * 0.13, dd * 0.21 + 40), wd = patch > 0.62 && R.chance(0.3); this.grass.push(lerp(px, qx, t2), hh - 0.05, lerp(pz, qz, t2), (wd ? 1.15 : 0.42 + patch * 0.75) * R.range(0.7, 1.25), wd ? CUT.weeds : CUT.tuft, R.range(0, 6.28), R.range(0.96, 1.24), R.range(0.88, 1.05)); } }
        }
        // weeds creeping along the cess
        if (!under && !water && type !== 'tunnel' && R.chance(0.5)) { const ss = R.range(sa, sb), dd = R.range(4.9, 6.2), p = P.at(ss, side * dd, {}); this.grass.push(p.x, P.elev(ss) - 0.8, p.z, R.range(0.3, 0.7), R.chance(0.3) ? CUT.weeds : CUT.tuft, R.range(0, 6), R.range(0.7, 1), R.range(0.85, 1)); }
        [D0, D1] = [D1, D0]; [H0, H1] = [H1, H0];
      }
    }
  }

  // ---------------------------------------------------------------- rails & sleepers
  track(b) {
    const { P, s0, s1 } = this, step = 5;
    const ramp = (s) => 1;
    for (const tc of [-TRACK_D, TRACK_D]) {
      b.m('concrete', 0xb4aca0, 0, 0.9);
      const k0 = Math.ceil(s0 / 0.7), k1 = Math.ceil(s1 / 0.7);
      for (let k = k0; k < k1; k++) { const s = k * 0.7, q = this.tf(b, s, tc, P.elev(s) - 0.155); const x = 0.125, z = 1.28; b.top(-x, -z, x, z, 0, k * 0.37); b.wall(x, z, x, -z, -0.1, 0); b.wall(-x, -z, -x, z, -0.1, 0); }
      for (const r of [-0.835, 0.835]) {
        const d = tc + r;
        for (let s = s0; s < s1 - 0.01; s += step) {
          const e = Math.min(s1, s + step), a = P.elev(s), f = P.elev(e);
          b.m('metal', 0xc2c6ca); this.strip(b, s, e, d - 0.035, a, f, d + 0.035, a, f, 0, 0.07);
          b.m('rivet', 0x8a5c40, 0, 0.8); this.strip(b, s, e, d - 0.036, a - 0.16, f - 0.16, d - 0.0355, a, f, 0.4, 0.5); this.strip(b, s, e, d + 0.0355, a, f, d + 0.036, a - 0.16, f - 0.16, 0.4, 0.5);
          this.strip(b, s, e, d - 0.07, a - 0.145, f - 0.145, d + 0.07, a - 0.145, f - 0.145, 0.4, 0.5);
        }
      }
    }
    // cable troughing
    b.m('concrete', 0xc8c4ba); for (let s = s0; s < s1; s += 10) { const z = P.zoneAt(s); if (z.L[0] === 'via' || z.L[0] === 'bridge' || P.ST[Math.round(s / DSTEP)] > 0.3) continue; const e = Math.min(s1, s + 10), a = P.elev(s) - 0.56, f = P.elev(e) - 0.56; this.strip(b, s, e, 5.35, a, f, 5.75, a, f, 0, 0.4); this.strip(b, s, e, 5.34, a - 0.2, f - 0.2, 5.35, a, f, 0, 0.2); }
  }

  // ---------------------------------------------------------------- viaducts, bridges, tunnel
  structures(b, c, sg) {
    const { P, s0, s1 } = this;
    const deck = (a, e, half, drop, layer, tint, par) => {
      for (let s = a; s < e - 0.01; s += 5) {
        const f = Math.min(e, s + 5), ya = P.elev(s), yb = P.elev(f); b.m('ballast', 0xf4ece2); this.strip(b, s, f, -4.3, ya - 0.22, yb - 0.22, 4.3, ya - 0.22, yb - 0.22, 0, 8.6);
        b.m('concrete', 0xc4c0b6); this.strip(b, s, f, -half, ya - 0.3, yb - 0.3, -4.3, ya - 0.3, yb - 0.3, 0, 1); this.strip(b, s, f, 4.3, ya - 0.3, yb - 0.3, half, ya - 0.3, yb - 0.3, 0, 1);
        b.m(layer, tint); for (const sd of [-1, 1]) { const top = par, o1 = half + 0.02, o2 = half - 0.42; if (sd > 0) { this.strip(b, s, f, o1, ya + top, yb + top, o1 + 0.01, ya - drop, yb - drop, 0, drop + top); this.strip(b, s, f, o2 - 0.01, ya - 0.3, yb - 0.3, o2, ya + top, yb + top, 0, top); } else { this.strip(b, s, f, -o1 - 0.01, ya - drop, yb - drop, -o1, ya + top, yb + top, 0, drop + top); this.strip(b, s, f, -o2, ya + top, yb + top, -o2 + 0.01, ya - 0.3, yb - 0.3, 0, top); } b.m('concrete', 0xdcd6c8); this.strip(b, s, f, sd > 0 ? o2 - 0.06 : -o1 - 0.06, ya + top + 0.02, yb + top + 0.02, sd > 0 ? o1 + 0.06 : -o2 + 0.06, ya + top + 0.02, yb + top + 0.02, 0, 0.5); b.m(layer, tint); }
        b.m('concrete', 0x9a968c, 0, 0.45); const q = [P.at(s, -half, {}), P.at(s, half, {}), P.at(f, half, {}), P.at(f, -half, {})]; b.frame(0, 0, 0); b.quad(q[3].x, yb - drop, q[3].z, q[2].x, yb - drop, q[2].z, q[1].x, ya - drop, q[1].z, q[0].x, ya - drop, q[0].z, 0, 0, 3, 1.6);
      }
    };
    const AR = 11, k0 = Math.floor(s0 / AR), k1 = Math.ceil(s1 / AR);
    for (let k = k0; k < k1; k++) {
      const a = k * AR, e = a + AR, mid = a + AR / 2; if (mid < s0 || mid >= s1) continue;
      const z = P.zoneAt(mid), i = Math.round(mid / DSTEP); if (z.L[0] !== 'via') continue;
      const st = P.ST[i] > 0.35, half = st ? PLAT_OUT + 0.5 : 5.3, ya = P.elev(mid), gy = Math.min(P.groundL(mid), P.groundR(mid)) - 0.3, H = ya - gy, under = crossNear(P, mid, 11, ['under']), modern = P.name === 'A';
      if (under || modern) {
        deck(a, e, half, modern ? 1.5 : 1.1, modern ? 'concrete' : 'rivet', modern ? 0xffffff : 0x7c9a88, modern ? 0.9 : 1.25);
        if (modern ? k % 2 === 0 : !crossNear(P, a, 8, ['under'])) { b.m('concrete', 0xd6d2c8).ao(0.6, 0.8); this.tf(b, a, 0, gy); b.box(-0.9, -1, -half * 0.7, 0.9, H - 1.4, half * 0.7, 0b1111); }
        continue;
      }
      deck(a, e, half, 0.95, 'brickbrown', 0xe8dcd0, 0.95);
      // arch: semi-ellipse openings on both faces plus a barrel
      const r = 4.3, rise = Math.min(H - 1.7, 3.6), spr = H - 1.35 - rise, N = 8;
      for (const sd of [-1, 1]) for (let j = 0; j < N; j++) {
        const x0 = -r + (2 * r * j) / N, x1 = -r + (2 * r * (j + 1)) / N, y0 = spr + rise * Math.sqrt(Math.max(0, 1 - (x0 / r) ** 2)), y1 = spr + rise * Math.sqrt(Math.max(0, 1 - (x1 / r) ** 2)), T = H - 0.94, zf = sd * half;
        this.tf(b, mid, 0, gy); b.m('brickbrown', 0xe8dcd0).ao(0.85, 1); const uv = [x0 / b.tw, x1 / b.tw];
        if (sd > 0) b.quad(x0, y0, zf, x1, y1, zf, x1, T, zf, x0, T, zf, uv[0], y0 / b.th, uv[1], T / b.th); else b.quad(x1, y1, zf, x0, y0, zf, x0, T, zf, x1, T, zf, uv[1], y1 / b.th, uv[0], T / b.th);
        if (sd > 0) { b.m('brickred', 0xb8a89c).ao(0.35); b.quad(x1, y1, -half, x1, y1, half, x0, y0, half, x0, y0, -half, 0, x1 / b.th, (2 * half) / b.tw, x0 / b.th); }
      }
      this.tf(b, mid, 0, gy); b.m('brickbrown', 0xe0d4c8).ao(0.7, 1); for (const sx of [-1, 1]) { const x0 = sx < 0 ? -AR / 2 - 0.1 : r, x1 = sx < 0 ? -r : AR / 2 + 0.1; b.box(x0, -1.5, -half, x1, H - 0.94, half, sx < 0 ? 0b111 : 0b1011); }
      if (hash2(k, 5) < 0.3 && !st) { b.m('garage', BL.DOORS[k % 10]).glow(0.2); b.facade(-r + 0.2, half - 0.4, r - 0.2, half - 0.4, 0, spr + rise * 0.8, 2, 1); }
    }
    // river bridges
    for (let s = s0; s < s1; s += 10) {
      const z = P.zoneAt(s + 5); if (z.L[0] !== 'bridge') continue; const e = Math.min(s1, s + 10); deck(s, e, 5.3, 1.3, 'rivet', 0x8fa79a, 0.25);
      b.m('rivet', 0x8fa79a); const ya = P.elev(s + 5); this.tf(b, s + 5, 0, ya);
      for (const d of [-5.5, 5.5]) { b.beam(-5.05, 3.6, d, 5.05, 3.6, d, 0.4, 0.5); b.beam(-5, 0, d, 0, 3.6, d, 0.22, 0.28); b.beam(0, 3.6, d, 5, 0, d, 0.22, 0.28); b.beam(-5, 0, d, -5, 3.6, d, 0.26); b.beam(0, 0, d, 0, 3.6, d, 0.18); }
      if (Math.round(s / 10) % 4 === 1) { b.m('granite', 0xffffff); for (const d of [-4, 4]) b.cyl(0, -ya - 6, d, 1.5, -1.3, 1.4, 12, false); b.m('rivet', 0x8fa79a); b.beam(0, 7.2, -5.5, 0, 7.2, 5.5, 0.3, 0.4); b.beam(0, 3.6, -5.5, 0, 7.2, -5.5, 0.3); b.beam(0, 3.6, 5.5, 0, 7.2, 5.5, 0.3); }
    }
    // Dalkey tunnel: arched lining, cover and portals
    for (let s = s0; s < s1; s += 5) {
      const z = P.zoneAt(s + 2.5); if (z.L[0] !== 'tunnel') continue; const ya = P.elev(s), yb = P.elev(s + 5), pts = [[-5.4, -0.8], [-5.5, 2.4], [-4.9, 4.4], [-3.2, 5.9], [0, 6.5], [3.2, 5.9], [4.9, 4.4], [5.5, 2.4], [5.4, -0.8]];
      b.m('granite', 0x6c6860, 0, 0.1); let u = 0; for (let i = 0; i < pts.length - 1; i++) { const [d0, h0] = pts[i], [d1, h1] = pts[i + 1], l = Math.hypot(d1 - d0, h1 - h0), q = [P.at(s, d0, {}), P.at(s, d1, {}), P.at(s + 5, d1, {}), P.at(s + 5, d0, {})]; b.frame(0, 0, 0); b.quad(q[3].x, yb + h0, q[3].z, q[2].x, yb + h1, q[2].z, q[1].x, ya + h1, q[1].z, q[0].x, ya + h0, q[0].z, u / b.tw, s / b.th, (u + l) / b.tw, (s + 5) / b.th); u += l; }
      b.m('grass'); const g0 = P.groundL(s) + 0.05, g1 = P.groundL(s + 5) + 0.05, h0 = P.groundR(s) + 0.05, h1 = P.groundR(s + 5) + 0.05, cr = 2.2; for (const [da, db, ha, hb, hc, hd] of [[-CORR, -12, g0, g1, g0 + cr, g1 + cr], [-12, 12, g0 + cr, g1 + cr, h0 + cr, h1 + cr], [12, CORR, h0 + cr, h1 + cr, h0, h1]]) this.strip(b, s, s + 5, da, ha, hb, db, hc, hd, da, db);
      const edge = (q, dir) => { const y = P.elev(q), T = Math.max(P.groundL(q), P.groundR(q)) - y + 2.3; this.tf(b, q, 0, y); b.m('granite', 0xe8e0d0); const n = 9; const f = (x) => { const ax = Math.abs(x); return ax > 5.45 ? -0.8 : ax > 4.9 ? lerp(4.4, 2.4, (ax - 4.9) / 0.6) : ax > 3.2 ? lerp(5.9, 4.4, (ax - 3.2) / 1.7) : lerp(6.5, 5.9, ax / 3.2); }; for (let i = -12; i < 12; i++) { const x0 = i * 1.6, x1 = x0 + 1.6, v0 = Math.abs(x0) > 5.5 ? -0.8 : f(x0), v1 = Math.abs(x1) > 5.5 ? -0.8 : f(x1), X = dir * 0.05; if (dir < 0) b.quad(X, v0, x0, X, v1, x1, X, T, x1, X, T, x0, x0 / b.tw, 0, x1 / b.tw, T / b.th); else b.quad(X, v1, x1, X, v0, x0, X, T, x0, X, T, x1, x1 / b.tw, 0, x0 / b.tw, T / b.th); } b.m('concrete'); b.box(dir < 0 ? -0.5 : 0, T, -19, dir < 0 ? 0 : 0.5, T + 0.6, 19); };
      if (P.zoneAt(s - 4).L[0] !== 'tunnel') edge(s, -1); if (P.zoneAt(s + 9).L[0] !== 'tunnel') edge(s + 5, 1);
    }
  }

  // ---------------------------------------------------------------- overhead line
  ohle(b, w) {
    const { P, s0, s1 } = this, SP_ = 50, k0 = Math.ceil(s0 / SP_), k1 = Math.ceil(s1 / SP_), low = (s) => P.CROSS.some((c) => c.kind === 'over' && Math.abs(c.s - s) < 30) || P.zoneAt(s).L[0] === 'tunnel' || P.zoneAt(s + 25).L[0] === 'tunnel' || P.zoneAt(s - 25).L[0] === 'tunnel', shed = (s) => P.stations.some((st) => st.kind === 'trainshed' && Math.abs(st.s - s) < PLAT_HALF + 12);
    const msg = (s) => (low(s) ? 5.1 : 5.95);
    for (let k = k0; k < k1; k++) {
      const s = k * SP_, e = P.elev(s), z = P.zoneAt(s), i = Math.round(s / DSTEP), st = P.ST[i] > 0.3, stag = k % 2 ? 0.2 : -0.2, near = crossNear(P, s, 7, ['level', 'over']), tun = z.L[0] === 'tunnel' || (z.L[0] === 'rock' && low(s));
      const wd = wallDist(P, s), dm = z.L[0] === 'via' ? (st ? PLAT_OUT - 0.2 : 4.75) : z.L[0] === 'bridge' ? 5.5 : st ? PLAT_OUT - 0.25 : Math.min(wd - 0.45, 6.1), y0 = z.L[0] === 'via' ? -0.3 : st ? 1.0 : -0.8;
      if (!tun && !near) {
        const o = this.tf(b, s, 0, e); b.m('metal', 0x9aa39e);
        const portal = z.L[0] === 'via' || z.L[0] === 'bridge' || (k % 6 === 0 && !st);
        for (const sd of [-1, 1]) {
          const d = sd * dm; if (z.L[0] !== 'bridge' || portal) { b.box(-0.11, y0, d - 0.02, 0.11, 7.5, d + 0.02, 0b11111); b.box(-0.12, y0, d - 0.13, -0.1, 7.5, d + 0.13, 0b1111); b.box(0.1, y0, d - 0.13, 0.12, 7.5, d + 0.13, 0b1111); b.m('concrete'); b.box(-0.35, y0 - 0.4, d - 0.35, 0.35, y0 + 0.12, d + 0.35, 0b11111); b.m('metal', 0x9aa39e); }
          const t = sd * TRACK_D, reg = t + stag, arm = portal ? 7.2 : 6.7, a0 = portal ? t + sd * 0.9 : d;
          if (portal) b.beam(0, 7.25, a0, 0, 5.3, a0, 0.1);
          b.beam(0, 6.0, a0, 0, 5.95, reg, 0.055); b.beam(0, 5.2, a0, 0, 5.95, reg + sd * 0.35, 0.05); b.beam(0, 5.25, a0, 0, 5.15, t - sd * 0.5, 0.045); b.beam(0, 5.15, t - sd * 0.35, 0, 4.78, reg, 0.03);
          b.m('plain', 0x6a3a2a); b.beam(0, 6.0, a0 - sd * 0.25, 0, 5.99, a0 - sd * 0.62, 0.13); b.beam(0, 5.26, a0 - sd * 0.25, 0, 5.36, a0 - sd * 0.6, 0.13); b.m('metal', 0x9aa39e);
        }
        if (portal) { b.beam(0, 7.45, -dm, 0, 7.45, dm, 0.16, 0.16); b.beam(0, 7.0, -dm, 0, 7.0, dm, 0.12, 0.12); for (let q = 0; q < 8; q++) { const a = lerp(-dm, dm, q / 8), c2 = lerp(-dm, dm, (q + 1) / 8); b.beam(0, q % 2 ? 7.0 : 7.45, a, 0, q % 2 ? 7.45 : 7.0, c2, 0.05); } }
      }
      // wires for the span s -> s+50
      const n = 6, e1 = s + SP_, mA = msg(s), mB = msg(e1), sagA = Math.min(mA, mB) < 5.5 ? 0.02 : 0.78;
      for (const sd of [-1, 1]) {
        let pa = null; const t = sd * TRACK_D, st1 = -stag;
        for (let q = 0; q <= n; q++) { const u = q / n, ss = lerp(s, e1, u), y = P.elev(ss), d = t + lerp(stag, st1, u), p = P.at(ss, d, {}), mh = y + lerp(mA, mB, u) - sagA * 4 * u * (1 - u) * 1.0; if (pa) { w.add(pa[0], pa[1], pa[2], p.x, y + 4.75, p.z, 0.014); w.add(pa[0], pa[3], pa[2], p.x, mh, p.z, 0.014); if (q < n) w.add(p.x, y + 4.75, p.z, p.x, mh, p.z, 0.006); } pa = [p.x, y + 4.75, p.z, mh]; }
        if (!low(s) && !low(e1) && !shed(s)) { const a = P.at(s, sd * dm, {}), c2 = P.at(e1, sd * dm, {}); w.add(a.x, a.y + 7.5, a.z, c2.x, c2.y + 7.5, c2.z, 0.016); }
      }
    }
  }

  // ---------------------------------------------------------------- fences, walls, line-side furniture
  boundary(b, c, sg, R) {
    const { P, s0, s1 } = this, D = new Float64Array(PROFILE_POINTS), H = new Float64Array(PROFILE_POINTS);
    for (const side of [-1, 1]) for (let s = s0; s < s1 - 0.01; s += 10) {
      const e = Math.min(s1, s + 10), m = (s + e) / 2, z = P.zoneAt(m), info = side < 0 ? z.L : z.R, type = info[0], lu = info[2], i = Math.round(m / DSTEP), w = wallDist(P, m), lm = lim(P, m, side);
      if (type === 'via' || type === 'bridge' || type === 'tunnel' || lm < 14) continue; if (crossNear(P, m, 9, ['level', 'over'])) continue;
      const at = (ss, d) => { crossSection(P, ss, side, D, H); return groundAt(P, ss, side * d); };
      const wallBox = (d0, d1, h, lay, tint, y0f) => { const ya = y0f(s), yb = y0f(e); b.m(lay, tint).ao(0.8, 1); const A = Math.min(side * d0, side * d1), B = Math.max(side * d0, side * d1); this.strip(b, s, e, A - 0.005, ya - 0.6, yb - 0.6, A, ya + h, yb + h, 0, h + 0.6); this.strip(b, s, e, B, ya + h, yb + h, B + 0.005, ya - 0.6, yb - 0.6, 0, h + 0.6); b.m('concrete', 0xe4ddce); this.strip(b, s, e, A - 0.05, ya + h, yb + h, B + 0.05, ya + h, yb + h, 0, 0.5); };
      const fence = (d, h, lay, tint) => { const a = P.at(s, side * d, {}), f = P.at(e, side * d, {}), ya = at(s, d), yb = at(e, d); c.m(lay, tint); c.ta = 0; c.ao(0.8, 1); c.seed = 0; c.frame(0, 0, 0); c.quad(a.x, ya - 0.1, a.z, f.x, yb - 0.1, f.z, f.x, yb + h, f.z, a.x, ya + h, a.z, 0, 0, (e - s) / c.tw, 1); };
      if (type === 'sea') { const y = (q) => P.elev(q) - 0.76; wallBox(w + 0.7, w + 1.3, 0.95, 'granite', 0xffffff, y); if (P.ST[i] < 0.1 && R.chance(0.2)) { const o = this.tf(b, m, 0); } continue; }
      if (type === 'seaemb') { fence(w + 1.2, 1.2, 'mesh', 0xc8ccc8); continue; }
      if (type === 'wall') { const y = (q) => (side < 0 ? P.groundL(q) : P.groundR(q)); wallBox(w + 0.02, w + 0.5, 1.15, hash2(P.ZI[i], side + 3) < 0.55 ? 'granite' : 'brickbrown', 0xffffff, y); if (R.chance(0.5)) { const ss = R.range(s, e), p = P.at(ss, side * (w - 0.12), {}), o = P.elev(ss); c.m('hedgecut', 0xd0dcb8); c.ta = 255; c.seed = 20; c.frame(p.x, o + R.range(0.3, 2), p.z, p.tx, p.tz); c.card(0, 0, 0, R.range(2, 5), R.range(1.5, 3.4), side > 0 ? Math.PI : 0, 2, 20, 0.2); } continue; }
      if (type === 'rock') { if (R.chance(0.6)) this.tree(R, R.chance(0.5) ? SP.GORSE : SP.BUSH, R.range(s, e), side * (w + R.range(1.5, 6)), R.range(0.5, 1)); continue; }
      const g = side < 0 ? P.groundL(m) : P.groundR(m), run = type === 'grade' ? 1.6 : Math.max(1, Math.abs(g - P.elev(m) + 0.78) * 1.65), fd = Math.min(w + run + 0.9, 30);
      if (P.ST[i] < 0.5 || type === 'cut') { if (lu === 'fields' || lu === 'golf') fence(fd, 1.25, 'mesh', 0xb8b4a0); else if (lu === 'marsh' || lu === 'park') fence(fd, 1.3, 'seafence', 0x6a7a6c); else if (PLAN[lu]?.back === 'garden') { if (hash2(Math.floor(m / 60), side) < 0.5) { const y = (q) => at(q, fd); wallBox(fd, fd + 0.22, 1.9, hash2(Math.floor(m / 60), 3) < 0.5 ? 'dash' : 'granite', 0xd8d2c6, y); } else fence(fd, 2.1, 'palisade', hash2(Math.floor(m / 90), 1) < 0.5 ? 0x5a7a62 : 0xffffff); } else fence(fd, 2.1, 'palisade', 0xffffff); }
      // scrub on the slopes
      if (type !== 'grade' && run > 3) { const n = Math.round(run * 0.35); for (let q = 0; q < n; q++) if (R.chance(0.5)) this.tree(R, R.chance(0.25) ? SP.GORSE : R.chance(0.16) ? SP.ASH : SP.BUSH, R.range(s, e), side * (w + run * R.range(0.2, 0.95)), R.range(0.45, 0.95)); }
      else if (P.ST[i] < 0.1 && R.chance(0.4)) this.tree(R, SP.BUSH, R.range(s, e), side * (fd + 1), R.range(0.5, 1));
    }
    // line-side cabinets, speed boards, km posts
    for (let k = Math.ceil(s0 / 100); k * 100 < s1; k++) {
      const s = k * 100, z = P.zoneAt(s); if (z.L[0] === 'via' || z.L[0] === 'bridge' || z.L[0] === 'tunnel' || P.ST[Math.round(s / DSTEP)] > 0.2) continue;
      if (hash2(k, 3) < 0.2) { this.tf(b, s + 20, hash2(k, 8) < 0.5 ? -5.7 : 5.9, P.elev(s + 20) - 0.78); b.m('metal', 0xc8ccc8); b.box(-0.6, 0, -0.25, 0.6, 1.4, 0.25, 0b11111); b.m('concrete'); b.box(-0.7, -0.2, -0.3, 0.7, 0.1, 0.3, 0b11111); }
    }
    for (const z of P.zones) for (const dir of [1, -1]) { // limit boards placed just before the change, on the running side
      const k = P.zones.indexOf(z), prev = P.zones[k - dir], nv = dir > 0 ? z.v : P.zones[k - 1]?.v, ov = dir > 0 ? P.zones[k - 1]?.v : z.v; if (!nv || !ov || nv === ov) continue; const s = z.s - dir * 2; if (s < s0 || s >= s1) continue;
      if (P.name === 'A' && s < JN_S) continue; this.tf(b, s, dir > 0 ? -5.2 : 5.2, P.elev(s) - 0.78); b.m('metal', 0xd0d4d0); b.cyl(0, 0, 0, 0.05, 2.9, 0.05, 6, false); const o = this.tf(sg, s, dir > 0 ? -5.2 : 5.2, P.elev(s) - 0.78); sg.sign('v' + nv, -dir * 0.07, 2.6, 0, 0.75, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0.05);
    }
  }

  // ---------------------------------------------------------------- land use
  *landuse(side) {
    const { P, s0, s1, b, c, sg, g, R } = this;
    const zones = P.zones.filter((z, i) => z.s < s1 && (P.zones[i + 1]?.s ?? P.len) > s0);
    for (const z of zones) {
      const k = P.zones.indexOf(z), a = Math.max(s0, z.s), e = Math.min(s1, P.zones[k + 1]?.s ?? P.len), lu = (side < 0 ? z.L : z.R)[2], type = (side < 0 ? z.L : z.R)[0]; if (e - a < 0.5) continue;
      if (P.name === 'A' && e < JN_S) continue; if (Math.min(lim(P, a, side), lim(P, e, side)) < 30) continue;
      const pl = PLAN[lu], zs = z.s, ze = P.zones[k + 1]?.s ?? P.len;
      if (pl) { for (const row of pl.rows) { this.row(side, lu, row, a, e, zs, ze, type); yield; } for (const rd of pl.roads) this.road(side * rd, a, e, lu, pl); this.yards(side, lu, pl, a, e, type); yield; }
      const q = (n) => Math.round(((e - a) / 100) * n), ok = (s, d) => { const o = P.at(s, side * d); return sdf(o.x, o.z) > 7; }, scat = (n, sp, d0, d1, k0, k1) => { for (let i = 0; i < q(n); i++) { const s = R.range(a, e), d = R.range(d0, d1); if (!ok(s, d) || crossNear(P, s, 9) || this.excluded(s, side, d, 3)) continue; this.tree(R, Array.isArray(sp) ? R.pick(sp) : sp, s, side * d, R.range(k0, k1)); } };
      if (lu === 'park') { scat(16, [SP.SYC, SP.OAK, SP.ASH, SP.SYC], 14, 240, 0.8, 1.35); this.path(side, 22, a, e); this.pitch(side, a, e, R); }
      else if (lu === 'golf') { scat(11, [SP.PINE, SP.SYC, SP.OAK, SP.ASH], 14, 240, 0.7, 1.2); this.golf(side, a, e, R); }
      else if (lu === 'wood') { scat(50, [SP.PINE, SP.OAK, SP.SYC, SP.PINE, SP.ASH], type === 'rock' || type === 'tunnel' ? 17 : 13, 200, 0.7, 1.2); scat(30, [SP.GORSE, SP.BUSH], 14, 90, 0.7, 1.3); }
      else if (lu === 'fields') { scat(7, [SP.ASH, SP.SYC, SP.OAK], 12, 20, 0.6, 1.1); scat(18, SP.BUSH, 12, 17, 0.7, 1.4); this.livestock(side, a, e, R); }
      else if (lu === 'marsh') this.marsh(side, a, e, R); else if (lu === 'villas') { scat(26, [SP.PINE, SP.OAK, SP.CYP, SP.ASH, SP.PALM, SP.PINE], type === 'cut' ? 20 : 14, 190, 0.6, 1.15); scat(22, [SP.BUSH, SP.GORSE], 16, 120, 0.7, 1.4); }
      else if (lu === 'harbour') this.harbour(side, a, e, R); else if (lu === 'stadium') scat(6, SP.SYC, 14, 20, 0.6, 0.9); else if (lu === 'airport') this.airport(side, a, e, R);
    }
  }
  excluded(s, side, d, r = 0) {
    for (const st of this.P.stations) { const ds = Math.abs(s - st.s); if (ds > 110) continue; if (ds < 44 + r && d < 31 + r && (st.bside ?? -1) === side) return true; if (ds < 26 + r && d < 20 + r) return true; }
    return false;
  }
  /** Places one row of buildings. Lots sit on a fixed grid so neighbouring chunks agree. */
  row(side, lu, [kind, f, face, W, dep], a, e, zs, ze, type) {
    const { P, b, sg, R: _ } = this, k0 = Math.ceil((a - W / 2) / W), k1 = Math.ceil((e - W / 2) / W), fd = side * face; if (type === 'cut' && f - dep < 17) { const h = Math.abs((side < 0 ? P.groundL(a) : P.groundR(a)) - P.elev(a) + 0.78) * 1.65 + 8.6; if (f - (face > 0 ? dep : 0) < h) return; }
    for (let k = k0; k < k1; k++) {
      const sa = k * W, sb = sa + W, sm = sa + W / 2; if (sa < zs + 2 || sb > ze - 2) continue;
      const d = side * f, cf = 1 - P.curvature(sm) * d; if (cf < 0.5) continue; if (crossNear(P, sm, W / 2 + (kind === 'terr' || kind === 'shop' ? 7.5 : 6), f < 30 ? null : ['level', 'over', 'under', 'side']) && !(crossNear(P, sm, 1, ['foot']))) { if (crossNear(P, sm, W / 2 + 6, ['level', 'over', 'under', 'side'])) continue; }
      if (this.excluded(sm, side, f - (face > 0 ? dep : 0), W / 2)) continue;
      const A = P.at(fd > 0 ? sa : sb, d, {}), B = P.at(fd > 0 ? sb : sa, d, {}), bd = P.at(sm, d - fd * dep, {}); if (sdf(A.x, A.z) < 9 || sdf(B.x, B.z) < 9 || sdf(bd.x, bd.z) < 9) continue;
      const nr = nearest(bd.x, bd.z); if (nr && (Math.abs(Math.abs(nr.d) - Math.abs(d - fd * dep)) > 12)) continue;
      const w = Math.hypot(B.x - A.x, B.z - A.z), rx = (B.x - A.x) / w, rz = (B.z - A.z) / w, y = Math.max(groundAt(P, sm, d), groundAt(P, sa, d) - 0.5, groundAt(P, sb, d) - 0.5) + 0.05;
      const R = new Rng(k * 53 + Math.round(f) * 977 + side * 31 + (P.name === 'A' ? 9e4 : 0)), grp = Math.floor(sm / 90), G = (n) => hash2(grp * 13 + n, Math.round(f) + side * 7); b.frame(A.x, y, A.z, rx, rz); sg.frame(A.x, y, A.z, rx, rz);
      if (kind === 'terr' || kind === 'shop') {
        const sty = lu === 'terrace' ? (G(1) < 0.7 ? 'victorian' : 'stucco') : G(1) < 0.36 ? 'victorian' : G(1) < 0.7 ? 'stucco' : 'georgian', fl = lu === 'terrace' ? 2 : sty === 'georgian' ? 3 : G(2) < 0.6 ? 2 : 3;
        const sh = kind === 'shop' && R.chance(0.86);
        BL.terrace(b, sg, R, w + 0.02, dep, { style: sty, floors: kind === 'shop' ? R.int(2, 3) : fl, tint: sty === 'stucco' ? (kind === 'shop' || R.chance(0.7) ? R.pick(BL.STUCCO) : 0xf4f1e8) : sty === 'victorian' ? [0xffffff, 0xf0dccc, 0xe0c8b8][Math.floor(G(4) * 3)] : 0xffffff, bay: lu !== 'terrace' && sty !== 'georgian' && G(3) < 0.7, bay2: G(5) < 0.3, flip: k % 2 === 0, shop: sh ? R.int(0, 100) : null, pub: R.chance(0.12), base: lu === 'terrace' || sh ? 0.18 : 0.55, parapet: sty === 'stucco' && G(6) < 0.3 });
        if (!sh && lu !== 'terrace') this.frontGarden(b, R, w, kind, sty);
      } else if (kind === 'semi') { const g = 1.6; b.sub(g / 2, 0, 0); BL.semi(b, R, w - g - 2.6, dep, { ext: true }); this.semiGarden(b, R, w - g, A, rx, rz, y, dep); }
      else if (kind === 'villa') { const vw = R.range(11, 15); if (R.chance(0.14)) continue; b.sub((w - vw) / 2, 0, 0); BL.villa(b, R, vw, dep, {}); }
      else if (kind === 'hotel') { const st = R.int(3, 4); BL.terrace(b, sg, R, w, dep, { style: 'stucco', floors: st, tint: R.pick(BL.STUCCO), bay: true, bay2: true, flip: k % 2 === 0, base: 0.9, parapet: true, rear: false }); if (k % 5 === 0) sg.sign('hotel', w / 2, 3.2 * st + 1.3, 0.1, 9, 0, 0.5); }
      else if (kind === 'city') {
        const r = R.next(), fl = R.int(3, f > 60 ? 7 : 5); if (r < 0.45) { const n = Math.max(1, Math.round(w / 7.5)); for (let i = 0; i < n; i++) { b.push(); sg.push(); b.sub((i * w) / n, 0, 0); sg.sub((i * w) / n, 0, 0); BL.terrace(b, sg, R, w / n, dep, { style: R.pick(['georgian', 'georgian', 'stucco', 'victorian']), floors: R.int(3, 4), tint: R.pick([0xffffff, 0xf0e0d0, 0xe8d8c8, 0xd8c8b8]), flip: i % 2 === 0, shop: R.chance(0.75) ? R.int(0, 99) : null, pub: R.chance(0.15), base: 0.2, parapet: true, rear: false }); b.pop(); sg.pop(); } }
        else if (r < 0.78) BL.office(b, sg, R, w - 0.6, dep, fl, {}); else BL.apartments(b, R, w - 0.8, dep, fl + 1, { tint: R.pick([0xffffff, 0xe0d0c0, 0xc8c0b8]) });
      } else if (kind === 'office') BL.office(b, sg, R, w - 7, dep, R.int(5, 9), { sign: R.chance(0.2), lay: R.pick(['f_glass', 'f_glass', 'f_glass', 'f_grid', 'f_ribbon']) });
      else if (kind === 'apt') BL.apartments(b, R, w - 5, dep, R.int(4, 6), { stag: R.chance(0.4) }); else if (kind === 'shed') { if (R.chance(0.85)) BL.shed(b, R, w - 8, dep, R.range(6, 9)); }
    }
  }
  frontGarden(b, R, w, kind, sty) {
    const L = 3.2; b.m('granite', 0xffffff).ao(0.8, 1); b.box(0, -1, L, w * 0.36, 0.55, L + 0.22, 0b10011); b.box(w * 0.62, -1, L, w, 0.55, L + 0.22, 0b10011); const c = this.c; c.frame(b.px, b.py, b.pz, b.rx, b.rz); c.m('railing', R.pick([0x14181a, 0x14181a, 0x1c3c2c, 0xe8e8e4])); c.ta = 0; c.seed = 0; for (const [x0, x1] of [[0, w * 0.36], [w * 0.62, w]]) c.quad(x0, 0.5, L + 0.11, x1, 0.5, L + 0.11, x1, 1.35, L + 0.11, x0, 1.35, L + 0.11, 0, 0, (x1 - x0) / 2, 1);
    if (R.chance(0.5)) { c.m('hedgecut'); c.ta = 255; c.card(w * 0.18, 0, L - 0.5, w * 0.34, 1.3, 0, 1, 20, 0.5); }
  }
  semiGarden(b, R, w, A, rx, rz, y, dep) {
    const L = 5.6, c = this.c; c.frame(b.px, b.py, b.pz, b.rx, b.rz);
    for (const k of [0, 1]) { // driveways + boundary + back garden
      const x0 = k ? w - 4.4 : 0.1, x1 = x0 + 3.2; b.m(R.pick(['concrete', 'asphalt', 'paving']), 0xe0dcd4); b.top(x0, 0.2, x1, L + 0.3, 0.03); if (R.chance(0.62)) this.cars.push([...this.loc(b, (x0 + x1) / 2, 0.05, 2.9), Math.atan2(rz, rx) + Math.PI / 2, R.int(0, 99)]);
      const hx0 = k ? w / 2 + 0.1 : x1 + 0.2, hx1 = k ? x0 - 0.2 : w / 2 - 0.1; if (R.chance(0.6)) { b.m(R.pick(['dash', 'brickred', 'granite']), 0xffffff); b.box(hx0, -0.8, L, hx1, 0.75, L + 0.2, 0b11111); } if (R.chance(0.55)) { b.m('hedge', R.pick([0xffffff, 0xe0f0c8])); b.box(hx0, 0, L - 0.9, hx1, R.range(1, 1.7), L - 0.1, 0b11111); }
      b.m(R.chance(0.5) ? 'wood' : 'dash', R.pick([0xd8d4ca, 0xc8b898, 0xffffff])); b.box(k ? w + 0.7 : -0.1, -0.3, -dep - 9, k ? w + 0.82 : 0.06, 1.55, -dep, 0b11111); if (k) { b.box(w / 2 - 0.06, -0.3, -dep - 9, w / 2 + 0.06, 1.55, -dep, 0b11111); b.m('hedge'); b.box(0, -0.6, -dep - 9.5, w, 1.35, -dep - 8.9, 0b11111); }
      if (R.chance(0.45)) { b.m('wood', R.pick([0xffffff, 0xb0c0a0, 0x90a0b0])); const sx = k ? w - 3.4 : 0.6; b.box(sx, -0.5, -dep - 11, sx + 2.6, 2, -dep - 8.6, 0b1111); b.m('tarmacplat', 0x888888); b.gable(sx, -dep - 11, sx + 2.6, -dep - 8.6, 2, 0.6, 0.1, 'wood'); }
      if (R.chance(0.5)) { const p = this.loc(b, k ? w * 0.75 : w * 0.25, 0, -dep - R.range(5, 11)); this.trees.push([R.pick([SP.SYC, SP.ASH, SP.ASH, SP.CYP, SP.PALM, SP.BUSH]), p[0], p[1] - 0.2, p[2], R.range(0.45, 0.85), R.range(0, 6), R.range(0.8, 1.1), 1]); } if (R.chance(0.22)) { const p = this.loc(b, k ? w * 0.6 : w * 0.38, 0, 3.4); this.trees.push([R.pick([SP.PALM, SP.ASH, SP.BUSH]), p[0], p[1] - 0.1, p[2], R.range(0.5, 0.8), 1, 1, 1]); }
    }
  }
  loc(b, x, y, z) { return [b.px + x * b.rx - z * b.rz, b.py + y, b.pz + x * b.rz + z * b.rx]; }

  // ---------------------------------------------------------------- roads
  road(dc, a, e, lu, pl) {
    const { P, b, c, g, sg } = this, hw = 3.5, side = AL(dc), okc = (s) => { const o = P.at(s, dc); const n = nearest(o.x, o.z); return sdf(o.x, o.z) > 9 && 1 - P.curvature(s) * dc > 0.4 && (!n || Math.abs(Math.abs(n.d) - Math.abs(dc)) < 12); };
    for (let s = a; s < e - 0.01; s += 10) {
      const f = Math.min(e, s + 10); if (!okc(s) || !okc(f)) continue; const ya = roadY(P, s, dc), yb = roadY(P, f, dc); b.m('asphalt', 0xe8e8ec, 0.28); this.strip(b, s, f, dc - hw, ya, yb, dc + hw, ya, yb, 0, 7);
      const jn = crossNear(P, (s + f) / 2, 8, ['over', 'level', 'under', 'side']); b.m('concrete', 0xd0ccc4, 0.25); for (const q of [-1, 1]) { if (jn) continue; const x0 = dc + q * hw, x1 = dc + q * (hw + 2); this.strip(b, s, f, x0, ya + 0.13, yb + 0.13, x1, ya + 0.14, yb + 0.14, 0, 2); this.strip(b, s, f, q > 0 ? x0 - 0.005 : x0, ya + (q > 0 ? -0.02 : 0.13), yb + (q > 0 ? -0.02 : 0.13), q > 0 ? x0 : x0 + 0.005, ya + (q > 0 ? 0.13 : -0.02), yb + (q > 0 ? 0.13 : -0.02), 0, 0.15); this.strip(b, s, f, x1 - 0.005, ya + (q > 0 ? 0.14 : -1), yb + (q > 0 ? 0.14 : -1), x1, ya + (q > 0 ? -1 : 0.14), yb + (q > 0 ? -1 : 0.14), 0, 1); }
      b.m('plain', 0xf0f0ea, 0.3); if (!jn) this.strip(b, s + 1, Math.min(f, s + 5), dc - 0.07, ya + 0.02, yb + 0.02, dc + 0.07, ya + 0.02, yb + 0.02, 0, 0.1); if (!jn && TIGHT.has(lu)) { b.m('plain', 0xe8b820, 0.3); for (const x of [-hw + 0.25, hw - 0.25]) this.strip(b, s, f, dc + x - 0.05, ya + 0.02, yb + 0.02, dc + x + 0.05, ya + 0.02, yb + 0.02, 0, 0.1); }
      const k = Math.round(s / 10); if (k % 3 === 0 && !jn) this.lamp(s + 4, dc + (k % 2 ? 1 : -1) * (hw + 0.5), ya + 0.13, k % 2 ? -1 : 1);
      const R = new Rng(k * 17 + Math.round(dc)); if (!jn && R.chance(lu === 'town' || lu === 'city' ? 0.5 : 0.25)) { const q = R.chance(0.5) ? 1 : -1, o = P.at(s + 5, dc + q * (hw - 1.05), {}); this.cars.push([o.x, (ya + yb) / 2, o.z, Math.atan2(o.tz, o.tx) + (q > 0 ? 0 : Math.PI), R.int(0, 99)]); }
      if (!jn && lu !== 'suburb' && R.chance(0.14)) this.tree(R, R.pick([SP.ASH, SP.SYC]), s + 6, dc - side * (hw + 1.2), R.range(0.5, 0.75), ya); if (k % 27 === 5 && !jn) { const o = P.at(s, dc + hw + 1, {}); sg.frame(o.x, ya, o.z, o.tx, o.tz); sg.sign('bus', 0, 2.6, 0, 0.45, Math.PI / 2, 0.2, true); b.m('metal'); b.frame(o.x, ya, o.z); b.cyl(0, 0, 0, 0.05, 3.1, 0.05, 6, false); }
    }
  }
  lamp(s, d, y, dir, h = 7) {
    const o = this.tf(this.b, s, d, y), b = this.b, g = this.g; b.m('metal', 0x8c9498); b.cyl(0, 0, 0, 0.09, h, 0.06, 6, false); b.beam(0, h, 0, 0, h + 0.25, dir * 1.5, 0.07); b.m('plain', 0xfff4dc, 1); b.gl0 = b.gl1 = 255; b.box(-0.16, h + 0.16, dir * 1.5 - 0.3, 0.16, h + 0.24, dir * 1.5 + 0.3);
    const p = this.loc(b, 0, 0, dir * 1.5); g.pool(p[0], y + 0.12, p[2], 9, [1, 0.72, 0.4], 0.16); g.halo(p[0], y + h + 0.1, p[2], 0.9, [1, 0.8, 0.5], 0.7);
  }
  yards(side, lu, pl, a, e, type) {
    const { P, b, R } = this; if (type === 'cut' || type === 'rock') return; const d0 = pl.rows[0] ? pl.rows[0][1] - pl.rows[0][4] : 30;
    for (let s = a + 4; s < e - 6; s += 12) {
      if (crossNear(P, s, 9) || this.excluded(s, side, 14, 2)) continue; const d = R.range(type === 'emb' ? 15 : 12, Math.max(13, d0 - 2)), y = groundAt(P, s, side * d);
      if (pl.back === 'garden') { const r = R.next(); if (r < 0.6) this.tree(R, R.pick([SP.SYC, SP.ASH, SP.OAK, SP.ASH, SP.BUSH, SP.CYP]), s + R.range(-5, 5), side * d, R.range(0.45, 0.95)); else if (r < 0.72) { this.tf(b, s, side * d, y); b.m('wood', 0xe0d8c0); b.box(-1.4, -0.4, -1, 1.4, 2, 1, 0b1111); b.m('tarmacplat', 0x707070); b.gable(-1.4, -1, 1.4, 1, 2, 0.6, 0.12, 'wood'); } }
      else if (pl.back === 'yard') { const r = R.next(); this.tf(b, s, side * d, y); if (r < 0.28) { b.m('corrugated', R.pick([0xb04a3a, 0x3a6a9a, 0x4a8a5a, 0xd09a3a, 0x8a8a8a])); b.box(-3, 0, -1.2, 3, 2.6, 1.2, 0b11111); if (R.chance(0.4)) { b.m('corrugated', R.pick([0x2a5a8a, 0x9a3a2a])); b.box(-3, 2.6, -1.2, 3, 5.2, 1.2, 0b11111); } } else if (r < 0.5) { const o = this.loc(b, 0, 0.05, 0); this.cars.push([...o, R.range(0, 6), R.int(0, 99)]); } else if (r < 0.64) { b.m('plain', 0x3a5a44); b.box(-0.9, 0, -0.6, 0.9, 1.3, 0.6, 0b11111); } else if (r < 0.74) this.tree(R, R.pick([SP.ASH, SP.BUSH]), s, side * d, R.range(0.5, 0.8)); }
      else if (pl.back === 'plaza') { if (R.chance(0.6)) this.tree(R, SP.ASH, s, side * d, R.range(0.5, 0.75)); }
    }
  }

  // ---------------------------------------------------------------- special places
  path(side, d, a, e) { const { P, b } = this; b.m('tarmacplat', 0xe0dcd4, 0.15); for (let s = a; s < e - 0.01; s += 10) { const f = Math.min(e, s + 10), q = side * (d + Math.sin(s * 0.02) * 4), q2 = side * (d + Math.sin(f * 0.02) * 4), y = groundAt(P, s, q) + 0.07, y2 = groundAt(P, f, q2) + 0.07, m = [P.at(s, q - 1.5, {}), P.at(s, q + 1.5, {}), P.at(f, q2 + 1.5, {}), P.at(f, q2 - 1.5, {})]; if (sdf(m[0].x, m[0].z) < 6) continue; b.frame(0, 0, 0); b.quad(m[0].x, y, m[0].z, m[1].x, y, m[1].z, m[2].x, y2, m[2].z, m[3].x, y2, m[3].z, 0, s / 4, 0.75, f / 4); if (Math.round(s / 10) % 4 === 0) this.lamp(s, q + 2, y - 0.07, side > 0 ? -1 : 1, 4.5); } }
  pitch(side, a, e, R) { const { P, b, c } = this; if (e - a < 120) return; const s = (a + e) / 2, d = side * 92, o = P.at(s, d); if (sdf(o.x, o.z) < 70) return; const y = groundAt(P, s, d); for (const x of [-50, 50]) { this.tf(b, s + x, d, groundAt(P, s + x, d)); b.m('plain', 0xffffff); for (const z of [-3, 3]) b.cyl(0, 0, z, 0.06, 9, 0.05, 6, false); b.beam(0, 2.5, -3, 0, 2.5, 3, 0.1); } }
  golf(side, a, e, R) { const { P, b } = this; for (let s = a + 50; s < e; s += 130) { const d = side * R.range(50, 130), y = groundAt(P, s, d), o = P.at(s, d); if (sdf(o.x, o.z) < 20) continue; this.tf(b, s, d, y + 0.08); b.m('grass', 0xd8ffb0); b.cyl(0, -0.4, 0, 13, 0.02, 11, 18); b.m('plain', 0xffffff); b.cyl(2, 0, 2, 0.02, 2.4, 0.02, 4, false); b.m('plain', 0xe03030); b.quad(2, 1.9, 2, 2.7, 2.0, 2, 2.7, 2.35, 2, 2, 2.4, 2); b.quad(2.7, 2.0, 2, 2, 1.9, 2, 2, 2.4, 2, 2.7, 2.35, 2); b.m('sand', 0xfff0d0); for (const q of [[-14, 6], [12, -9]]) b.cyl(q[0], -0.4, q[1], 5, 0.0, 4.2, 12); } }
  livestock(side, a, e, R) { const { P, b } = this; if (hash2(Math.round(a / 200), 77) > 0.55) return; const cow = R.chance(0.4), cs = R.range(a, e), cd = R.range(40, 110); for (let i = 0; i < 14; i++) { const s = cs + R.range(-25, 25), d = side * (cd + R.range(-18, 18)); this.tf(b, s, d, groundAt(P, s, d)); b.sub(0, 0, 0, R.range(0, 6)); if (cow) { b.m('plain', R.pick([0x2a2422, 0x6a3a22, 0xd8d0c4])); b.ball(0, 1.05, 0, 0.5, 7, 5, 0.9); b.box(-0.9, 0.65, -0.32, 0.9, 1.4, 0.32, 63); b.ball(1.15, 1.3, 0, 0.27, 6, 4); for (const q of [[-0.7, -0.2], [-0.7, 0.2], [0.7, -0.2], [0.7, 0.2]]) b.box(q[0] - 0.08, 0, q[1] - 0.08, q[0] + 0.08, 0.7, q[1] + 0.08, 15); } else { b.m('dash', 0xffffff); b.ball(0, 0.62, 0, 0.42, 7, 5, 0.85); b.ball(0.22, 0.62, 0, 0.38, 7, 5, 0.85); b.m('plain', 0x22201e); b.ball(0.68, 0.8, 0, 0.15, 6, 4); for (const q of [[-0.25, -0.12], [-0.25, 0.12], [0.35, -0.12], [0.35, 0.12]]) b.box(q[0] - 0.04, 0, q[1] - 0.04, q[0] + 0.04, 0.4, q[1] + 0.04, 15); } } }
  marsh(side, a, e, R) {
    const { P, b, c } = this; for (let i = 0; i < ((e - a) / 100) * 7; i++) { const s = R.range(a, e), d = side * R.range(20, 76), r = R.range(5, 14); this.tf(b, s, d, groundAt(P, s, d) + 0.05); b.m('f_terminal', 0x8a9a9a, 0); b.m('marble', 0x4a5a5c); b.cyl(0, -0.3, 0, r, 0, r, 16); }
    for (let i = 0; i < ((e - a) / 100) * 210; i++) { const s = R.range(a, e), d = side * R.range(13, 80), o = P.at(s, d, {}); if (noise2(s * 0.05 + 7, d * 0.07) < 0.42) continue; c.m('reeds', R.pick([0xffffff, 0xe8f0d0])); c.ta = 255; c.ao(0.6, 1); c.frame(o.x, groundAt(P, s, d) - 0.1, o.z); c.card(0, 0, 0, R.range(1.6, 3.2), R.range(1.2, 2), R.range(0, 3), 1, 110, 0.5); }
    this.road(side * 92, a, e, 'town', {}); for (const row of [['terr', 101, -1, 6.2, 10]]) this.row(side, 'victorian', row, a, e, a, e, 'grade');
  }
  harbour(side, a, e, R) {
    const { P, b } = this; for (let s = a + 6; s < e; s += 14) { const d = side * 36, o = P.at(s, d); if (sdf(o.x, o.z) < 14 || this.excluded(s, side, 36, 4)) continue; if (R.chance(0.35)) this.tree(R, R.chance(0.5) ? SP.PALM : SP.ASH, s, d, 0.7); if (R.chance(0.5)) { const q = P.at(s, side * 42, {}); if (sdf(q.x, q.z) > 9) this.cars.push([q.x, groundAt(P, s, side * 42) + 0.1, q.z, Math.atan2(q.tz, q.tx) + Math.PI / 2, R.int(0, 99)]); } }
  }
  airport(side, a, e, R) {
    const { P, b, sg } = this; for (let s = a + 20; s < e; s += 46) { const d = side * 70, y = groundAt(P, s, d); if (this.excluded(s, side, 70) || Math.abs(s - P.stations[P.stations.length - 1].s) < 190) continue; this.tf(b, s, d, y); if (side < 0) { b.m('asphalt', 0xf0f0f0, 0.3); b.top(-21, -26, 21, 26, 0.1); for (let i = 0; i < 14; i++) for (const z of [-17, -4, 9]) if (R.chance(0.75)) { const o = this.loc(b, -19 + i * 2.8, 0.12, z); this.cars.push([...o, Math.atan2(b.rz, b.rx) + Math.PI / 2, R.int(0, 99)]); } } else if (R.chance(0.6)) { b.frame(P.at(s + 18, d, {}).x, y, P.at(s + 18, d, {}).z, -b.rx, -b.rz); sg.frame(b.px, b.py, b.pz, b.rx, b.rz); BL.office(b, sg, R, 34, 20, R.int(5, 7), { lay: R.pick(['f_glass', 'f_ribbon']) }); } }
  }

  // ---------------------------------------------------------------- cross streets, bridges, level crossings
  crossStreets(b, c, sg, g) {
    const { P, s0, s1 } = this;
    for (const x of P.CROSS) {
      if (x.s < s0 || x.s >= s1) continue; if (P.name === 'A' && x.s < JN_S) continue;
      if (x.kind === 'foot') { this.footbridge(b, c, x.s); continue; }
      const pL = planAt(P, x.s, -1), pR = planAt(P, x.s, 1), through = x.kind !== 'side', hw = 3.3; const o = P.at(x.s, 0);
      for (const side of [-1, 1]) {
        const pl = side < 0 ? pL : pR, start = through ? 0 : pl ? pl.roads[0] : 1e9, end = pl ? pl.max : through ? 70 : 0; if (end <= start) continue;
        for (let d = start; d < end; d += through && d < 24 ? 3 : 8) {
          const d2 = Math.min(end, d + (through && d < 24 ? 3 : 8)), A = P.at(x.s, side * d2, {}); if (sdf(A.x, A.z) < 10) break; const y0 = crossY(P, x, side * d), y1 = crossY(P, x, side * d2);
          b.m('asphalt', 0xe4e4e8, 0.25); b.frame(0, 0, 0); const q = (s, dd) => P.at(s, side * dd, {}), put = (s2, s3, h) => { const m = side > 0 ? [q(s2, d), q(s2, d2), q(s3, d2), q(s3, d)] : [q(s2, d2), q(s2, d), q(s3, d), q(s3, d2)], ys = side > 0 ? [y0, y1, y1, y0] : [y1, y0, y0, y1]; b.quad(m[0].x, ys[0] + h, m[0].z, m[1].x, ys[1] + h, m[1].z, m[2].x, ys[2] + h, m[2].z, m[3].x, ys[3] + h, m[3].z, d / b.tw, 0, d2 / b.tw, (s3 - s2) / b.th); };
          put(x.s - hw, x.s + hw, x.kind === 'side' ? 0.05 : 0); b.m('plain', 0xf0f0ea, 0.3); if (Math.round(d / 8) % 2 === 0 && d > 10) put(x.s - 0.06, x.s + 0.06, 0.07);
          const onDeck = x.kind === 'over' && d < 8; b.m('concrete', 0xd0ccc4, 0.25); if (x.kind !== 'level' || d > 12) { put(x.s + hw, x.s + hw + 1.7, 0.13); put(x.s - hw - 1.7, x.s - hw, 0.13); }
          // embankment skirts for ramps
          if (through && x.kind !== 'under' && x.kind !== 'level' && !onDeck) { b.m('granite'); for (const sg2 of [-1, 1]) { const s2 = x.s + sg2 * (hw + 1.7), A0 = q(s2, d), B0 = q(s2, d2), ga = Math.min(y0, groundAt(P, s2, side * d)) - 1, gb = Math.min(y1, groundAt(P, s2, side * d2)) - 1; b.frame(0, 0, 0); const r = (side > 0) === (sg2 < 0); if (r) b.quad(A0.x, ga, A0.z, B0.x, gb, B0.z, B0.x, y1 + 1.0, B0.z, A0.x, y0 + 1.0, A0.z, d / b.tw, 0, d2 / b.tw, (y0 - ga + 1) / b.th); else b.quad(B0.x, gb, B0.z, A0.x, ga, A0.z, A0.x, y0 + 1.0, A0.z, B0.x, y1 + 1.0, B0.z, d2 / b.tw, 0, d / b.tw, (y0 - ga + 1) / b.th); const C0 = q(s2 - sg2 * 0.35, d), D0 = q(s2 - sg2 * 0.35, d2); if (!r) b.quad(C0.x, y0, C0.z, D0.x, y1, D0.z, D0.x, y1 + 1.0, D0.z, C0.x, y0 + 1.0, C0.z, d / b.tw, 0, d2 / b.tw, 0.35); else b.quad(D0.x, y1, D0.z, C0.x, y0, C0.z, C0.x, y0 + 1.0, C0.z, D0.x, y1 + 1.0, D0.z, d / b.tw, 0, d2 / b.tw, 0.35); } }
        }
        if (pl && through && x.kind !== 'under') this.lamp(x.s + hw + 1.2, side * 16, crossY(P, x, side * 16) + 0.1, 0.01);
      }
      const e = P.elev(x.s), hash = hash2(x.s, 3);
      if (x.kind === 'over') {
        // masonry arch or steel girder span over the tracks
        const gl = Math.min(P.groundL(x.s), P.groundR(x.s)) - e, w = wallDist(P, x.s), W = hw + 1.7, top = 6.25, stone = hash < 0.6, lay = stone ? 'granite' : 'rivet', ti = stone ? 0xffffff : 0x6f8f7c; this.tf(b, x.s, 0, e);
        b.m('concrete', 0x9a968c, 0, 0.4); b.under(-W, -8, W, 8, 5.4); b.m(lay, ti); for (const X of [-W, W]) { const f = X < 0 ? 2 : 1; b.push(); b.sub(X, 0, 0, Math.PI / 2); if (stone) { const N = 10; for (let j = 0; j < N; j++) { const a0 = -8 + (16 * j) / N, a1 = -8 + (16 * (j + 1)) / N, yy = (v) => (Math.abs(v) >= w + 0.6 ? -0.8 : 5.35 - 1.7 * Math.pow(Math.abs(v) / (w + 0.6), 3)); const y0 = yy(a0), y1 = yy(a1); if (X > 0) b.quad(a1, y1, -0.02, a0, y0, -0.02, a0, top + 1.05, -0.02, a1, top + 1.05, -0.02, a1 / b.tw, y1 / b.th, a0 / b.tw, 2.2); else b.quad(a0, y0, 0.02, a1, y1, 0.02, a1, top + 1.05, 0.02, a0, top + 1.05, 0.02, a0 / b.tw, y0 / b.th, a1 / b.tw, 2.2); } } else b.box(-8.5, 5.3, -0.2, 8.5, top + 1.1, 0.2); b.pop(); }
        b.m(lay, ti); const I = W - 0.35; b.wall(-I, -8, -I, 8, top, top + 1.05); b.wall(I, 8, I, -8, top, top + 1.05); b.m('concrete', 0xe0dacc); b.box(-W - 0.08, top + 1.05, -8.5, -I + 0.05, top + 1.2, 8.5); b.box(I - 0.05, top + 1.05, -8.5, W + 0.08, top + 1.2, 8.5); b.m('asphalt', 0xe4e4e8, 0.2); b.top(-hw, -8, hw, 8, top + 0.01); b.m(stone ? 'granite' : 'concrete', 0xe8e0d4); for (const z of [-1, 1]) { const z0 = z * (w + 0.05), z1 = z * 10; b.box(-W, -0.9, Math.min(z0, z1), W, 5.45, Math.max(z0, z1), 0b1111); }
      } else if (x.kind === 'level') {
        this.tf(b, x.s, 0, e); b.m('tactile', 0x555558); b.m('asphalt', 0xc8c8cc, 0.2); b.top(-4.2, -4.6, 4.2, 4.6, 0.02); b.m('plain', 0xf0d020, 0.3); for (const z of [-8.6, 8.6]) for (let i = -3; i < 3; i++) b.top(i + 0.1, z - 0.15, i + 0.6, z + 0.15, 0.06);
      }
    }
  }
  footbridge(b, c, s) {
    const { P } = this, e = P.elev(s), w = wallDist(P, s) + 1.2; if (P.ST[Math.round(s / DSTEP)] > 0.05) return; this.tf(b, s, 0, e); footbridge(b, c, w, -0.8, 6.3, groundAt(P, s, -w) - e, groundAt(P, s, w) - e);
  }
}
/** Steel footbridge in the local track frame: deck across z, stairs running along +x. */
export function footbridge(b, c, w, y0, H, gl, gr, tint = 0x5f8a6c, roof = false) {
  b.m('rivet', tint); b.box(-1.1, H - 0.25, -w, 1.1, H, w); for (const x of [-1.1, 1.1]) { b.beam(x, H + 1.35, -w, x, H + 1.35, w, 0.09); for (let i = 0; i <= 8; i++) { const z = lerp(-w, w, i / 8); b.beam(x, H, z, x, H + 1.35, z, 0.06); } }
  c.frame(b.px, b.py, b.pz, b.rx, b.rz); c.m('mesh', 0xa8b8ac); c.ta = 0; c.seed = 0; for (const x of [-1.1, 1.1]) c.quad(x, H, -w, x, H, w, x, H + 1.35, w, x, H + 1.35, -w, 0, 0, (2 * w) / 1.2, 1);
  for (const [z, g] of [[-w, gl], [w, gr]]) { const z0 = z - 1, z1 = z + 1, n = Math.max(4, Math.ceil((H - g) / 0.34)), run = n * 0.55; b.m('rivet', tint); b.box(-1.1, H - 0.25, z0, 1.1, H, z1); for (let i = 0; i < n; i++) { const x = 1.1 + i * 0.55, y = H - (i * (H - g)) / n; b.box(x, y - 0.06 - (H - g) / n, z0, x + 0.58, y - (H - g) / n, z1, 0b110111); } for (const q of [z0, z1]) { b.beam(1.1, H - 0.2, q, 1.1 + run, g - 0.1, q, 0.07, 0.3); b.beam(1.1, H + 1.1, q, 1.1 + run, g + 1.1, q, 0.07); c.quad(1.1, H, q, 1.1 + run, g, q, 1.1 + run, g + 1.1, q, 1.1, H + 1.1, q, 0, 0, run / 1.2, 1); } for (const x of [-0.9, 0.9]) for (const q of [z0 + 0.1, z1 - 0.1]) b.beam(x, g - 0.5, q, x, H, q, 0.18); b.beam(-1.1, H + 1.35, z0, -1.1, H + 1.35, z1, 0.09); }
  if (roof) { b.m('corrugated', 0xd8dcdc); b.box(-1.5, H + 2.6, -w - 1.2, 1.5, H + 2.72, w + 1.2); for (const x of [-1.1, 1.1]) for (let i = 0; i <= 4; i++) { const z = lerp(-w, w, i / 4); b.m('rivet', tint); b.beam(x, H + 1.3, z, x, H + 2.6, z, 0.08); } }
}

// ------------------------------------------------------------------ city-wide backfill, 400 m cells
export const FC = 400;
export class Fill {
  constructor(ci, cj, trees) { this.x0 = ci * FC; this.z0 = cj * FC; this.treesSys = trees; this.trees = []; this.group = new THREE.Group(); this.meshes = []; this.o = [this.x0 + FC / 2, 0, this.z0 + FC / 2]; }
  *build() {
    const { x0, z0, o } = this, b = new MB(...o), R = new Rng(Math.round(x0 * 3.1 + z0 * 7.7) | 0), cx = o[0], cz = o[2], n0 = nearest(cx, cz); let ang = hash2(x0, z0) * 3; if (n0) { const f = n0.path.frame(n0.s); ang = Math.atan2(f.tz, f.tx); }
    const ca = Math.cos(ang), sa = Math.sin(ang), half = FC * 0.72, free = (x, z, r) => { const n = nearest(x, z); if (!n || n.dist > 260) return true; const pl = planAt(n.path, n.s, n.d < 0 ? -1 : 1), zl = (n.d < 0 ? n.path.zoneAt(n.s).L : n.path.zoneAt(n.s).R)[2]; if (zl === 'marsh') return n.dist > 125; return n.dist > (pl ? pl.max : 60) + r; }; let it = 0;
    for (let v = -half; v < half; v += 46) for (let u = -half; u < half; u += 18) {
      const px = cx + u * ca - v * sa, pz = cz + u * sa + v * ca; if (px < x0 || px >= x0 + FC || pz < z0 || pz >= z0 + FC) continue; if (++it % 14 === 0) yield;
      const sd = sdf(px, pz); if (sd < 22) continue; const n = nearest(px, pz), lu = landuse(px, pz, n); if (!free(px, pz, 14)) continue;
      if (lu === 'suburb' || lu === 'villas' || lu === 'victorian' || lu === 'modern' || lu === 'prom') { for (const q of [-1, 1]) { const vx = px - sa * q * 11, vz = pz + ca * q * 11, y = heightAt(vx, vz); b.frame(vx - ca * 6 * q, y - 0.2, vz - sa * 6 * q, ca * q, sa * q); BL.lowHouse(b, R, 12.4, 8, lu === 'modern' ? 4 : 2, lu === 'modern' ? 'block' : 'h'); } if (R.chance(0.55)) this.t(R, px + R.range(-6, 6), pz + R.range(-6, 6), 0.55, 1); if (R.chance(0.5)) this.t(R, px - sa * 23, pz + ca * 23, 0.5, 1); }
      else if (lu === 'terrace' || lu === 'town') { for (const q of [-1, 1]) { const vx = px - sa * q * 8, vz = pz + ca * q * 8, y = heightAt(vx, vz); b.frame(vx - ca * 9 * q, y - 0.2, vz - sa * 9 * q, ca * q, sa * q); if (R.chance(0.16)) BL.lowHouse(b, R, 17, 13, R.int(3, 6), 'block'); else BL.lowHouse(b, R, 18, 9, 2, 'h'); } if (R.chance(0.2)) this.t(R, px, pz, 0.5, 0.9); }
      else if (lu === 'city' || lu === 'docks') { if (((u + half) / 18) % 2 < 1) { const y = heightAt(px, pz); b.frame(px - ca * 15, y - 0.5, pz - sa * 15, ca, sa); BL.lowHouse(b, R, R.range(24, 33), R.range(20, 32), lu === 'docks' ? R.int(5, 10) : R.int(3, 7), 'block'); } else if (R.chance(0.6)) this.t(R, px + ca * 2, pz + sa * 2, 0.5, 0.9); }
      else if (lu === 'industrial' || lu === 'airport') { if (((u + half) / 18) % 3 < 1 && R.chance(lu === 'airport' ? 0.18 : 0.7)) { const y = heightAt(px, pz); b.frame(px - ca * 20, y - 0.3, pz - sa * 20, ca, sa); BL.shed(b, R, R.range(30, 46), R.range(22, 36), R.range(6, 11)); } }
      else if (lu === 'wood') { for (let i = 0; i < 5; i++) this.t(R, px + R.range(-9, 9), pz + R.range(-23, 23), 0.7, 1.2); } else if (lu === 'park') { if (R.chance(0.5)) this.t(R, px + R.range(-9, 9), pz + R.range(-9, 9), 0.8, 1.3); } else if (lu === 'golf' || lu === 'hill') { if (R.chance(0.22)) this.t(R, px + R.range(-9, 9), pz + R.range(-9, 9), 0.5, 1); }
    }
    // hedgerows that line up with the field pattern in the terrain shader
    const inv = (u, v) => { u *= 170; v *= 120; return [u * 0.94 - v * 0.34, u * 0.34 + v * 0.94]; }, fu = (x, z) => [(x * 0.94 + z * 0.34) / 170, (-x * 0.34 + z * 0.94) / 120]; const [cu, cv] = fu(cx, cz);
    for (let i = -4; i <= 4; i++) for (let t = -4; t < 4; t += 0.05) for (const q of [0, 1]) { const [x, z] = q ? inv(Math.round(cu) + i, cv + t * 1.1) : inv(cu + t, Math.round(cv) + i); if (x < x0 || x >= x0 + FC || z < z0 || z >= z0 + FC || R.chance(0.25)) continue; if (sdf(x, z) < 25) continue; const lu = landuse(x, z); if (lu !== 'fields' && lu !== 'hill') continue; if (!free(x, z, -30)) continue; if (lu === 'hill' && R.chance(0.6)) continue; this.trees.push([R.chance(0.14) ? R.pick([SP.ASH, SP.SYC, SP.OAK]) : SP.BUSH, x, heightAt(x, z) - 0.2, z, R.range(0.7, 1.5), R.range(0, 6), R.range(0.7, 1), 1]); }
    yield;
    if (!b.empty()) { const m = b.mesh(M.surface); this.group.add(m); this.meshes.push(m); } if (this.trees.length) { const m = this.treesSys.batch(this.trees, o); this.group.add(m); this.meshes.push(m); this.treesSys.add(this.trees); }
  }
  t(R, x, z, a, b) { if (sdf(x, z) < 15) return; this.trees.push([R.pick([SP.SYC, SP.ASH, SP.OAK, SP.ASH, SP.CYP, SP.PINE]), x, heightAt(x, z) - 0.2, z, R.range(a, b), R.range(0, 6), R.range(0.75, 1.1), R.range(0.92, 1.06)]); }
  dispose() { for (const m of this.meshes) m.geometry.dispose(); if (this.trees.length) this.treesSys.remove(this.trees); this.group.removeFromParent(); }
}

// ------------------------------------------------------------------ streaming
export class World {
  constructor(scene, trees, terrain, q) { this.scene = scene; this.trees = trees; this.terrain = terrain; this.q = q; this.chunks = new Map(); this.fills = new Map(); this.job = null; this.extra = []; this.cars = new Set(); }
  want(x, z) {
    const R = this.q.view, list = [];
    for (const P of [PATHS.H, PATHS.A]) { const n = nearest(x, z); const c0 = P.name === 'A' ? Math.floor(JN_S / CH) : 0; for (let i = c0; i < Math.ceil(P.len / CH); i++) { const o = (P.cc ||= [])[i] || (P.cc[i] = P.at(Math.min(P.len, i * CH + CH / 2), 0, {})); const d = Math.hypot(o.x - x, o.z - z); if (d < R) list.push([d, P.name + i, P, i]); } }
    return list.sort((a, b) => a[0] - b[0]);
  }
  /** Advances generation work for at most `ms` milliseconds. Returns true while work remains. */
  work(cam, ms) {
    const t0 = performance.now(), x = cam.x, z = cam.z;
    while (performance.now() - t0 < ms) {
      if (!this.job) this.job = this.pick(x, z); if (!this.job) return false;
      const r = this.job.it.next(); if (r.done) { this.job.end?.(); this.job = null; }
    }
    return true;
  }
  pick(x, z) {
    const list = this.want(x, z), keep = new Set(list.map((l) => l[1])), R = this.q.view;
    for (const [k, c] of this.chunks) if (!keep.has(k)) { const o = c.o, d = Math.hypot(o[0] - x, o[2] - z); if (d > R + 350) { this.cars.delete(c.cars); c.dispose(); this.chunks.delete(k); } }
    for (const [d, k, P, i] of list) if (!this.chunks.has(k)) { const c = new Chunk(P, i, this.trees); this.chunks.set(k, c); return { it: c.build(), end: () => { this.scene.add(c.group); this.cars.add(c.cars); } }; }
    for (const e of this.extra) { const d = Math.hypot(e.x - x, e.z - z); if (!e.obj && d < e.r) { e.obj = e.make(); return { it: e.obj.build(), end: () => this.scene.add(e.obj.group) }; } if (e.obj && d > e.r + 500) { e.obj.dispose(); e.obj = null; } }
    const tj = this.terrain.next(x, z, R * 0.95); if (tj) return { it: tj };
    const fr = this.q.fill, ci = Math.floor(x / FC), cj = Math.floor(z / FC), K = Math.ceil(fr / FC); let best = null, bd = fr;
    for (const [k, f] of this.fills) if (Math.hypot(f.o[0] - x, f.o[2] - z) > fr + 500) { f.dispose(); this.fills.delete(k); }
    for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) { const k = ci + i + ',' + (cj + j), fx = (ci + i + 0.5) * FC, fz = (cj + j + 0.5) * FC, d = Math.hypot(fx - x, fz - z); if (d < bd && !this.fills.has(k)) { const n = nearest(fx, fz); if (!n || n.dist > 1000) { continue; } bd = d; best = [k, ci + i, cj + j]; } }
    if (best) { const f = new Fill(best[1], best[2], this.trees); this.fills.set(best[0], f); return { it: f.build(), end: () => this.scene.add(f.group) }; }
    return null;
  }
}
