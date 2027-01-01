// Corridor cross-sections (cuttings, embankments, sea walls, viaducts, tunnel) and the streamed world terrain.
import * as THREE from 'three';
import { clamp, clamp01, lerp, smooth, fbm2, noise2 } from './util.js';
import { PATHS, JN_S, WB, sdf, baseHeight, nearest, ll, tidalFlat, DSTEP } from './geo.js';
import { M } from './materials.js';

export const PLAT_LEN = 138, PLAT_HALF = PLAT_LEN / 2, PLAT_IN = 3.54, PLAT_OUT = 8.2, TRACK_D = 2.0;
export const CORR = 38;

// ---- per-sample helper arrays
for (const P of Object.values(PATHS)) {
  const n = P.n;
  P.ST = new Float32Array(n); // 0..1 platform presence
  for (const st of P.stations) {
    const a = Math.floor((st.s - PLAT_HALF - 30) / DSTEP), b = Math.ceil((st.s + PLAT_HALF + 30) / DSTEP);
    for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) P.ST[i] = Math.max(P.ST[i], 1 - smooth(PLAT_HALF + 3, PLAT_HALF + 26, Math.abs(i * DSTEP - st.s)));
  }
  P.SEAL = new Float32Array(n); P.SEAR = new Float32Array(n);
  const isSea = (t) => (t === 'sea' || t === 'seaemb' || t === 'bridge' ? 1 : 0);
  for (let i = 0; i < n; i++) { const z = P.zones[P.ZI[i]]; P.SEAL[i] = isSea(z.L[0]); P.SEAR[i] = isSea(z.R[0]); }
  for (const A of [P.SEAL, P.SEAR]) { const c = A.slice(); for (let i = 0; i < n; i++) { let s = 0, k = 0; for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) { s += c[j]; k++; } A[i] = s / k; } }
  // lateral limit so the two corridors never overlap after the junction
  P.LIML = new Float32Array(n).fill(CORR); P.LIMR = new Float32Array(n).fill(CORR);
}
{
  const H = PATHS.H, A = PATHS.A;
  for (const [P, Q] of [[H, A], [A, H]]) {
    for (let i = Math.floor(JN_S / DSTEP); i < Math.min(P.n, Math.floor(JN_S / DSTEP) + 260); i++) {
      let best = 1e9, bd = 0;
      for (let j = Math.max(0, i - 60); j < Math.min(Q.n, i + 60); j++) { const dx = Q.X[j] - P.X[i], dz = Q.Z[j] - P.Z[i], q = dx * dx + dz * dz; if (q < best) { best = q; bd = dx * -P.TZ[i] + dz * P.TX[i]; } }
      const lim = Math.min(CORR, Math.sqrt(best) / 2);
      if (bd < 0) P.LIML[i] = lim; else P.LIMR[i] = lim;
    }
  }
}

const samp = (A, s) => { const f = clamp(s / DSTEP, 0, A.length - 1.001), i = f | 0, t = f - i; return A[i] * (1 - t) + A[i + 1] * t; };
const _o = {};
/** Ground height outside the formation for track coordinates, before the corridor profile. */
function outerH(P, s, d, base) {
  const ad = Math.abs(d), g = d < 0 ? P.groundL(s) : P.groundR(s), sea = samp(d < 0 ? P.SEAL : P.SEAR, s);
  const t = lerp(smooth(CORR, 200, ad), smooth(12, 30, ad), sea);
  return lerp(g, base, t);
}
export function wallDist(P, s) { return 6.6 + 2.15 * samp(P.ST, s); }

