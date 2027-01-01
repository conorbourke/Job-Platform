// Mesh builder: accumulates lots of small procedural shapes into one array-textured draw call.
import * as THREE from 'three';
import { TEX, TILE, CUT, CUTTILE } from './textures.js';

const hexCache = new Map();
export function hex(c) {
  if (typeof c !== 'number') return c;
  let v = hexCache.get(c);
  if (!v) hexCache.set(c, (v = [(c >> 16) & 255, (c >> 8) & 255, c & 255]));
  return v;
}

export class MB {
  constructor(ox = 0, oy = 0, oz = 0, cut = false) {
    this.ox = ox; this.oy = oy; this.oz = oz; this.cut = cut;
    this.nv = 0; this.ni = 0; this.capV = 2048; this.capI = 4096;
    this.P = new Float32Array(this.capV * 3); this.N = new Int8Array(this.capV * 4); this.T = new Float32Array(this.capV * 2);
    this.C = new Uint8Array(this.capV * 4); this.D = new Uint8Array(this.capV * 4); this.I = new Uint32Array(this.capI);
    this.px = this.py = this.pz = 0; this.rx = 1; this.rz = 0; this.stack = [];
    this.layer = 0; this.tw = 1; this.th = 1; this.r = this.g = this.b = 255; this.ta = 255;
    this.ao0 = this.ao1 = 255; this.gl0 = this.gl1 = 0; this.seed = 0;
  }
  grow() {
    this.capV *= 2;
    const g = (a, k, T) => { const n = new T(this.capV * k); n.set(a); return n; };
    this.P = g(this.P, 3, Float32Array); this.N = g(this.N, 4, Int8Array); this.T = g(this.T, 2, Float32Array); this.C = g(this.C, 4, Uint8Array); this.D = g(this.D, 4, Uint8Array);
  }
  /** Local frame: x axis = (rx, rz), y up, z axis = (-rz, rx). With a track tangent as x, z points to +d. */
  frame(px, py, pz, rx = 1, rz = 0) { this.px = px; this.py = py; this.pz = pz; this.rx = rx; this.rz = rz; return this; }
  push() { this.stack.push([this.px, this.py, this.pz, this.rx, this.rz]); return this; }
  pop() { [this.px, this.py, this.pz, this.rx, this.rz] = this.stack.pop(); return this; }
  /** Move & rotate (yaw) the local frame. */
  sub(x, y, z, yaw = 0) {
    const { rx, rz } = this;
    this.px += x * rx - z * rz; this.pz += x * rz + z * rx; this.py += y;
    if (yaw) { const c = Math.cos(yaw), s = Math.sin(yaw); this.rx = rx * c - rz * s; this.rz = rz * c + rx * s; }
    return this;
  }
  m(layer, col = 0xffffff, glow = 0, ao = 1) {
    if (this.cut) { this.layer = CUT[layer]; [this.tw, this.th] = CUTTILE[this.layer]; } else { this.layer = TEX[layer]; [this.tw, this.th] = TILE[this.layer]; }
    const c = hex(col); this.r = c[0]; this.g = c[1]; this.b = c[2];
    this.gl0 = this.gl1 = glow * 255; this.ao0 = this.ao1 = ao * 255; return this;
  }
  tint(col) { const c = hex(col); this.r = c[0]; this.g = c[1]; this.b = c[2]; return this; }
  ao(a, b = a) { this.ao0 = a * 255; this.ao1 = b * 255; return this; }
  glow(a, b = a) { this.gl0 = a * 255; this.gl1 = b * 255; return this; }

