// Road traffic: parked cars, moving cars / vans / buses on the streets beside and across the line, and working level crossings.
import * as THREE from 'three';
import { SolidB } from './build.js';
import { M, enhance, U } from './materials.js';
import { PATHS, JN_S, sdf, nearest } from './geo.js';
import { planAt, roadY, crossY } from './scenery.js';
import { Rng, clamp, hash2, lerp } from './util.js';
import { Q } from './train.js';

const COL = [0xd9dcdd, 0x1c1f22, 0x8f9599, 0x2b3f5c, 0x7d1f22, 0x4c5257, 0xe9e7e0, 0x24505a, 0xb5b8ba, 0x31513c, 0xa8632c, 0x16283f];
// section outline along the car: [x, hoodY, halfWidth]; glasshouse from a roofline. All sizes in metres.
const TYPES = {
  hatch: { L: 4.1, W: 0.88, low: [[-2.05, 0.9], [-1.95, 1.0], [0.75, 0.96], [1.85, 0.78], [2.05, 0.62]], roof: [[-1.95, 1.0], [-1.55, 1.42], [0.1, 1.48], [0.95, 0.96]], wb: 1.27 },
  saloon: { L: 4.6, W: 0.9, low: [[-2.3, 0.86], [-2.2, 0.98], [-1.35, 1.0], [0.95, 0.93], [2.15, 0.78], [2.3, 0.6]], roof: [[-1.75, 0.99], [-1.0, 1.4], [0.15, 1.44], [1.15, 0.92]], wb: 1.38 },
  suv: { L: 4.6, W: 0.94, low: [[-2.3, 1.02], [-2.22, 1.12], [0.95, 1.08], [2.1, 0.98], [2.3, 0.78]], roof: [[-2.2, 1.12], [-1.8, 1.64], [0.2, 1.7], [1.15, 1.08]], wb: 1.38 },
  van: { L: 5.3, W: 0.99, low: [[-2.65, 1.2], [-2.63, 1.25], [1.25, 1.22], [2.35, 1.05], [2.65, 0.8]], roof: [[-2.63, 1.25], [-2.6, 2.3], [0.95, 2.35], [1.75, 1.18]], wb: 1.6, panel: -0.1 },
};
function car(t) {
  const o = TYPES[t], b = { body: new SolidB(), glass: new SolidB(), dark: new SolidB(), lampF: new SolidB(), lampR: new SolidB() }, W = o.W, sill = 0.3; b.body.c(0xffffff);
  const wid = (x) => W * (1 - 0.1 * Math.pow(Math.abs(x) / (o.L / 2), 4)), cut = (x) => { for (const wx of [-o.wb, o.wb]) { const d = Math.abs(x - wx); if (d < 0.38) return Math.max(sill, 0.32 + Math.sqrt(0.38 * 0.38 - d * d)); } return sill; };
  const top = (x) => { const L = o.low; for (let i = 1; i < L.length; i++) if (x <= L[i][0]) return lerp(L[i - 1][1], L[i][1], (x - L[i - 1][0]) / (L[i][0] - L[i - 1][0])); return L[L.length - 1][1]; };
  const xs = []; for (let x = -o.L / 2; x < o.L / 2 - 1e-6; x += 0.1) xs.push(x); xs.push(o.L / 2);
  for (let i = 0; i < xs.length - 1; i++) { const a = xs[i], e = xs[i + 1], ta = top(a), te = top(e), wa = wid(a), we = wid(e), sl = (ta - te) / (e - a);
    for (const s of [-1, 1]) { const mid = (y0, t) => lerp(y0, t, 0.62), c0 = cut(a), c1 = cut(e); Q(b.body, [[a, c0, s * wa * 0.97], [e, c1, s * we * 0.97], [e, mid(sill, te), s * we], [a, mid(sill, ta), s * wa]], [0, -0.12, s]); Q(b.body, [[a, mid(sill, ta), s * wa], [e, mid(sill, te), s * we], [e, te, s * we * 0.93], [a, ta, s * wa * 0.93]], [[0, 0.1, s], [0, 0.1, s], [sl * 0.4, 0.8, s * 0.6], [sl * 0.4, 0.8, s * 0.6]]); }
    Q(b.body, [[a, ta, wa * 0.93], [e, te, we * 0.93], [e, te, -we * 0.93], [a, ta, -wa * 0.93]], [sl, 1, 0]); }
  for (const [x, n] of [[-o.L / 2, -1], [o.L / 2, 1]]) Q(b.body, [[x, sill, -wid(x) * 0.95], [x, sill, wid(x) * 0.95], [x, top(x), wid(x) * 0.93], [x, top(x), -wid(x) * 0.93]], [n, 0.1, 0]);
  const R = o.roof, n = R.length, rw = (k) => (k === 0 || k === n - 1 ? W * 0.91 : W * 0.74);
  for (let k = 0; k < n - 1; k++) { const roofSeg = k === 1, B = roofSeg ? b.body : o.panel != null && k === 0 ? b.body : b.glass, a = R[k], e = R[k + 1]; B.c(0xffffff); const nn = [-(e[1] - a[1]), e[0] - a[0], 0], l = Math.hypot(...nn); Q(B, [[a[0], a[1], rw(k)], [e[0], e[1], rw(k + 1)], [e[0], e[1], -rw(k + 1)], [a[0], a[1], -rw(k)]], nn.map((q) => q / l)); }
  for (const s of [-1, 1]) { // side glass as a fan between belt line and roof, split into panes
    const belt = (x) => [x, top(x) + 0.005, s * W * 0.915], rf = (x) => { for (let k = 1; k < n; k++) if (x <= R[k][0]) { const t = (x - R[k - 1][0]) / (R[k][0] - R[k - 1][0]); return [x, lerp(R[k - 1][1], R[k][1], t), s * lerp(rw(k - 1), rw(k), t)]; } return belt(x); }; const X0 = R[0][0] + 0.02, X1 = R[n - 1][0] - 0.02, N = 14;
    for (let i = 0; i < N; i++) { const a = lerp(X0, X1, i / N), e = lerp(X0, X1, (i + 1) / N), pillar = i === 0 || i === N - 1 || i === 5 || i === 9, B = o.panel != null && e < o.panel + 0.25 ? b.body : pillar ? b.dark : b.glass; B.c(B === b.dark ? 0x121416 : 0xffffff); Q(B, [belt(a), belt(e), rf(e), rf(a)], [0, 0.25, s]); } }
  for (const wx of [-o.wb, o.wb]) for (const s of [-1, 1]) { const z = s * W * 0.9, nS = 16, r = 0.32; b.dark.c(0x111213); for (let i = 0; i < nS; i++) { const a = (i / nS) * 6.283, e = ((i + 1) / nS) * 6.283, p = (q, rr, zz) => [wx + Math.cos(q) * rr, r + Math.sin(q) * rr, zz]; b.dark.c(0x111213); Q(b.dark, [p(a, r, z - s * 0.18), p(e, r, z - s * 0.18), p(e, r, z), p(a, r, z)], [Math.cos(a), Math.sin(a), 0]); Q(b.dark, [p(a, 0.21, z), p(e, 0.21, z), p(e, r, z), p(a, r, z)], [0, 0, s]); b.dark.c(i % 3 ? 0x8d9396 : 0x2a2c2e); Q(b.dark, [p(a, 0.0, z - s * 0.01), p(e, 0.0, z - s * 0.01), p(e, 0.21, z - s * 0.01), p(a, 0.21, z - s * 0.01)], [0, 0, s]); } }
  b.dark.c(0x0c0d0e); b.dark.box(-o.L / 2 + 0.1, 0.2, -W * 0.8, o.L / 2 - 0.1, 0.34, W * 0.8); b.dark.c(0x15171a); b.dark.box(o.L / 2 - 0.03, 0.36, -0.42, o.L / 2 + 0.02, 0.52, 0.42); b.dark.c(0xe8e8e0); b.dark.box(o.L / 2 + 0.015, 0.4, -0.25, o.L / 2 + 0.03, 0.5, 0.25); b.dark.c(0xe8e8e0); b.dark.box(-o.L / 2 - 0.025, 0.55, -0.25, -o.L / 2 + 0.01, 0.65, 0.25);
  for (const s of [-1, 1]) { b.lampF.c(0xfff3dc); b.lampF.box(o.L / 2 - 0.12, top(o.L / 2) - 0.1, Math.min(s * 0.5, s * W * 0.9), o.L / 2 + 0.015, top(o.L / 2) + 0.02, Math.max(s * 0.5, s * W * 0.9)); b.lampR.c(0xff2a1a); b.lampR.box(-o.L / 2 - 0.02, top(-o.L / 2) - 0.2, Math.min(s * 0.58, s * W * 0.92), -o.L / 2 + 0.06, top(-o.L / 2) - 0.03, Math.max(s * 0.58, s * W * 0.92)); b.dark.c(0x15171a); b.dark.box(0.72, top(0.72), Math.min(s * W * 0.95, s * W * 1.12), 0.84, top(0.72) + 0.12, Math.max(s * W * 0.95, s * W * 1.12)); }
  return b;
}
function bus() { // double decker
  const b = { body: new SolidB(), glass: new SolidB(), dark: new SolidB(), lampF: new SolidB(), lampR: new SolidB() }, L = 5.4, W = 1.26, H = 4.25; const box = (c, x0, y0, z0, x1, y1, z1, k = 'body') => { b[k].c(c); b[k].box(x0, y0, z0, x1, y1, z1); };
  box(0xf3c62a, -L, 0.35, -W, L, 1.05, W); box(0x24468c, -L, 0.32, -W - 0.005, L, 0.62, W + 0.005); box(0xf3c62a, -L, 2.05, -W, L, 2.75, W); box(0xf3c62a, -L, 3.75, -W, L, H, W); box(0xe7e7e2, -L + 0.2, H, -W + 0.15, L - 0.2, H + 0.06, W - 0.15);
  b.glass.c(0xffffff); for (const [y0, y1] of [[1.05, 2.05], [2.75, 3.75]]) { for (const s of [-1, 1]) Q(b.glass, [[-L, y0, s * W], [L, y0, s * W], [L, y1, s * W], [-L, y1, s * W]], [0, 0, s]); for (const s of [-1, 1]) Q(b.glass, [[s * L, y0, -W], [s * L, y0, W], [s * L, y1, W], [s * L, y1, -W]], [s, 0, 0]); for (let x = -L; x <= L + 0.01; x += 1.35) for (const s of [-1, 1]) box(0x15171a, x - 0.05, y0, Math.min(s * (W - 0.01), s * (W + 0.008)), x + 0.05, y1, Math.max(s * (W - 0.01), s * (W + 0.008)), 'dark'); }
  for (const wx of [-2.9, 3.0]) for (const s of [-1, 1]) { const z = s * (W - 0.02), r = 0.5; for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283, e = ((i + 1) / 18) * 6.283, p = (q, rr, zz) => [wx + Math.cos(q) * rr, r + Math.sin(q) * rr, zz]; b.dark.c(0x101112); Q(b.dark, [p(a, 0, z + s * 0.03), p(e, 0, z + s * 0.03), p(e, r, z + s * 0.03), p(a, r, z + s * 0.03)], [0, 0, s]); b.dark.c(0x8a8f92); Q(b.dark, [p(a, 0, z + s * 0.04), p(e, 0, z + s * 0.04), p(e, 0.26, z + s * 0.04), p(a, 0.26, z + s * 0.04)], [0, 0, s]); } }
  for (const s of [-1, 1]) { box(0xfff3dc, L - 0.02, 0.62, Math.min(s * 0.7, s * 1.15), L + 0.02, 0.84, Math.max(s * 0.7, s * 1.15), 'lampF'); box(0xff2a1a, -L - 0.02, 0.75, Math.min(s * 0.95, s * 1.18), -L + 0.02, 1.1, Math.max(s * 0.95, s * 1.18), 'lampR'); } box(0xffa020, L - 0.01, 3.85, -0.8, L + 0.02, 4.1, 0.8, 'lampF');
  return b;
}
const KIND = ['hatch', 'saloon', 'suv', 'van', 'bus'], LEN = [4.1, 4.6, 4.6, 5.3, 10.8];
export class Traffic {
  constructor(scene, world) {
    this.world = world; this.root = new THREE.Group(); scene.add(this.root); const em = (k, n) => enhance(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1 }), (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = diffuseColor.rgb * mix( ${k}, ${n}, uNight );`); }, 'cl' + k);
    M.carF ||= em('.25', '9.'); M.carR ||= em('.12', '2.6'); M.carPaint ||= enhance(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.08 }), null, 'carpaint'); M.carGlass ||= enhance(new THREE.MeshStandardMaterial({ color: 0x0b0e10, roughness: 0.06, metalness: 0.2 }), null, 'carglass');
    const mats = { body: M.carPaint, glass: M.carGlass, dark: M.matte, lampF: M.carF, lampR: M.carR }, mk = (cap) => KIND.map((k) => { const B = k === 'bus' ? bus() : car(k); return Object.entries(B).map(([n, b]) => { const m = new THREE.InstancedMesh(b.geometry(), mats[n], k === 'bus' ? 16 : cap); if (n === 'body') m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.count = 0; m.frustumCulled = false; m.castShadow = n === 'body' || n === 'glass'; m.receiveShadow = true; this.root.add(m); return m; }); });
    this.parked = mk(260); this.moving = mk(70); for (const k of this.parked) { k[3].material = M.matte; k[4].material = M.matte; }
    this.cars = []; this.last = new THREE.Vector3(1e9, 0, 0); this.sets = 0; this.R = new Rng(77); this.c = new THREE.Color(); this.m = new THREE.Matrix4(); this.gates = new Map(); this.buildGates();
  }
  put(list, x, y, z, yaw, col, pitch = 0) { const i = list[0].count; if (i >= list[0].instanceMatrix.count) return; const c = Math.cos(yaw), s = Math.sin(yaw); this.m.set(c, -c * pitch, -s, x - this.o[0], pitch, 1, 0, y, s, -s * pitch, c, z - this.o[2], 0, 0, 0, 1); for (const m of list) { m.setMatrixAt(i, this.m); m.count = i + 1; } if (col != null) { this.c.setHex(col); list[0].setColorAt(i, this.c); } }
  /** moving vehicles keep to the left */
  spawn(cam, near) {
    const R = this.R, n = nearest(cam.x, cam.z); if (!n) return; const P = n.path, s = n.s + R.range(-620, 620); if (s < 0 || s > P.len || (P.name === 'A' && s < JN_S)) return;
    if (R.chance(0.4)) { let best = null, bd = 400; for (const c of P.CROSS) { if (c.kind === 'foot' || c.kind === 'side') continue; const d = Math.abs(c.s - s); if (d < bd) { bd = d; best = c; } } if (!best) return; const L = planAt(P, best.s, -1)?.max || 70, Rr = planAt(P, best.s, 1)?.max || 70, dir = R.chance(0.5) ? 1 : -1, d = near ? R.range(-L, Rr) : dir > 0 ? -L + 1 : Rr - 1; if (Math.abs(d) < 14) return; const k = R.chance(0.08) ? 4 : R.int(0, 3); this.cars.push({ P, x: best, dir, d, k, col: R.pick(COL), v: 8, L: LEN[k], lat: 1.65 }); }
    else { const side = R.chance(0.5) ? 1 : -1, pl = planAt(P, s, side); if (!pl || !pl.roads?.length) return; const d = side * pl.roads[R.chance(0.7) ? 0 : pl.roads.length - 1], o = P.at(s, d, {}); if (!this.okRoad(P, s, d)) return; if (!near && Math.hypot(o.x - cam.x, o.z - cam.z) < 260) return; const k = R.chance(0.1) ? 4 : R.int(0, 3); this.cars.push({ P, s, road: d, dir: R.chance(0.5) ? 1 : -1, k, col: R.pick(COL), v: 9, L: LEN[k] }); }
  }
  okRoad(P, s, d) { const pl = planAt(P, s, d < 0 ? -1 : 1); if (!pl || !pl.roads.includes(Math.abs(d))) return false; const o = P.at(s, d, this._o ||= {}); return sdf(o.x, o.z) > 9 && 1 - P.curvature(s) * d > 0.4; }
  update(dt, cam, trains) {
    // parked cars: rebuilt only when the camera has moved a little
    if (this.last.distanceToSquared(cam) > 400 || this.sets !== this.world.cars.size) { this.last.copy(cam); this.sets = this.world.cars.size; this.o = [Math.round(cam.x), 0, Math.round(cam.z)]; for (const k of this.parked) for (const m of k) m.count = 0; for (const set of this.world.cars) for (const c of set) { const dx = c[0] - cam.x, dz = c[2] - cam.z; if (dx * dx + dz * dz > 320 * 320) continue; this.put(this.parked[c[4] % 10 === 9 ? 3 : c[4] % 3], c[0], c[1], c[2], c[3], COL[(c[4] * 7) % COL.length]); } for (const k of this.parked) for (const m of k) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; } this.root.position.set(...this.o); this.root.updateMatrixWorld(true); }
    this.updateGates(dt, cam, trains);
    let tries = this.cars.length < 20 ? 6 : 1; while (this.cars.length < 62 && tries-- > 0) this.spawn(cam, this.cars.length < 30);
    for (const k of this.moving) for (const m of k) m.count = 0;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i], P = c.P; let want = c.x ? 9 : 12, x, y, z, yaw, pit = 0;
      for (const q of this.cars) { if (q === c || q.P !== P || q.dir !== c.dir) continue; let g; if (c.x) { if (q.x !== c.x) continue; g = (q.d - c.d) * c.dir; } else { if (q.road !== c.road) continue; g = (q.s - c.s) * c.dir; } if (g > 0) { g -= (c.L + q.L) / 2 + 2; want = Math.min(want, Math.max(0, g * 0.9)); } }
      if (c.x) { if (c.x.kind === 'level') { const g = -c.d * c.dir - 9.5 - c.L / 2; if (g > -1 && (this.gates.get(c.x)?.closed || 0)) want = Math.min(want, Math.max(0, g * 0.8)); } c.v += clamp(want - c.v, -7 * dt, 2.4 * dt); c.d += c.v * c.dir * dt; const sd = c.d < 0 ? -1 : 1, max = planAt(P, c.x.s, sd)?.max || 70; const o = P.at(c.x.s + c.dir * 1.65, c.d, this._p ||= {}); if (Math.abs(c.d) > max - 1 || sdf(o.x, o.z) < 10) { this.cars.splice(i, 1); continue; } x = o.x; z = o.z; const h = (d) => crossY(P, c.x, d); y = h(c.d) + 0.02; pit = clamp((h(c.d + c.dir * 1.5) - h(c.d - c.dir * 1.5)) / 3, -0.14, 0.14); yaw = Math.atan2(o.tx * c.dir, -o.tz * c.dir); }
      else { c.v += clamp(want - c.v, -7 * dt, 2.4 * dt); c.s += c.v * c.dir * dt; if (c.s < 2 || c.s > P.len - 2 || !this.okRoad(P, c.s, c.road)) { this.cars.splice(i, 1); continue; } const o = P.at(c.s, c.road - c.dir * 1.7, this._p ||= {}); x = o.x; z = o.z; y = roadY(P, c.s, c.road) + 0.02; pit = 0; yaw = Math.atan2(o.tz * c.dir, o.tx * c.dir); }
      if (Math.hypot(x - cam.x, z - cam.z) > 760) { this.cars.splice(i, 1); continue; } this.put(this.moving[c.k], x, y, z, yaw, c.k === 4 ? 0xffffff : c.col, pit);
    }
    for (const k of this.moving) for (const m of k) { m.visible = m.count > 0; if (m.visible) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
  }
  // ---------------------------------------------------------------- level crossing barriers
  buildGates() {
    for (const P of [PATHS.H]) for (const c of P.CROSS) if (c.kind === 'level') {
      const G = new THREE.Group(), o = P.at(c.s, 0, {}); G.position.set(o.x, o.y, o.z); G.rotation.y = -Math.atan2(o.tz, o.tx); const st = new SolidB(), arms = [], lamps = [];
      for (const sd of [-1, 1]) for (const q of [-1, 1]) { const px = q * 4.3, z = sd * 7.6; st.c(0xe4e6e4); st.box(px - 0.22, 0, z - 0.3, px + 0.22, 1.05, z + 0.3); st.c(0x2c3032); st.cyl(px, 0, z + sd * 0.7, 0.055, 2.9, 0.055, 8); st.c(0x111315); st.box(px - 0.42, 2.15, z + sd * 0.72 - 0.06, px + 0.42, 2.62, z + sd * 0.72 + 0.06); st.c(0xd8302a); st.beam(px - 0.5, 2.7, z + sd * 0.78, px + 0.5, 3.2, z + sd * 0.78, 0.11, 0.03); st.beam(px + 0.5, 2.7, z + sd * 0.8, px - 0.5, 3.2, z + sd * 0.8, 0.11, 0.03);
        const a = new SolidB(); for (let i = 0; i < 9; i++) { a.c(i % 2 ? 0xf2f2ee : 0xd0241e); a.box(-q * (i * 0.47), -0.05, -0.03, -q * (i * 0.47) - q * 0.47, 0.06, 0.03); } const am = new THREE.Mesh(a.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide })); am.material = M.gateArm ||= enhance(am.material, null, 'gatearm'); am.position.set(px, 1.0, z); am.castShadow = true; am.userData.q = q; G.add(am); arms.push(am);
        for (const e of [-1, 1]) { const l = new THREE.Mesh(M.disc ||= new THREE.CircleGeometry(0.11, 16), new THREE.MeshBasicMaterial({ color: 0x200404 })); l.position.set(px + e * 0.22, 2.38, z + sd * 0.79); l.rotation.y = sd > 0 ? 0 : Math.PI; l.userData.e = e; G.add(l); lamps.push(l); } }
      const sm = new THREE.Mesh(st.geometry(), M.matte); sm.castShadow = true; sm.receiveShadow = true; G.add(sm); G.visible = false; this.root.parent ? this.root.parent.add(G) : 0; this.gates.set(c, { G, arms, lamps, a: 0, closed: false, x: o.x, z: o.z, P, s: c.s }); }
  }
  updateGates(dt, cam, trains) {
    this.bell = 0; for (const [c, g] of this.gates) { const d = Math.hypot(g.x - cam.x, g.z - cam.z); g.G.visible = d < 900; if (!g.G.parent) this.root.parent.add(g.G); let near = false; for (const t of trains) { if (t.P.name === 'A' && t.s > JN_S) continue; const a = (g.s - t.s) * t.dir, v = Math.max(7, t.v); if (a < v * 21 + 40 && a > -(t.len + 12) && !(t.stopBefore != null && (t.stopBefore - g.s) * t.dir < 0 && t.v < 1)) near = true; } g.closed = near; if (d > 900) { g.a = near ? 1 : 0; continue; } g.t = near ? (g.t || 0) + dt : 0; g.a = clamp(g.a + (near && g.t > 2.5 ? dt / 4 : near ? 0 : -dt / 4), 0, 1); for (const m of g.arms) m.rotation.z = -m.userData.q * (1 - g.a) * 1.42; const fl = Math.floor(performance.now() / 420) % 2; for (const l of g.lamps) { const on = near && (l.userData.e > 0) === !!fl; l.material.color.setRGB(on ? 9 : 0.1, on ? 0.35 : 0.012, on ? 0.2 : 0.01); } if (near && d < 260) this.bell = Math.max(this.bell, 1 - d / 260); }
  }
}