const NP = 11;
export const PROFILE_POINTS = NP;
/** Fills D (lateral distance), H (height) for one side. Returns zone side info. */
export function crossSection(P, s, side, D, H) {
  const z = P.zoneAt(s), info = side < 0 ? z.L : z.R, type = info[0], e = P.elev(s), g = side < 0 ? P.groundL(s) : P.groundR(s);
  const w = wallDist(P, s), c = e - 0.78;
  D[0] = 0; H[0] = e - 0.22; D[1] = 3.65; H[1] = e - 0.22; D[2] = 4.6; H[2] = e - 0.74; D[3] = w; H[3] = c;
  const set = (i, d, h) => { D[i] = d; H[i] = h; };
  const bAt = (d) => { P.at(s, d * side, _o); return baseHeight(_o.x, _o.z); };
  const rest = (i0, d0, h) => { for (let i = i0; i < NP; i++) set(i, lerp(d0, CORR, (i - i0 + 1) / (NP - i0)), h); };
  if (type === 'cut' || type === 'emb') {
    const hh = g - c, run = Math.max(1, Math.abs(hh) * 1.65);
    set(4, w + run * 0.25, c + hh * 0.17); set(5, w + run * 0.55, c + hh * 0.52); set(6, w + run * 0.82, c + hh * 0.86); set(7, w + run, g); rest(8, w + run, g);
  } else if (type === 'wall') {
    set(4, w + 0.02, g); set(5, w + 0.5, g); set(6, w + 3, g); set(7, w + 7, g); rest(8, w + 7, g);
  } else if (type === 'rock' || type === 'tunnel') {
    const hh = g - c, n = (k) => (noise2(s * 0.11 + k * 7, k * 3.1 + side * 5) - 0.5) * 2.2;
    set(4, w + 0.05 * hh + 0.2, c + hh * 0.28); set(5, w + 0.12 * hh + 0.5 + n(1) * 0.5, c + hh * 0.56); set(6, w + 0.24 * hh + n(2) * 0.6, c + hh * 0.84); set(7, w + 0.42 * hh + 1, g); rest(8, w + 0.42 * hh + 1, g);
  } else if (type === 'sea') {
    const b0 = bAt(w + 2), lo = Math.min(1.4, Math.max(b0, -0.4));
    set(4, w + 1.35, c + 0.02); set(5, w + 1.6, lo + 0.6); set(6, w + 4.2, lo - 0.1); set(7, w + 7.5, Math.min(lo - 0.6, bAt(w + 7.5))); for (let i = 8; i < NP; i++) { const d = lerp(w + 7.5, CORR, (i - 7) / (NP - 8)); set(i, d, bAt(d)); }
  } else if (type === 'seaemb') {
    const b1 = bAt(24), hh = b1 - c, run = Math.max(2, Math.abs(hh) * 1.25), n = (k) => (noise2(s * 0.09 + k * 9, k * 2.7) - 0.5) * 1.6;
    set(4, w + 1.5, c); set(5, w + 1.5 + run * 0.3, c + hh * 0.24 + n(1) * 0.3); set(6, w + 1.5 + run * 0.65, c + hh * 0.66 + n(2) * 0.4); set(7, w + 1.5 + run, bAt(w + 1.5 + run)); for (let i = 8; i < NP; i++) { const d = lerp(w + 1.5 + run, CORR, (i - 7) / (NP - 8)); set(i, d, bAt(d)); }
  } else if (type === 'via') {
    H[0] = H[1] = H[2] = H[3] = g; for (let i = 4; i < NP; i++) set(i, lerp(w, CORR, (i - 3) / (NP - 4)), g);
  } else if (type === 'bridge') {
    for (let i = 4; i < NP; i++) D[i] = lerp(w, CORR, (i - 3) / (NP - 4));
    for (let i = 0; i < NP; i++) H[i] = bAt(D[i]);
  } else { // grade
    set(4, w + 1.1, g); set(5, w + 3, g); set(6, w + 6, g); set(7, w + 10, g); rest(8, w + 10, g);
  }
  return info;
}
const _D = new Float64Array(NP), _H = new Float64Array(NP);
/** Ground height in track coordinates (profile inside the corridor, blended terrain outside). */
export function groundAt(P, s, d) {
  const ad = Math.abs(d);
  if (ad < CORR) {
    crossSection(P, s, d < 0 ? -1 : 1, _D, _H);
    for (let i = 1; i < NP; i++) if (ad <= _D[i] || i === NP - 1) return lerp(_H[i - 1], _H[i], clamp01((ad - _D[i - 1]) / (_D[i] - _D[i - 1] + 1e-6)));
  }
  P.at(s, d, _o);
  const x = _o.x, z = _o.z;
  return worldH(P, s, d, x, z);
}
function worldH(P, s, d, x, z) {
  const b = baseHeight(x, z), h = outerH(P, s, d, b), sd = sdf(x, z);
  return sd < 6 ? lerp(Math.min(b, h), h, smooth(0, 6, sd)) : h;
}
export function heightAt(x, z, n = nearest(x, z)) {
  if (!n || n.dist > 205) return baseHeight(x, z);
  if (Math.abs(n.d) < CORR && n.dist < Math.abs(n.d) + 3) return groundAt(n.path, n.s, n.d);
  return worldH(n.path, n.s, n.d, x, z);
}