  v(x, y, z, nx, ny, nz, u, w, hi = 0) {
    if (this.nv >= this.capV) this.grow();
    const i = this.nv++, { rx, rz } = this;
    this.P[i * 3] = this.px - this.ox + x * rx - z * rz; this.P[i * 3 + 1] = this.py - this.oy + y; this.P[i * 3 + 2] = this.pz - this.oz + x * rz + z * rx;
    const l = 127 / (Math.hypot(nx, ny, nz) || 1);
    this.N[i * 4] = (nx * rx - nz * rz) * l; this.N[i * 4 + 1] = ny * l; this.N[i * 4 + 2] = (nx * rz + nz * rx) * l;
    this.T[i * 2] = u; this.T[i * 2 + 1] = w;
    const k = i * 4; this.C[k] = this.r; this.C[k + 1] = this.g; this.C[k + 2] = this.b; this.C[k + 3] = this.ta;
    this.D[k] = this.layer; this.D[k + 1] = hi ? this.gl1 : this.gl0; this.D[k + 2] = hi ? this.ao1 : this.ao0; this.D[k + 3] = this.seed;
    return i;
  }
  tri(a, b, c) {
    if (this.ni + 3 > this.capI) { this.capI *= 2; const n = new Uint32Array(this.capI); n.set(this.I); this.I = n; }
    this.I[this.ni++] = a; this.I[this.ni++] = b; this.I[this.ni++] = c;
  }
  /** a,b,c,d counter-clockwise (bottom-left, bottom-right, top-right, top-left). */
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const e1x = cx - ax, e1y = cy - ay, e1z = cz - az, e2x = dx - bx, e2y = dy - by, e2z = dz - bz;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const a = this.v(ax, ay, az, nx, ny, nz, u0, v0, 0), b = this.v(bx, by, bz, nx, ny, nz, u1, v0, 0), c = this.v(cx, cy, cz, nx, ny, nz, u1, v1, 1), d = this.v(dx, dy, dz, nx, ny, nz, u0, v1, 1);
    this.tri(a, b, c); this.tri(a, c, d);
  }
  tri3(ax, ay, az, bx, by, bz, cx, cy, cz, ua, va, ub, vb, uc, vc) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    this.tri(this.v(ax, ay, az, nx, ny, nz, ua, va), this.v(bx, by, bz, nx, ny, nz, ub, vb), this.v(cx, cy, cz, nx, ny, nz, uc, vc, 1));
  }
  /** Vertical wall; (x0,z0)->(x1,z1) is left->right as seen from the front. */
  wall(x0, z0, x1, z1, y0, y1, uo = 0) {
    const w = Math.hypot(x1 - x0, z1 - z0);
    this.quad(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0, uo / this.tw, y0 / this.th, (uo + w) / this.tw, y1 / this.th);
  }
  facade(x0, z0, x1, z1, y0, y1, nu, nv) { this.quad(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0, 0, 0, nu, nv); }
  /** horizontal surface facing up */
  top(x0, z0, x1, z1, y, uo = 0, vo = 0) {
    this.quad(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0, (x0 + uo) / this.tw, (vo - z1) / this.th, (x1 + uo) / this.tw, (vo - z0) / this.th);
  }
  under(x0, z0, x1, z1, y) { this.quad(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1, x0 / this.tw, z0 / this.th, x1 / this.tw, z1 / this.th); }
  box(x0, y0, z0, x1, y1, z1, f = 0b111111) {
    if (f & 1) this.wall(x0, z1, x1, z1, y0, y1); // +z
    if (f & 2) this.wall(x1, z0, x0, z0, y0, y1); // -z
    if (f & 4) this.wall(x1, z1, x1, z0, y0, y1); // +x
    if (f & 8) this.wall(x0, z0, x0, z1, y0, y1); // -x
    if (f & 16) this.top(x0, z0, x1, z1, y1);
    if (f & 32) this.under(x0, z0, x1, z1, y0);
  }
  /** pitched roof, ridge along local x. */
  gable(x0, z0, x1, z1, y, h, over = 0.3, gableLayer = null, gableCol = 0xffffff) {
    const zm = (z0 + z1) / 2, half = (z1 - z0) / 2, k = h / half, sl = Math.hypot(half + over, (half + over) * k), yo = y - over * k;
    const U0 = (x0 - over) / this.tw, U1 = (x1 + over) / this.tw, V1 = sl / this.th;
    this.quad(x0 - over, yo, z1 + over, x1 + over, yo, z1 + over, x1 + over, y + h, zm, x0 - over, y + h, zm, U0, 0, U1, V1);
    this.quad(x1 + over, yo, z0 - over, x0 - over, yo, z0 - over, x0 - over, y + h, zm, x1 + over, y + h, zm, U0, 0, U1, V1);
    if (gableLayer) {
      const s = [this.layer, this.tw, this.th, this.r, this.g, this.b]; this.m(gableLayer, gableCol, 0, 1);
      const w = z1 - z0, a = w / this.tw, b = (y + h) / this.th, c = y / this.th;
      this.tri3(x1, y, z1, x1, y, z0, x1, y + h, zm, 0, c, a, c, a / 2, b); this.tri3(x0, y, z0, x0, y, z1, x0, y + h, zm, 0, c, a, c, a / 2, b);
      [this.layer, this.tw, this.th, this.r, this.g, this.b] = s;
    }
  }
  hip(x0, z0, x1, z1, y, h, over = 0.4) {
    x0 -= over; x1 += over; z0 -= over; z1 += over; y -= over * 0.5;
    const zm = (z0 + z1) / 2, half = (z1 - z0) / 2, in_ = Math.min(half, (x1 - x0) / 2), r0 = x0 + in_, r1 = x1 - in_, sl = Math.hypot(half, h) / this.th, w = (x1 - x0) / this.tw, t = y + h;
    this.quad(x0, y, z1, x1, y, z1, r1, t, zm, r0, t, zm, 0, 0, w, sl); this.fixHip(in_ / this.tw, w - in_ / this.tw);
    this.quad(x1, y, z0, x0, y, z0, r0, t, zm, r1, t, zm, 0, 0, w, sl); this.fixHip(in_ / this.tw, w - in_ / this.tw);
    const sw = (z1 - z0) / this.tw, s2 = Math.hypot(in_, h) / this.th;
    this.tri3(x1, y, z1, x1, y, z0, r1, t, zm, 0, 0, sw, 0, sw / 2, s2); this.tri3(x0, y, z0, x0, y, z1, r0, t, zm, 0, 0, sw, 0, sw / 2, s2);
  }
  fixHip(a, b) { const i = (this.nv - 2) * 2; this.T[i] = b; this.T[i + 2] = a; }
  cyl(x, y0, z, r0, y1, r1 = r0, seg = 8, cap = true) {
    const c = 2 * Math.PI * Math.max(r0, r1), k = Math.max(1, Math.round(c / this.tw)), base = this.nv, ny = (r0 - r1) / (y1 - y0 || 1);
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.2831853, cs = Math.cos(a), sn = Math.sin(a); this.v(x + cs * r0, y0, z + sn * r0, cs, ny, sn, (i / seg) * k, y0 / this.th, 0); this.v(x + cs * r1, y1, z + sn * r1, cs, ny, sn, (i / seg) * k, y1 / this.th, 1); }
    for (let i = 0; i < seg; i++) { const a = base + i * 2; this.tri(a, a + 1, a + 2); this.tri(a + 1, a + 3, a + 2); }
    if (cap && r1 > 0.001) { const o = this.v(x, y1, z, 0, 1, 0, 0, 0, 1), b = this.nv; for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.2831853; this.v(x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1, 0, 1, 0, Math.cos(a) * r1 / this.tw, Math.sin(a) * r1 / this.th, 1); } for (let i = 0; i < seg; i++) this.tri(o, b + i + 1, b + i); }
  }
  /** box-section beam between two local points */
  beam(ax, ay, az, bx, by, bz, w, h = w) {
    let dx = bx - ax, dy = by - ay, dz = bz - az; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    let sx = -dz, sy = 0, sz = dx; let l = Math.hypot(sx, sz); if (l < 1e-4) { sx = 1; sz = 0; l = 1; } sx /= l; sz /= l;
    const ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx, W = w / 2, H = h / 2;
    const p = (q, a, b) => { const o = q ? [bx, by, bz] : [ax, ay, az]; return [o[0] + sx * a * W - ux * b * H, o[1] + sy * a * W - uy * b * H, o[2] + sz * a * W - uz * b * H]; };
    const F = [[[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]], [[-1, -1], [1, -1]]], u = L / this.tw, v = w / this.th;
    for (const [q, r] of F) { const a = p(0, ...q), b = p(1, ...q), c = p(1, ...r), d = p(0, ...r); this.quad(...a, ...b, ...c, ...d, 0, 0, u, v); }
    this.quad(...p(1, 1, -1), ...p(1, -1, -1), ...p(1, -1, 1), ...p(1, 1, 1), 0, 0, v, v); this.quad(...p(0, -1, -1), ...p(0, 1, -1), ...p(0, 1, 1), ...p(0, -1, 1), 0, 0, v, v);
  }
  ball(x, y, z, r, seg = 8, rings = 5, sy = 1) {
    const base = this.nv;
    for (let j = 0; j <= rings; j++) { const p = (j / rings) * Math.PI, yy = Math.cos(p), q = Math.sin(p); for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.2831853; this.v(x + Math.cos(a) * q * r, y + yy * r * sy, z + Math.sin(a) * q * r, Math.cos(a) * q, yy / sy, Math.sin(a) * q, (i / seg) * 2, j / rings, yy > 0 ? 1 : 0); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + seg + 1; if (j > 0) this.tri(a, a + 1, b); if (j < rings - 1) this.tri(a + 1, b + 1, b); }
  }
  /** Vertical two-sided card, used for cut-outs. Base centre at (x,y,z). */
  card(x, y, z, w, h, yaw, nu = 1, sway = 0, up = 0.4) {
    const c = (Math.cos(yaw) * w) / 2, s = (Math.sin(yaw) * w) / 2, nx = -Math.sin(yaw) * (1 - up), nz = Math.cos(yaw) * (1 - up), sd = this.seed;
    this.seed = 0; const a = this.v(x - c, y, z - s, nx, up, nz, 0, 0), b = this.v(x + c, y, z + s, nx, up, nz, nu, 0); this.seed = sway;
    const d = this.v(x + c, y + h, z + s, nx, up, nz, nu, 1, 1), e = this.v(x - c, y + h, z - s, nx, up, nz, 0, 1, 1); this.seed = sd; this.tri(a, b, d); this.tri(a, d, e);
  }
  empty() { return this.ni === 0; }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.nv;
    g.setAttribute('position', new THREE.BufferAttribute(this.P.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.N.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.T.slice(0, n * 2), 2)); g.setAttribute('aTint', new THREE.BufferAttribute(this.C.slice(0, n * 4), 4, true)); g.setAttribute('aData', new THREE.BufferAttribute(this.D.slice(0, n * 4), 4, false));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.I.subarray(0, this.ni)) : this.I.slice(0, this.ni), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  mesh(mat, shadow = true) { const m = new THREE.Mesh(this.geometry(), mat); m.castShadow = shadow; m.receiveShadow = true; m.position.set(this.ox, this.oy, this.oz); m.updateMatrixWorld(); m.matrixAutoUpdate = false; return m; }
}

