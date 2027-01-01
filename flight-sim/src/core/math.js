export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const DEG = Math.PI / 180;
export const KT = 0.514444;          // knots -> m/s
export const FT = 0.3048;            // feet -> m
export const FPM = 0.00508;          // ft/min -> m/s
export const NM = 1852;
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
export const approach = (cur, target, step) => (cur < target ? Math.min(cur + step, target) : Math.max(cur - step, target));
export const wrap360 = (a) => ((a % 360) + 360) % 360;
export const wrap180 = (a) => { a = wrap360(a); return a > 180 ? a - 360 : a; };
export const pad = (n, w) => String(Math.round(n)).padStart(w, '0');

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}
export const hash2 = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---- gradient noise -------------------------------------------------------
const P = new Uint8Array(512), GX = new Float32Array(256), GY = new Float32Array(256);
{ const r = rng(1337); const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); } }
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = P[P[X] + Y], b = P[P[X + 1] + Y], c = P[P[X] + Y + 1], d = P[P[X + 1] + Y + 1];
  const n00 = GX[a] * xf + GY[a] * yf, n10 = GX[b] * (xf - 1) + GY[b] * yf, n01 = GX[c] * xf + GY[c] * (yf - 1), n11 = GX[d] * (xf - 1) + GY[d] * (yf - 1);
  const x1 = n00 + u * (n10 - n00), x2 = n01 + u * (n11 - n01);
  return (x1 + v * (x2 - x1)) * 1.45;
}
export function fbm(x, y, oct = 4, lac = 2.03, gain = 0.5) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; a *= gain; x = x * lac + 17.3; y = y * lac + 9.1; } return s / n; }
export function ridged(x, y, oct = 4) { let s = 0, a = 0.5, n = 0, w = 1; for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(noise2(x, y)); v *= v * w; w = sat(v * 1.6); s += v * a; n += a; a *= 0.5; x = x * 2.07 + 31.7; y = y * 2.07 + 11.9; } return s / n; }

// ---- 2D polyline helpers ---------------------------------------------------
export function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; const t = sat(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)); const ex = px - ax - dx * t, ey = py - ay - dy * t; return Math.sqrt(ex * ex + ey * ey); }
export function catmull(pts, sub = 8, closed = false) {
  const out = [], n = pts.length, g = (i) => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    for (let k = 0; k < sub; k++) { const t = k / sub, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t2 + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t3))); } }
  if (!closed) out.push([...pts[n - 1]]);
  return out;
}
