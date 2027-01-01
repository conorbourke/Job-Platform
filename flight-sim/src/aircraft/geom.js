// Lofting helpers for aircraft surfaces. Aircraft frame: -Z forward, +Y up, +X right wing. s = metres aft of the nose.
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

export class GB { // tiny geometry builder with vertex colours
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.col = [1, 1, 1]; }
  v(p, u = [0, 0]) { this.p.push(p[0], p[1], p[2]); this.u.push(u[0], u[1]); this.c.push(...this.col); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  grid(rows, closed = false, flip = false, uv = null) { const base = this.p.length / 3, m = rows[0].length; rows.forEach((r, i) => r.forEach((p, j) => this.v(p, uv ? uv(i, j) : [0, 0]))); for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < (closed ? m : m - 1); j++) { const a = base + i * m + j, b = base + i * m + (j + 1) % m, c = a + m, d = b + m; if (flip) this.i.push(a, b, c, b, d, c); else this.i.push(a, c, b, b, c, d); } return this; }
  fan(ring, flip = false) { const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length, a[2] + p[2] / ring.length], [0, 0, 0]); const o = this.v(c), ids = ring.map((p) => this.v(p)); for (let k = 0; k < ids.length; k++) { const a = ids[k], b = ids[(k + 1) % ids.length]; if (flip) this.tri(o, b, a); else this.tri(o, a, b); } return this; }
  box(cx, cy, cz, w, h, d, rx = 0, ry = 0, rz = 0) { const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(cx, cy, cz), V = new THREE.Vector3(); const f = (a, b, c, e) => { const q = [a, b, c, e].map((k) => { V.set(k[0] * w / 2, k[1] * h / 2, k[2] * d / 2).applyMatrix4(M); return this.v([V.x, V.y, V.z]); }); this.quad(...q); }; f([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]); f([1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]); f([1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]); f([-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]); f([-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]); f([-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]); return this; }
  cyl(a, b, r0, r1 = r0, seg = 10, caps = true) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A).normalize(), t = Math.abs(d.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), x = t.clone().cross(d).normalize(), y = d.clone().cross(x); const ring = (c, r) => Array.from({ length: seg }, (_, i) => { const q = i / seg * Math.PI * 2; return [c.x + (x.x * Math.cos(q) + y.x * Math.sin(q)) * r, c.y + (x.y * Math.cos(q) + y.y * Math.sin(q)) * r, c.z + (x.z * Math.cos(q) + y.z * Math.sin(q)) * r]; }); const ra = ring(A, r0), rb = ring(B, r1); this.grid([ra, rb], true, true); if (caps) { if (r0 > .001) this.fan(ra, true); if (r1 > .001) this.fan(rb, false); } return this; }
  color(r, g, b) { const f = (v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); this.col = [f(r), f(g), f(b)]; return this; }
  get empty() { return !this.i.length; }
  build(flat = false) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); if (flat) { const q = g.toNonIndexed(); q.computeVertexNormals(); return q; } g.computeVertexNormals(); return g; }
}

// --- fuselage ------------------------------------------------------------------
const SEC = [[0, .03, -.56, -.62], [.12, .34, -.24, -.93], [.35, .60, .0, -1.14], [.8, .92, .28, -1.38], [1.5, 1.24, .58, -1.60], [2.0, 1.40, .80, -1.72], [2.6, 1.54, 1.22, -1.81], [3.2, 1.66, 1.60, -1.88], [4.0, 1.78, 1.86, -1.95], [5.2, 1.86, 1.98, -2.0], [6.5, 1.88, 2.01, -2.0], [25.5, 1.88, 2.01, -2.0], [27, 1.87, 2.01, -1.84], [30, 1.72, 2.0, -1.16], [33, 1.36, 1.93, -.34], [36, .87, 1.74, .40], [38, .48, 1.52, .78], [39.1, .24, 1.36, .97], [39.47, .10, 1.24, 1.08]];
/** Cross section at s (737 metres) -> half width, centre y, half height */
export function section(s) { s = clamp(s, 0, 39.47); let k = 0; while (k < SEC.length - 2 && SEC[k + 1][0] < s) k++; const A = SEC[Math.max(0, k - 1)], B = SEC[k], C = SEC[k + 1], D = SEC[Math.min(SEC.length - 1, k + 2)], h = C[0] - B[0], t = (s - B[0]) / h; const f = (m) => { const m1 = k === 0 ? (C[m] - B[m]) / h * 1.6 : (C[m] - A[m]) / (C[0] - A[0]), m2 = (D[m] - B[m]) / (D[0] - B[0] || 1), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * B[m] + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * C[m] + (t3 - t2) * h * m2; }; const w = f(1), top = f(2), bot = f(3); return [w, (top + bot) / 2, (top - bot) / 2]; }

// --- wings ---------------------------------------------------------------------
const foil = (c, t) => 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
/** st(x) -> {le, chord, y, t, tw} ; builds a closed surface between span x0..x1 and chord fractions c0..c1 */
export function wingPiece(g, st, x0, x1, c0, c1, o = {}) {
  const ns = o.span || 6, nc = o.chord || 9, rows = [], sgn = o.side || 1, org = o.org || [0, 0, 0];
  for (let i = 0; i <= ns; i++) { const x = lerp(x0, x1, i / ns), S = st(x), ring = []; const P = (c, up) => { const th = foil(c, S.t) * S.chord, cam = .018 * S.chord * Math.sin(Math.PI * c) * (o.camber ?? 1), z = S.le + c * S.chord, y = S.y + cam + (up ? th : -th * .82) - Math.sin(S.tw || 0) * (c - .25) * S.chord; return o.vertical ? [y - S.y, S.y + 0, z] : [x, y, z]; };
    for (let k = 0; k <= nc; k++) { const q = k / nc, c = c0 < .02 ? c0 + (c1 - c0) * q * q : lerp(c0, c1, q); ring.push(P(c, true)); }
    for (let k = nc; k >= 0; k--) { const q = k / nc, c = c0 < .02 ? c0 + (c1 - c0) * q * q : lerp(c0, c1, q); if (k === 0 && c0 < .005) continue; ring.push(P(c, false)); }
    { const up = nc; ring.splice(up, 2, ring[up], ring[up], ring[up + 1], ring[up + 1]); if (c0 >= .005) { ring.unshift(ring[0]); ring.push(ring[ring.length - 1]); } }
    rows.push(ring.map((p) => [(p[0]) * (o.vertical ? 1 : sgn) - org[0], p[1] - org[1], p[2] - org[2]])); }
  const flip = o.vertical ? true : sgn < 0; g.grid(rows, true, !flip, o.uv ? (i, j) => o.uv(rows[i][j]) : null);
  if (o.open) { const m = rows[0].length, nV = m * rows.length, base = g.p.length / 3 - nV, a = o.open === 'aft' ? nc + (c0 >= .005 ? 1 : 0) + 1 : m - 1, b = (a + 1) % m; const keep = []; for (let q = 0; q < g.i.length; q += 3) { const t = [g.i[q], g.i[q + 1], g.i[q + 2]]; if (t[0] >= base && t.every((v) => { const j = (v - base) % m; return j === a || j === b; })) continue; keep.push(...t); } g.i = keep; } // no face where another surface butts up against this one
  g.fan(rows[0], !flip); g.fan(rows[rows.length - 1], flip); return g;
}