// ------------------------------------------------------------------ land use far from the line
const [CX, CZ] = ll(53.3470, -6.2600), [SAX, SAZ] = ll(53.3702, -6.1745), [BRX, BRZ] = ll(53.2015, -6.1120), [APX, APZ] = ll(53.4262, -6.2400);
export function landuse(x, z, n = nearest(x, z)) {
  if (n && n.dist < 260) { const zn = n.path.zoneAt(n.s), lu = (n.d < 0 ? zn.L : zn.R)[2]; if (lu !== 'sea' && lu !== 'none') return lu; }
  const rc = Math.hypot(x - CX, z - CZ);
  if (rc < 1500) return 'city';
  if (rc < 2500) return 'terrace';
  const lat = 53.347 - z / 111250, lon = -6.2 + x / 66526;
  if (Math.hypot(x - APX, z - APZ) < 1900) return 'airport';
  if (lon > -6.226 && lon < -6.18 && lat > 53.337 && lat < 53.358) return 'industrial';
  if (Math.hypot(x - SAX, z - SAZ) < 620) return 'park';
  const h = baseHeight(x, z);
  if (h > 120) return 'hill';
  if (h > 62 && lat < 53.30 && lon > -6.13) return 'wood';
  if (lon > -6.10 && lat > 53.36 && h > 45) return 'hill';
  if (Math.hypot(x - BRX, z - BRZ) < 1500) return 'suburb';
  if (lat > 53.408 || lat < 53.226 || (lat > 53.398 && lon < -6.19)) return 'fields';
  if (lat < 53.245 && lon < -6.135) return 'fields';
  return 'suburb';
}
const LU_SPLAT = { // grass, farm, sand, rock (rest = paved)
  city: [0, 0, 0, 0], docks: [0.02, 0, 0, 0], town: [0.4, 0, 0, 0], terrace: [0.5, 0, 0, 0], industrial: [0.3, 0, 0, 0], harbour: [0.8, 0, 0, 0], stadium: [0.9, 0, 0, 0], airport: [1, 0, 0, 0],
  suburb: [0.85, 0, 0, 0], victorian: [0.85, 0, 0, 0], villas: [0.95, 0, 0, 0], modern: [0.6, 0, 0, 0], prom: [0.6, 0, 0, 0], fields: [0.1, 0.9, 0, 0], golf: [1, 0, 0, 0], park: [1, 0, 0, 0], marsh: [1, 0, 0, 0], wood: [0.95, 0, 0, 0.05], hill: [0.55, 0.35, 0, 0.1], sea: [1, 0, 0, 0], none: [0.5, 0, 0, 0.2],
};