/** Simple vertex-colour builder for trains / cab: solid colour shapes split across a few materials. */
export class SolidB extends MB {
  constructor() { super(0, 0, 0); this.tw = this.th = 1; }
  c(col) { const c = hex(col); this.r = c[0]; this.g = c[1]; this.b = c[2]; return this; }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.nv;
    g.setAttribute('position', new THREE.BufferAttribute(this.P.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.N.slice(0, n * 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(this.T.slice(0, n * 2), 2));
    const C = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) C[i * 3 + k] = Math.pow(this.C[i * 4 + k] / 255, 2.2);
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(this.I.slice(0, this.ni), 1)); g.computeBoundingSphere(); return g;
  }
}

/** Batches overhead wires as instanced screen-space ribbons. */
export class Wires {
  constructor(ox, oy, oz) { this.o = [ox, oy, oz]; this.a = []; this.b = []; this.w = []; }
  add(ax, ay, az, bx, by, bz, w) { const o = this.o; this.a.push(ax - o[0], ay - o[1], az - o[2]); this.b.push(bx - o[0], by - o[1], bz - o[2]); this.w.push(w); }
  mesh(mat) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(this.a), 3)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(this.b), 3)); g.setAttribute('iW', new THREE.InstancedBufferAttribute(new Float32Array(this.w), 1));
    g.instanceCount = this.w.length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 320);
    const m = new THREE.Mesh(g, mat); m.position.set(...this.o); m.renderOrder = 5; m.updateMatrixWorld(); m.matrixAutoUpdate = false; return m;
  }
}

/** Additive glow cards (lamps, light pools). */
export class Glows {
  constructor(ox, oy, oz) { this.o = [ox, oy, oz]; this.p = []; this.u = []; this.c = []; this.i = []; }
  push4(pts, col, a) { const n = this.p.length / 3, o = this.o; for (const q of pts) this.p.push(q[0] - o[0], q[1] - o[1], q[2] - o[2]); this.u.push(0, 0, 1, 0, 1, 1, 0, 1); for (let k = 0; k < 4; k++) this.c.push(col[0], col[1], col[2], a); this.i.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  pool(x, y, z, r, col, a) { this.push4([[x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r], [x - r, y, z - r]], col, a); }
  halo(x, y, z, r, col, a) { this.push4([[x - r, y - r, z], [x + r, y - r, z], [x + r, y + r, z], [x - r, y + r, z]], col, a); this.push4([[x, y - r, z - r], [x, y - r, z + r], [x, y + r, z + r], [x, y + r, z - r]], col, a); }
  mesh(mat) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 4)); g.setIndex(this.i); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.position.set(...this.o); m.renderOrder = 6; m.updateMatrixWorld(); m.matrixAutoUpdate = false; return m;
  }
}