// ------------------------------------------------------------------ tiles
const RES = 32, TOP = 3200;
function buildTile(list, acc) {
  // merges several square patches into one geometry. list = [[x0,z0,size],...]; acc.o = origin
  const n1 = RES + 3, vTot = list.length * ((RES + 1) * (RES + 1) + 4 * (RES + 1)), iTot = list.length * (RES * RES * 6 + 4 * RES * 6);
  const P = new Float32Array(vTot * 3), N = new Int8Array(vTot * 4), S = new Uint8Array(vTot * 4), L = new Float32Array(vTot), I = vTot > 65535 ? new Uint32Array(iTot) : new Uint16Array(iTot);
  let vi = 0, ii = 0;
  return { *run() {
    for (const [x0, z0, size] of list) {
      const c = size / RES, H = new Float32Array(n1 * n1), La = new Float32Array(n1 * n1), NR = new Array(n1 * n1);
      for (let j = 0; j < n1; j++) {
        for (let i = 0; i < n1; i++) { const x = x0 + (i - 1) * c, z = z0 + (j - 1) * c, nn = nearest(x, z), o = j * n1 + i; NR[o] = nn; H[o] = heightAt(x, z, nn); La[o] = nn && nn.dist < Math.abs(nn.d) + 4 && nn.s < nn.path.len - 1.5 ? Math.abs(nn.d) : 999; }
        if (j % 6 === 5) yield;
      }
      const base = vi;
      for (let j = 0; j <= RES; j++) for (let i = 0; i <= RES; i++) {
        const o = (j + 1) * n1 + i + 1, x = x0 + i * c, z = z0 + j * c, h = H[o];
        let nx = H[o - 1] - H[o + 1], nz = H[o - n1] - H[o + n1], ny = 2 * c; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        P[vi * 3] = x - acc.o[0]; P[vi * 3 + 1] = h; P[vi * 3 + 2] = z - acc.o[1]; N[vi * 4] = nx * 127; N[vi * 4 + 1] = ny * 127; N[vi * 4 + 2] = nz * 127;
        const sd = sdf(x, z), lu = landuse(x, z, NR[o]); let w = LU_SPLAT[lu] || LU_SPLAT.suburb, [a, b, s, r] = w;
        const hard = lu === 'city' || lu === 'docks' || lu === 'industrial' || lu === 'terrace';
        if (!hard && sd < 30 && h < 4) { const k = smooth(30, 12, sd); a *= 1 - k; b *= 1 - k; r *= 1 - k; s = lerp(s, 1, k); }
        if (sd < 2) { const k = tidalFlat(x, z) > 0.25 ? 0 : 0.35; a = b = 0; s = 1 - k; r = k; }
        const st = smooth(0.84, 0.66, ny) * (h > 1 ? 1 : 0.4); if (st > 0 && c < 60) { a *= 1 - st; b *= 1 - st; s *= 1 - st; r = lerp(r, 1, st); }
        if (c >= 60 && h > 200) { const k = clamp01((h - 200) / 260) * 0.5; a *= 1 - k; b *= 1 - k; r += k; }
        S[vi * 4] = a * 255; S[vi * 4 + 1] = b * 255; S[vi * 4 + 2] = s * 255; S[vi * 4 + 3] = r * 255; L[vi] = La[o]; vi++;
      }
      yield;
      const w = RES + 1;
      for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) { const a = base + j * w + i; I[ii++] = a; I[ii++] = a + w; I[ii++] = a + 1; I[ii++] = a + 1; I[ii++] = a + w; I[ii++] = a + w + 1; }
      const drop = Math.min(30, c * 0.6 + 1.2);
      const edge = (f, flip) => { const b = vi; for (let k = 0; k <= RES; k++) { const s = base + f(k); for (let q = 0; q < 3; q++) P[vi * 3 + q] = P[s * 3 + q]; P[vi * 3 + 1] -= drop; for (let q = 0; q < 4; q++) { N[vi * 4 + q] = N[s * 4 + q]; S[vi * 4 + q] = S[s * 4 + q]; } L[vi] = L[s]; vi++; } for (let k = 0; k < RES; k++) { const s0 = base + f(k), s1 = base + f(k + 1), t0 = b + k, t1 = b + k + 1; if (flip) { I[ii++] = s0; I[ii++] = t0; I[ii++] = s1; I[ii++] = s1; I[ii++] = t0; I[ii++] = t1; } else { I[ii++] = s0; I[ii++] = s1; I[ii++] = t0; I[ii++] = s1; I[ii++] = t1; I[ii++] = t0; } } };
      edge((k) => k, false); edge((k) => RES * w + k, true); edge((k) => k * w, true); edge((k) => k * w + RES, false);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aSplat', new THREE.BufferAttribute(S, 4, true)); g.setAttribute('aLat', new THREE.BufferAttribute(L, 1)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere();
    return g;
  } };
}
function trackDist(x0, z0, size) {
  // conservative distance from a tile to the line, using sparse samples
  let best = 1e18; const cx = x0 + size / 2, cz = z0 + size / 2;
  for (const [P, a] of [[PATHS.H, 0], [PATHS.A, Math.floor(JN_S / DSTEP)]]) for (let i = a; i < P.n; i += 16) { const dx = Math.max(0, Math.abs(P.X[i] - cx) - size / 2), dz = Math.max(0, Math.abs(P.Z[i] - cz) - size / 2), q = dx * dx + dz * dz; if (q < best) best = q; }
  return Math.sqrt(best);
}
function leaves(x0, z0, size, out) {
  const d = trackDist(x0, z0, size);
  if (size > 200 && ((size === 800 && d < 1000) || (size === 400 && d < 130))) { const h = size / 2; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) leaves(x0 + a * h, z0 + b * h, h, out); } else out.push([x0, z0, size]);
  return out;
}

export class Terrain {
  constructor(scene) { this.scene = scene; this.group = new THREE.Group(); scene.add(this.group); this.nodes = []; this.job = null; }
  mesh(g, o) { const m = new THREE.Mesh(g, M.terrain); m.position.set(o[0], 0, o[1]); m.receiveShadow = true; m.castShadow = false; m.updateMatrixWorld(); m.matrixAutoUpdate = false; this.group.add(m); return m; }
  /** Coarse tiles for the whole world; detail is streamed later. */
  async init(tick) {
    const coarse = [], X0 = Math.floor(WB.x0 / TOP) * TOP - TOP, Z0 = Math.floor(WB.z0 / TOP) * TOP;
    const rec = (x, z, size) => { const d = trackDist(x, z, size); if ((size === 3200 && d < 2800) || (size === 1600 && d < 900)) { const h = size / 2; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) rec(x + a * h, z + b * h, h); } else coarse.push([x, z, size, d]); };
    for (let z = Z0; z < WB.z1 + TOP; z += TOP) for (let x = X0; x < WB.x1; x += TOP) rec(x, z, TOP);
    let k = 0;
    for (const [x, z, size, d] of coarse) {
      // skip pure open-sea tiles
      let land = false; for (let b = 0; b <= 4 && !land; b++) for (let a = 0; a <= 4; a++) if (sdf(x + (a * size) / 4, z + (b * size) / 4) > -260) { land = true; break; }
      k++;
      if (!land) continue;
      const o = [x + size / 2, z + size / 2], it = buildTile([[x, z, size]], { o }).run(); let r; do r = it.next(); while (!r.done);
      this.nodes.push({ o, size, d, x, z, mesh: this.mesh(r.value, o), fine: null });
      if (k % 12 === 0) await tick(k / coarse.length);
    }
  }
  /** Stream fine tiles around the camera. Returns a generator job when there is work. */
  next(cx, cz, radius) {
    let best = null, bd = radius;
    for (const n of this.nodes) {
      if (n.size !== 800) continue;
      const dist = Math.hypot(Math.max(0, Math.abs(n.o[0] - cx) - 400), Math.max(0, Math.abs(n.o[1] - cz) - 400));
      if (n.fine && dist > radius + 700) { this.group.remove(n.fine); n.fine.geometry.dispose(); n.fine = null; n.mesh.visible = true; }
      if (!n.fine && dist < bd) { bd = dist; best = n; }
    }
    if (!best) return null;
    const self = this, node = best;
    return (function* () { const g = yield* buildTile(leaves(node.x, node.z, 800, []), { o: node.o }).run(); node.fine = self.mesh(g, node.o); node.mesh.visible = false; })();
  }
}
