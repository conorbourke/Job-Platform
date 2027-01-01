// Every surface in the game is painted here with canvas 2D + noise, then packed into texture arrays.
import * as THREE from 'three';
import { Rng, clamp01, hash2 } from './util.js';

const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;
const hrm = (d) => rgb(clamp01(d[0]) * 255, clamp01(d[1]) * 255, clamp01(d[2] || 0) * 255);
const vary = (R, c, a) => { const k = 1 + R.range(-a, a); return [c[0] * k, c[1] * k, c[2] * k]; };
const css = (c) => rgb(Math.min(255, c[0]), Math.min(255, c[1]), Math.min(255, c[2]));

class Painter {
  constructor(n) {
    this.n = n;
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); return x; };
    this.A = mk(); this.D = mk();
  }
  reset(c, d) { this.rect(0, 0, 1, 1, c, d); }
  rect(x, y, w, h, c, d) {
    const n = this.n;
    if (c) { this.A.fillStyle = css(c); this.A.fillRect(x * n, y * n, w * n, h * n); }
    if (d) { this.D.fillStyle = hrm(d); this.D.fillRect(x * n, y * n, w * n, h * n); }
  }
  poly(pts, c, d) {
    const n = this.n;
    for (const [ctx, st] of [[this.A, c && css(c)], [this.D, d && hrm(d)]]) {
      if (!st) continue;
      ctx.fillStyle = st; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * n, p[1] * n) : ctx.moveTo(p[0] * n, p[1] * n)));
      ctx.closePath(); ctx.fill();
    }
  }
  /** polygon drawn with wrap-around so the tile repeats seamlessly */
  wpoly(pts, c, d) {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (const ox of [0, x0 < 0 ? 1 : x1 > 1 ? -1 : null]) for (const oy of [0, y0 < 0 ? 1 : y1 > 1 ? -1 : null]) {
      if (ox === null || oy === null) continue;
      this.poly(pts.map((p) => [p[0] + ox, p[1] + oy]), c, d);
    }
  }
  blob(R, x, y, r, c, d, k = 7, sq = 1) {
    const pts = [], a0 = R.range(0, 6.28);
    for (let i = 0; i < k; i++) { const a = a0 + (i / k) * 6.283, q = r * R.range(0.72, 1.15); pts.push([x + Math.cos(a) * q, y + Math.sin(a) * q * sq]); }
    this.wpoly(pts, c, d);
  }
  line(x0, y0, x1, y1, w, c, d) {
    const n = this.n;
    for (const [ctx, st] of [[this.A, c && css(c)], [this.D, d && hrm(d)]]) {
      if (!st) continue;
      ctx.strokeStyle = st; ctx.lineWidth = w * n; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x0 * n, y0 * n); ctx.lineTo(x1 * n, y1 * n); ctx.stroke();
    }
  }
  grad(x, y, w, h, c0, c1, horizontal) {
    const n = this.n, g = horizontal ? this.A.createLinearGradient(x * n, 0, (x + w) * n, 0) : this.A.createLinearGradient(0, y * n, 0, (y + h) * n);
    g.addColorStop(0, css(c0)); g.addColorStop(1, css(c1));
    this.A.fillStyle = g; this.A.fillRect(x * n, y * n, w * n, h * n);
  }
}

// ------------------------------------------------------------------ tileable noise lattice
let NZ = {};
function makeNoise(n) {
  NZ = { n };
  const R = new Rng(77);
  for (const f of [4, 8, 16, 32, 64, 128]) {
    const L = new Float32Array(f * f).map(() => R.next()), out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      const fy = (y / n) * f, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % f;
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * f, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
        const a = L[y0 * f + x0], b = L[y0 * f + x1], c = L[y1 * f + x0], d = L[y1 * f + x1];
        out[y * n + x] = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
      }
    }
    NZ[f] = out;
  }
  const g = (NZ.grain = new Float32Array(n * n));
  for (let i = 0; i < g.length; i++) g[i] = R.next();
}

// ------------------------------------------------------------------ painters
function bricks(p, R, x0, y0, w, h, rows, cols, pal, mortar, hv = 0.62, rough = 0.86) {
  p.rect(x0, y0, w, h, mortar, [0.38, 0.95, 0]);
  const rh = h / rows, bw = w / cols, g = rh * 0.13;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? 0.5 : 0;
    for (let c = -1; c < cols; c++) {
      const a = Math.max(x0, x0 + (c + off) * bw + g / 2), b = Math.min(x0 + w, x0 + (c + off + 1) * bw - g / 2);
      if (b <= a) continue;
      // wrap colour for the brick that is split by the tile edge
      const key = ((c + cols) % cols) + r * 131;
      const Q = new Rng(key * 7 + 3);
      p.rect(a, y0 + r * rh + g / 2, b - a, rh - g, vary(Q, Q.pick(pal), 0.13), [hv + Q.range(-0.05, 0.05), rough, 0]);
    }
  }
}
const RED = [[118, 64, 50], [128, 70, 54], [106, 56, 45], [134, 78, 60], [94, 52, 44], [84, 56, 50]];
const BROWN = [[108, 80, 62], [118, 90, 70], [98, 72, 56], [128, 98, 76], [86, 66, 54]];
const YEL = [[152, 130, 98], [162, 140, 108], [140, 118, 86], [168, 148, 118]];
const DARK = [[74, 68, 66], [84, 77, 74], [64, 59, 58], [92, 82, 76]];

/** Glazed window: frame, panes, curtains / blinds. m channel marks glass (reflective, lit at night). */
function win(p, R, x, y, w, h, o = {}) {
  const fr = o.frame || [232, 230, 224], f = o.f || 0.018, px = o.px || 1, py = o.py || 2;
  p.rect(x - f, y - f, w + 2 * f, h + 2 * f, fr, [o.hf ?? 0.5, 0.5, 0]);
  const gl = o.glass || [34, 42, 50];
  p.rect(x, y, w, h, gl, [0.2, 0.05, 1]);
  p.grad(x, y, w, h, [gl[0] * 1.7, gl[1] * 1.75, gl[2] * 1.8], [gl[0] * 0.7, gl[1] * 0.7, gl[2] * 0.75]);
  const c = o.curtain ?? R.int(0, 3);
  const cc = vary(R, [150, 142, 130], 0.2);
  if (c === 1) { p.rect(x, y, w * 0.2, h, cc, [0.2, 0.12, 0.85]); p.rect(x + w * 0.8, y, w * 0.2, h, cc, [0.2, 0.12, 0.85]); }
  if (c === 2) for (let i = 0; i < 7; i++) p.rect(x, y + i * h * 0.058, w, h * 0.045, vary(R, cc, 0.06), [0.2, 0.12, 0.85]);
  if (c === 3) p.rect(x, y, w, h * 0.3, cc, [0.2, 0.12, 0.85]);
  const b = o.bar || f * 0.62;
  for (let i = 1; i < px; i++) p.rect(x + (w * i) / px - b / 2, y, b, h, fr, [0.44, 0.5, 0]);
  for (let i = 1; i < py; i++) { const q = i * 2 === py ? b * 1.7 : b; p.rect(x, y + (h * i) / py - q / 2, w, q, fr, [0.47, 0.5, 0]); }
}

// name: [tile width m, tile height m, paint(p, R), post options]
const LAYERS = [
  ['plain', 2, 2, (p) => p.reset([214, 213, 210], [0.5, 0.7, 0]), { a: 0.09, h: 0.05 }],
  ['ballast', 2.2, 2.2, (p, R) => {
    p.reset([30, 27, 25], [0.0, 1, 0]);
    for (let i = 0; i < 2500; i++) {
      const t = Math.min(1, i / 2300), c = R.chance(0.24) ? [136, 112, 92] : R.chance(0.35) ? [114, 110, 107] : [138, 131, 124], x = R.next(), y = R.next(), r = R.range(0.009, 0.0185), k = R.int(5, 7), a0 = R.range(0, 6.28), rr = [], col = vary(R, c, 0.3).map((v) => v * (0.5 + 0.5 * t));
      for (let j = 0; j < k; j++) rr.push(R.range(0.72, 1.15));
      // faceted stone: three nested polygons, lighter toward the upper-left
      for (const [sc, lift, br] of [[1, 0, 0.55], [0.86, 0.16, 0.9], [0.52, 0.3, 1.14]]) p.wpoly(rr.map((q, j) => { const a = a0 + (j / k) * 6.283; return [x + Math.cos(a) * q * r * sc - (1 - sc) * r * 0.12, y + Math.sin(a) * q * r * sc - (1 - sc) * r * 0.16]; }), col.map((v) => v * br), [0.1 + 0.55 * t + lift, 0.93, 0]);
    }
  }, { a: 0.16, h: 0.08, bump: 2.6 }],
  ['asphalt', 4, 4, (p, R) => {
    p.reset([62, 62, 64], [0.5, 0.88, 0]);
    for (let i = 0; i < 2600; i++) p.blob(R, R.next(), R.next(), R.range(0.001, 0.004), vary(R, [82, 81, 79], 0.4), [R.range(0.5, 0.72), 0.85, 0], 5);
    for (let i = 0; i < 5; i++) { let x = R.next(), y = R.next(), a = R.range(0, 6.3); for (let k = 0; k < 22; k++) { const nx = x + Math.cos(a) * 0.02, ny = y + Math.sin(a) * 0.02; p.line(x, y, nx, ny, 0.0022, [44, 44, 46], [0.35, 0.95, 0]); x = nx; y = ny; a += R.range(-0.6, 0.6); } }
    p.rect(0.62, 0.2, 0.26, 0.2, [62, 63, 66], [0.53, 0.84, 0]);
  }, { a: 0.16, h: 0.12, bump: 1.1 }],
  ['concrete', 3, 3, (p, R) => {
    p.reset([138, 133, 124], [0.5, 0.86, 0]);
    for (let i = 0; i < 1500; i++) p.blob(R, R.next(), R.next(), R.range(0.001, 0.004), vary(R, [139, 134, 125], 0.1), [R.range(0.46, 0.54), 0.86, 0], 5);
    p.rect(0, 0, 1, 0.006, [110, 106, 100], [0.3, 0.9, 0]); p.rect(0, 0, 0.006, 1, [110, 106, 100], [0.3, 0.9, 0]);
    for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) p.blob(R, x, y, 0.008, [120, 116, 110], [0.25, 0.9, 0], 10);
  }, { a: 0.3, h: 0.14, bump: 1.0, streak: 0.2 }],
  ['paving', 2.4, 2.4, (p, R) => {
    p.reset([112, 108, 102], [0.3, 0.92, 0]);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) p.rect(i / 4 + 0.003, j / 4 + 0.003, 0.244, 0.244, vary(R, [142, 138, 130], 0.1), [0.55 + R.range(-0.03, 0.03), 0.8, 0]);
  }, { a: 0.24, h: 0.06, bump: 1 }],
  ['tarmacplat', 4, 4, (p, R) => {
    p.reset([104, 103, 103], [0.5, 0.86, 0]);
    for (let i = 0; i < 2000; i++) p.blob(R, R.next(), R.next(), R.range(0.001, 0.004), vary(R, [126, 124, 122], 0.35), [R.range(0.5, 0.68), 0.84, 0], 5);
    for (let i = 0; i < 26; i++) p.blob(R, R.next(), R.next(), R.range(0.002, 0.006), [60, 58, 58], null, 8);
  }, { a: 0.15, h: 0.08, bump: 0.9 }],
  ['grass', 3, 3, (p, R) => {
    p.reset([66, 72, 38], [0.2, 0.97, 0]);
    for (let i = 0; i < 15000; i++) {
      const x = R.next(), y = R.next(), a = R.range(-1.1, 1.1) - 1.57, l = R.range(0.008, 0.026), t = i / 15000;
      const c = R.chance(0.16) ? [146, 136, 92] : R.chance(0.3) ? [112, 122, 62] : R.chance(0.5) ? [92, 108, 52] : [80, 98, 46];
      const x1 = x + Math.cos(a) * l, y1 = y + Math.sin(a) * l, k = 0.5 + 0.55 * t;
      for (const ox of x < 0.05 ? [0, 1] : x > 0.95 ? [0, -1] : [0]) for (const oy of y < 0.05 ? [0, 1] : [0]) p.line(x + ox, y + oy, x1 + ox, y1 + oy, 0.0019, vary(R, c, 0.2).map((v) => v * k), [0.15 + 0.75 * t, 0.92, 0]);
    }
  }, { a: 0.3, h: 0.1, bump: 1.5 }],
  ['gravel', 2.5, 2.5, (p, R) => {
    p.reset([84, 75, 65], [0.3, 0.97, 0]);
    for (let i = 0; i < 2600; i++) { const t = R.next(); p.blob(R, R.next(), R.next(), R.range(0.003, 0.011), vary(R, R.chance(0.4) ? [124, 115, 103] : [98, 88, 77], 0.28), [0.3 + 0.55 * t, 0.92, 0], 6); }
    for (let i = 0; i < 60; i++) p.blob(R, R.next(), R.next(), R.range(0.006, 0.025), vary(R, [58, 64, 36], 0.2), [0.5, 0.95, 0], 8);
  }, { a: 0.28, h: 0.1, bump: 1.8 }],
  ['sand', 5, 5, (p) => p.reset([160, 142, 112], [0.5, 0.95, 0]), { a: 0.14, h: 0.18, bump: 1.3, ripple: 1 }],
  ['rock', 7, 7, (p) => p.reset([116, 108, 96], [0.5, 0.92, 0]), { a: 0.5, h: 0.95, bump: 2.3, ridged: 1 }],
  ['brickred', 2.6, 2.6, (p, R) => bricks(p, R, 0, 0, 1, 1, 34, 11, RED, [138, 128, 114]), { a: 0.26, h: 0.08, bump: 1.3 }],
  ['brickbrown', 2.6, 2.6, (p, R) => bricks(p, R, 0, 0, 1, 1, 34, 11, BROWN, [138, 128, 114]), { a: 0.26, h: 0.08, bump: 1.3 }],
  ['brickyel', 2.6, 2.6, (p, R) => bricks(p, R, 0, 0, 1, 1, 34, 11, YEL, [138, 128, 114]), { a: 0.26, h: 0.08, bump: 1.3 }],
  ['brickdark', 2.6, 2.6, (p, R) => bricks(p, R, 0, 0, 1, 1, 34, 11, DARK, [108, 102, 96]), { a: 0.14, h: 0.08, bump: 1.3 }],
  ['granite', 3.2, 3.2, (p, R) => {
    p.reset([96, 88, 78], [0.2, 0.95, 0]);
    let y = 0;
    const rowsH = [0.13, 0.09, 0.15, 0.11, 0.1, 0.14, 0.12, 0.16];
    for (const rh of rowsH) {
      let x = -R.range(0, 0.1); const x00 = x;
      while (x < 1 + x00) {
        let w = R.range(0.1, 0.27); if (x + w > 1 + x00 - 0.07) w = 1 + x00 - x;
        const g = 0.0055, j = () => R.range(-0.004, 0.004);
        const c = vary(R, R.pick([[138, 130, 118], [122, 116, 108], [146, 134, 114], [110, 106, 100], [132, 118, 98], [98, 92, 84]]), 0.1);
        p.wpoly([[x + g + j(), y + g + j()], [x + w / 2, y + g + j()], [x + w - g + j(), y + g + j()], [x + w - g + j(), y + rh - g + j()], [x + w / 2, y + rh - g + j()], [x + g + j(), y + rh - g + j()]], c, [R.range(0.55, 0.85), 0.84, 0]);
        x += w;
      }
      y += rh;
    }
  }, { a: 0.28, h: 0.22, bump: 2 }],
  ['dash', 2.5, 2.5, (p, R) => {
    p.reset([188, 183, 172], [0.5, 0.96, 0]);
    for (let i = 0; i < 3200; i++) p.blob(R, R.next(), R.next(), R.range(0.002, 0.005), vary(R, [180, 175, 164], 0.16), [R.range(0.45, 0.8), 0.95, 0], 5);
  }, { a: 0.18, h: 0.1, bump: 1.1, streak: 0.26 }],
  ['slate', 2.4, 2.4, (p, R) => {
    const rows = 12, cols = 9;
    for (let r = 0; r < rows; r++) for (let c = -1; c < cols; c++) {
      const Q = new Rng(((c + cols) % cols) + r * 91 + 5), x = (c + (r % 2) * 0.5) / cols, y = r / rows, col = vary(Q, Q.pick([[64, 67, 74], [56, 59, 66], [72, 73, 78], [66, 63, 66], [78, 76, 72]]), 0.1);
      for (let k = 0; k < 5; k++) p.rect(x + 0.002, y + (k / 5) / rows, 1 / cols - 0.004, 1 / rows / 5 + 0.002, col.map((v) => v * (k === 4 ? 0.78 : 1)), [0.35 + k * 0.1, 0.62, 0]);
      p.rect(x - 0.002, y, 0.004, 1 / rows, [44, 46, 52], [0.2, 0.9, 0]);
    }
  }, { a: 0.36, h: 0.05, bump: 1.5 }],
  ['tile', 2.4, 2.4, (p, R) => {
    const rows = 9, cols = 10;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const col = vary(R, R.pick([[98, 68, 56], [90, 62, 52], [106, 76, 62], [82, 62, 54], [76, 64, 58]]), 0.1);
      for (let k = 0; k < 8; k++) { const a = Math.sin(((k + 0.5) / 8) * Math.PI); p.rect((c + k / 8) / cols, r / rows, 1 / cols / 8 + 0.001, 1 / rows, col.map((v) => v * (0.72 + 0.34 * a)), [0.3 + 0.5 * a, 0.84, 0]); }
      p.rect(c / cols, (r + 0.9) / rows, 1 / cols, 0.1 / rows, col.map((v) => v * 0.5), [0.2, 0.9, 0]);
    }
  }, { a: 0.38, h: 0.05, bump: 1.6 }],
  ['corrugated', 1.6, 1.6, (p) => {
    for (let i = 0; i < 64; i++) { const a = 0.5 + 0.5 * Math.sin((i / 64) * 6.283 * 8); p.rect(i / 64, 0, 1 / 64 + 0.002, 1, [150 + 30 * a, 153 + 30 * a, 155 + 30 * a], [0.2 + 0.6 * a, 0.5, 0]); }
  }, { a: 0.1, h: 0.03, bump: 1.6, streak: 0.34 }],
  ['metal', 2, 2, (p, R) => {
    p.reset([178, 181, 184], [0.5, 0.42, 0]);
    for (let i = 0; i < 300; i++) p.rect(0, R.next(), 1, 0.003, vary(R, [178, 181, 184], 0.05), null);
  }, { a: 0.07, h: 0.03, bump: 0.4 }],
  ['rivet', 2, 2, (p, R) => {
    p.reset([150, 152, 152], [0.5, 0.6, 0]);
    p.rect(0, 0, 1, 0.09, [158, 160, 160], [0.72, 0.6, 0]); p.rect(0, 0, 0.1, 1, [158, 160, 160], [0.72, 0.6, 0]);
    for (let i = 0; i < 14; i++) { for (const q of [0.025, 0.07]) { p.blob(R, (i + 0.5) / 14, q, 0.011, [172, 174, 174], [0.95, 0.5, 0], 9); p.blob(R, q + 0.003, (i + 0.5) / 14, 0.011, [172, 174, 174], [0.95, 0.5, 0], 9); } }
    for (let i = 0; i < 24; i++) { const x = R.next(), y = R.next(); p.blob(R, x, y, R.range(0.004, 0.02), [122, 84, 62], null, 8); }
  }, { a: 0.16, h: 0.06, bump: 1.8, streak: 0.18 }],
  ['wood', 1.6, 1.6, (p, R) => {
    for (let i = 0; i < 8; i++) { const c = vary(R, [150, 116, 80], 0.14); p.rect(i / 8 + 0.004, 0, 0.117, 1, c, [0.6, 0.7, 0]); for (let k = 0; k < 16; k++) p.rect(i / 8 + R.range(0.008, 0.11), 0, 0.0018, 1, c.map((v) => v * R.range(0.72, 1.05)), [0.55, 0.75, 0]); p.rect(i / 8 - 0.004, 0, 0.008, 1, [58, 44, 32], [0.1, 0.95, 0]); }
  }, { a: 0.14, h: 0.05, bump: 1.2 }],
  ['tactile', 0.8, 0.8, (p, R) => {
    p.reset([226, 178, 52], [0.3, 0.72, 0]);
    for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) for (let k = 0; k < 4; k++) p.blob(new Rng(3), (i + 0.5) / 12, (j + 0.5) / 12, 0.03 - k * 0.006, [232 + k * 4, 186 + k * 4, 62 + k * 6], [0.5 + k * 0.14, 0.66, 0], 12);
    p.rect(0, 0, 1, 0.006, [140, 110, 40], [0.1, 0.9, 0]); p.rect(0, 0, 0.006, 1, [140, 110, 40], [0.1, 0.9, 0]);
    for (let i = 0; i < 14; i++) p.blob(R, R.next(), R.next(), R.range(0.01, 0.05), [196, 156, 58], null, 9);
  }, { a: 0.16, h: 0.05, bump: 1.8 }],
  ['hedge', 1.8, 1.8, (p, R) => {
    p.reset([26, 36, 16], [0.05, 0.95, 0]);
    for (let i = 0; i < 4200; i++) { const t = i / 4200, c = vary(R, R.pick([[50, 66, 28], [62, 78, 34], [40, 56, 24]]), 0.25).map((v) => v * (0.35 + 0.75 * t)); p.blob(R, R.next(), R.next(), R.range(0.008, 0.018), c, [0.1 + 0.85 * t, 0.72, 0], 5, 0.7); }
  }, { a: 0.15, h: 0.05, bump: 2.6 }],
  // ---------------------------------------------------------- facade modules (one tile = one bay x one storey)
  ['f_georgian', 2.7, 3.4, (p, R) => {
    bricks(p, R, 0, 0, 1, 1, 42, 11, BROWN.concat(RED.slice(0, 2)), [172, 160, 142]);
    p.rect(0.24, 0.09, 0.52, 0.065, [150, 92, 66], [0.66, 0.85, 0]);
    for (let i = 0; i < 12; i++) p.line(0.26 + i * 0.0435, 0.152, 0.24 + i * 0.047, 0.092, 0.003, [190, 176, 156], [0.4, 0.9, 0]);
    p.rect(0.265, 0.155, 0.47, 0.64, [226, 220, 208], [0.4, 0.8, 0]);
    win(p, R, 0.3, 0.17, 0.4, 0.6, { px: 3, py: 4, hf: 0.34, curtain: 1 });
    p.rect(0.235, 0.795, 0.53, 0.032, [196, 188, 174], [0.95, 0.8, 0]); p.rect(0.235, 0.827, 0.53, 0.012, [92, 72, 58], null);
  }, { a: 0.13, h: 0.06, bump: 1.7, streak: 0.28 }],
  ['f_victorian', 2.7, 3.1, (p, R) => {
    bricks(p, R, 0, 0, 1, 1, 38, 11, RED, [178, 168, 152]);
    p.rect(0, 0.0, 1, 0.03, [206, 190, 158], [0.8, 0.8, 0]);
    p.poly([[0.2, 0.2], [0.27, 0.13], [0.5, 0.1], [0.73, 0.13], [0.8, 0.2], [0.8, 0.25], [0.2, 0.25]], [214, 198, 166], [0.75, 0.8, 0]);
    win(p, R, 0.27, 0.2, 0.46, 0.58, { px: 2, py: 2, hf: 0.34, curtain: 3 });
    p.rect(0.21, 0.79, 0.58, 0.035, [208, 200, 184], [0.95, 0.8, 0]);
  }, { a: 0.12, h: 0.06, bump: 1.7, streak: 0.28 }],
  ['f_stucco', 2.8, 3.2, (p, R) => {
    p.reset([204, 200, 190], [0.5, 0.84, 0]);
    p.rect(0, 0, 1, 0.035, [240, 238, 230], [0.85, 0.8, 0]); p.rect(0, 0.035, 1, 0.01, [176, 172, 164], [0.4, 0.85, 0]);
    p.rect(0.2, 0.12, 0.6, 0.72, [243, 241, 235], [0.72, 0.8, 0]); p.rect(0.17, 0.1, 0.66, 0.045, [245, 243, 238], [0.95, 0.8, 0]);
    win(p, R, 0.27, 0.18, 0.46, 0.6, { px: 2, py: 2, hf: 0.36, curtain: 1 });
    p.rect(0.19, 0.81, 0.62, 0.035, [238, 236, 228], [0.98, 0.8, 0]); p.rect(0.19, 0.845, 0.62, 0.014, [168, 164, 156], null);
  }, { a: 0.07, h: 0.04, bump: 1.7, streak: 0.36 }],
  ['f_semiup', 3.3, 2.7, (p, R) => {
    p.reset([188, 183, 172], [0.5, 0.96, 0]);
    for (let i = 0; i < 2600; i++) p.blob(R, R.next(), R.next(), R.range(0.002, 0.004), vary(R, [180, 175, 164], 0.15), [R.range(0.46, 0.6), 0.95, 0], 5);
    win(p, R, 0.2, 0.2, 0.6, 0.46, { px: 3, py: 1, f: 0.016, hf: 0.42, curtain: 1, bar: 0.022 });
    p.rect(0.2, 0.33, 0.6, 0.013, [232, 230, 224], [0.44, 0.5, 0]);
    p.rect(0.16, 0.68, 0.68, 0.028, [206, 202, 194], [0.9, 0.8, 0]);
  }, { a: 0.09, h: 0.05, bump: 1.4, streak: 0.30 }],
  ['f_semidn', 3.3, 2.8, (p, R) => {
    bricks(p, R, 0, 0, 1, 1, 34, 13, RED.concat(BROWN.slice(0, 2)), [170, 160, 146]);
    win(p, R, 0.14, 0.16, 0.72, 0.52, { px: 3, py: 1, f: 0.016, hf: 0.42, curtain: 3, bar: 0.022 });
    p.rect(0.14, 0.3, 0.72, 0.012, [232, 230, 224], [0.44, 0.5, 0]);
    p.rect(0.1, 0.7, 0.8, 0.03, [206, 202, 194], [0.9, 0.8, 0]);
  }, { a: 0.1, h: 0.05, bump: 1.5, streak: 0.1 }],
  ['f_apt', 3.7, 3, (p, R) => {
    bricks(p, R, 0, 0, 1, 1, 38, 16, [[176, 164, 146], [184, 172, 154], [166, 152, 134]], [150, 142, 130]);
    p.rect(0, 0, 1, 0.05, [206, 204, 198], [0.8, 0.7, 0]);
    win(p, R, 0.1, 0.13, 0.5, 0.83, { px: 2, py: 1, frame: [52, 54, 58], f: 0.012, hf: 0.38, curtain: 1, bar: 0.02, glass: [40, 50, 58] });
    win(p, R, 0.72, 0.22, 0.18, 0.5, { px: 1, py: 1, frame: [52, 54, 58], f: 0.012, hf: 0.38, curtain: 2, glass: [40, 50, 58] });
  }, { a: 0.1, h: 0.05, bump: 1.4, streak: 0.20 }],
  ['f_apt2', 3.4, 3, (p, R) => {
    p.reset([198, 195, 187], [0.5, 0.82, 0]);
    p.rect(0.56, 0.08, 0.38, 0.84, [136, 96, 66], [0.58, 0.7, 0]); for (let i = 0; i < 12; i++) p.rect(0.56, 0.08 + i * 0.07, 0.38, 0.008, [84, 58, 40], [0.3, 0.8, 0]);
    win(p, R, 0.08, 0.1, 0.44, 0.82, { px: 2, py: 1, frame: [60, 62, 66], f: 0.014, hf: 0.38, curtain: 1, bar: 0.02 });
    win(p, R, 0.64, 0.2, 0.2, 0.44, { px: 1, py: 1, frame: [60, 62, 66], f: 0.012, hf: 0.5, curtain: 2 });
    p.rect(0, 0.975, 1, 0.025, [176, 174, 168], [0.7, 0.7, 0]);
  }, { a: 0.07, h: 0.04, bump: 1.4, streak: 0.30 }],
  ['f_glass', 3, 3.6, (p, R) => {
    p.reset([46, 58, 66], [0.3, 0.05, 1]);
    p.grad(0, 0.0, 1, 0.78, [88, 112, 126], [42, 54, 64]);
    p.rect(0, 0.78, 1, 0.22, [64, 76, 84], [0.34, 0.14, 0.12]);
    if (R.next() < 2) { p.rect(0.5, 0.14, 0.48, 0.3, [120, 126, 128], [0.3, 0.1, 0.8]); for (let i = 0; i < 6; i++) p.rect(0.5, 0.14 + i * 0.05, 0.48, 0.006, [90, 96, 100], null); }
    for (const x of [0, 0.5]) p.rect(x - 0.008, 0, 0.022, 1, [150, 156, 160], [0.95, 0.4, 0]);
    for (const y of [0.0, 0.775]) p.rect(0, y, 1, 0.018, [140, 146, 150], [0.85, 0.4, 0]);
  }, { a: 0.05, h: 0.02, bump: 1.2 }],
  ['f_ribbon', 3.4, 3.5, (p, R) => {
    p.reset([196, 192, 182], [0.6, 0.78, 0]);
    win(p, R, 0.0, 0.2, 1, 0.48, { px: 2, py: 1, frame: [70, 74, 78], f: 0.012, hf: 0.4, curtain: 2, bar: 0.018, glass: [42, 54, 60] });
    p.rect(0, 0.7, 1, 0.03, [214, 210, 200], [0.9, 0.75, 0]); p.rect(0, 0.73, 1, 0.012, [132, 128, 120], null);
    p.rect(-0.004, 0, 0.01, 1, [140, 136, 128], [0.3, 0.8, 0]);
  }, { a: 0.11, h: 0.05, bump: 1.4, streak: 0.36 }],
  ['f_grid', 2.8, 3.5, (p, R) => {
    bricks(p, R, 0, 0, 1, 1, 44, 12, YEL.concat(BROWN.slice(0, 1)), [168, 158, 142]);
    p.rect(0.13, 0.08, 0.74, 0.86, [58, 60, 64], [0.3, 0.5, 0]);
    win(p, R, 0.16, 0.1, 0.68, 0.82, { px: 2, py: 2, frame: [48, 50, 54], f: 0.012, hf: 0.24, curtain: 2, bar: 0.02, glass: [44, 56, 64] });
    p.rect(0.13, 0.94, 0.74, 0.025, [196, 190, 176], [0.85, 0.7, 0]);
  }, { a: 0.1, h: 0.05, bump: 1.7, streak: 0.22 }],
  ['f_seventies', 3.2, 3.3, (p, R) => {
    p.reset([172, 166, 154], [0.55, 0.85, 0]);
    p.rect(0.0, 0, 0.1, 1, [188, 182, 170], [0.9, 0.82, 0]);
    win(p, R, 0.18, 0.16, 0.74, 0.5, { px: 2, py: 1, frame: [196, 196, 194], f: 0.014, hf: 0.3, curtain: 3, bar: 0.02 });
    p.rect(0.18, 0.7, 0.74, 0.24, [126, 132, 128], [0.45, 0.7, 0]);
  }, { a: 0.14, h: 0.06, bump: 1.5, streak: 0.22 }],
  ['f_shop', 4.6, 3.3, (p, R) => {
    p.reset([216, 214, 208], [0.62, 0.55, 0]);
    p.rect(0, 0.0, 1, 0.24, [226, 224, 218], [0.85, 0.5, 0]); p.rect(0, 0.235, 1, 0.014, [90, 88, 84], [0.4, 0.6, 0]);
    p.rect(0.0, 0.25, 0.04, 0.75, [226, 224, 218], [0.9, 0.5, 0]); p.rect(0.96, 0.25, 0.04, 0.75, [226, 224, 218], [0.9, 0.5, 0]);
    win(p, R, 0.07, 0.28, 0.52, 0.54, { px: 2, py: 1, frame: [212, 210, 204], f: 0.012, hf: 0.5, curtain: 0, glass: [58, 54, 48] });
    for (let i = 0; i < 26; i++) { const x = R.range(0.08, 0.55), h = R.range(0.05, 0.22); p.rect(x, 0.82 - h, R.range(0.02, 0.06), h, vary(R, R.pick([[170, 90, 70], [90, 120, 150], [190, 170, 110], [120, 150, 110], [200, 200, 196]]), 0.25), [0.2, 0.1, 0.9]); }
    win(p, R, 0.66, 0.3, 0.27, 0.68, { px: 1, py: 1, frame: [212, 210, 204], f: 0.014, hf: 0.44, curtain: 0, glass: [50, 48, 44] });
    p.rect(0.68, 0.62, 0.012, 0.12, [220, 220, 214], [0.9, 0.3, 0]);
  }, { a: 0.05, h: 0.03, bump: 1.4, streak: 0.05 }],
  ['f_ware', 4, 4, (p, R) => {
    for (let i = 0; i < 64; i++) { const a = i % 8 < 2 ? 1 : 0; p.rect(i / 64, 0, 1 / 64 + 0.002, 1, [206 + 14 * a, 208 + 14 * a, 210 + 14 * a], [0.3 + 0.5 * a, 0.5, 0]); }
    if (R.next() < 2) win(p, R, 0.1, 0.1, 0.8, 0.13, { px: 5, py: 1, frame: [120, 124, 126], f: 0.01, hf: 0.5, curtain: 0 });
  }, { a: 0.09, h: 0.04, bump: 1.4, streak: 0.2 }],
  ['f_station', 2.6, 3.6, (p, R) => {
    p.reset([150, 140, 122], [0.3, 0.9, 0]);
    for (let r = 0; r < 12; r++) for (let c = -1; c < 5; c++) { const x = (c + (r % 2) * 0.5) / 5; p.rect(x + 0.004, r / 12 + 0.004, 0.192, 1 / 12 - 0.008, vary(R, [184, 174, 154], 0.09), [0.6 + R.range(-0.08, 0.08), 0.85, 0]); }
    p.poly([[0.24, 0.84], [0.24, 0.32], [0.3, 0.2], [0.4, 0.13], [0.5, 0.11], [0.6, 0.13], [0.7, 0.2], [0.76, 0.32], [0.76, 0.84]], [206, 198, 180], [0.9, 0.8, 0]);
    win(p, R, 0.31, 0.3, 0.38, 0.5, { px: 2, py: 3, hf: 0.3, curtain: 0 });
    p.poly([[0.31, 0.3], [0.36, 0.22], [0.43, 0.18], [0.5, 0.17], [0.57, 0.18], [0.64, 0.22], [0.69, 0.3]], [44, 52, 60], [0.2, 0.06, 1]);
    p.line(0.5, 0.17, 0.5, 0.3, 0.012, [228, 226, 220], [0.3, 0.5, 0]);
    p.rect(0.2, 0.83, 0.6, 0.035, [210, 202, 186], [0.98, 0.8, 0]);
  }, { a: 0.18, h: 0.1, bump: 1.8, streak: 0.32 }],
  ['f_terminal', 4, 4, (p) => {
    p.reset([60, 78, 88], [0.3, 0.04, 1]);
    p.grad(0, 0, 1, 1, [104, 130, 142], [56, 74, 86]);
    for (const x of [0, 0.333, 0.667]) p.rect(x - 0.006, 0, 0.016, 1, [206, 210, 212], [0.9, 0.35, 0]);
    for (const y of [0, 0.5]) p.rect(0, y, 1, 0.014, [206, 210, 212], [0.9, 0.35, 0]);
  }, { a: 0.03, h: 0.01, bump: 1 }],
  ['door', 1.05, 2.5, (p) => {
    p.reset([236, 234, 228], [0.6, 0.35, 0]);
    p.rect(0.06, 0.03, 0.88, 0.17, [56, 62, 68], [0.3, 0.06, 1]); for (const x of [0.33, 0.62]) p.rect(x, 0.03, 0.025, 0.17, [236, 234, 228], [0.6, 0.4, 0]);
    for (const [x, y, w, h] of [[0.14, 0.26, 0.3, 0.28], [0.56, 0.26, 0.3, 0.28], [0.14, 0.6, 0.3, 0.3], [0.56, 0.6, 0.3, 0.3]]) { p.rect(x, y, w, h, [206, 204, 198], [0.3, 0.35, 0]); p.rect(x + 0.03, y + 0.014, w - 0.06, h - 0.028, [238, 236, 230], [0.7, 0.35, 0]); }
    p.rect(0.4, 0.56, 0.2, 0.02, [220, 190, 110], [0.9, 0.2, 0]); p.rect(0.84, 0.55, 0.06, 0.025, [226, 196, 116], [0.95, 0.2, 0]);
  }, { a: 0.03, h: 0.02, bump: 1.3 }],
  ['garage', 2.6, 2.2, (p) => {
    p.reset([228, 226, 220], [0.5, 0.55, 0]);
    for (let i = 0; i < 9; i++) { p.rect(0, i / 9, 1, 0.012, [150, 148, 142], [0.2, 0.7, 0]); }
    p.rect(0.46, 0.72, 0.08, 0.02, [90, 90, 90], [0.9, 0.3, 0]);
  }, { a: 0.07, h: 0.03, bump: 1.2, streak: 0.1 }],
  ['seats', 2, 2, (p, R) => {
    p.reset([92, 92, 94], [0.1, 0.9, 0]);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { p.rect(i / 4 + 0.03, j / 4 + 0.04, 0.19, 0.13, vary(R, [236, 236, 234], 0.05), [0.8, 0.5, 0]); p.rect(i / 4 + 0.03, j / 4 + 0.17, 0.19, 0.03, [150, 150, 150], [0.5, 0.5, 0]); }
  }, { a: 0.05, h: 0.03, bump: 1 }],
  ['moquette', 0.6, 0.6, (p, R) => {
    p.reset([30, 62, 58], [0.5, 0.95, 0]);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const c = R.pick([[126, 176, 52], [36, 92, 84], [22, 46, 50], [210, 190, 60]]); p.rect(i / 8 + 0.02, j / 8 + 0.02 + (i % 2) * 0.05, 0.05, 0.045, c, [0.55, 0.95, 0]); }
  }, { a: 0.18, h: 0.2, bump: 0.6 }],
  ['trainfloor', 1.5, 1.5, (p, R) => {
    p.reset([86, 92, 96], [0.5, 0.6, 0]);
    for (let i = 0; i < 3000; i++) p.blob(R, R.next(), R.next(), R.range(0.001, 0.003), vary(R, [130, 138, 142], 0.35), null, 5);
  }, { a: 0.08, h: 0.03, bump: 0.3 }],
  ['marble', 2.4, 2.4, (p, R) => {
    p.reset([150, 148, 144], [0.45, 0.35, 0]);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) p.rect(i / 4 + 0.002, j / 4 + 0.002, 0.246, 0.246, vary(R, [206, 204, 198], 0.04), [0.5, 0.22, 0]);
  }, { a: 0.07, h: 0.01, bump: 0.5 }],
  ['farm', 24, 24, (p, R) => {
    p.reset([82, 92, 50], [0.5, 0.96, 0]);
    for (let i = 0; i < 90; i++) p.rect(0, i / 90, 1, 0.0045, [72, 80, 42], [0.45, 0.96, 0]);
    for (let i = 0; i < 300; i++) p.blob(R, R.next(), R.next(), R.range(0.004, 0.02), vary(R, [88, 96, 52], 0.16), null, 7);
  }, { a: 0.2, h: 0.1, bump: 0.8 }],
];

export const TEX = {}; // name -> layer index
export const TILE = []; // layer index -> [w, h] metres
LAYERS.forEach(([name, w, h], i) => { TEX[name] = i; TILE[i] = [w, h]; });

/** Tileable cellular noise: [tilted facet height, crack mask, tone of the block]. */
const FC = [0, 0, 0];
function facet(u, v, cx, cy, sd) {
  const x = u * cx, y = v * cy, ix = Math.floor(x), iy = Math.floor(y); let d1 = 9, d2 = 9, h = 0, t = 0;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const gx = ((ix + i) % cx + cx) % cx, gy = ((iy + j) % cy + cy) % cy, r1 = hash2(gx * 3.7 + sd, gy * 1.9), r2 = hash2(gy * 5.3 - sd, gx * 2.3 + 9), dx = x - ix - i - 0.15 - r1 * 0.7, dy = y - iy - j - 0.15 - r2 * 0.7, d = Math.abs(dx) * 0.45 + Math.hypot(dx, dy) * 0.7; if (d < d1) { d2 = d1; d1 = d; const r3 = hash2(gx + sd * 2, gy * 7.1); h = 0.25 + r3 * 0.6 + dx * (r1 - 0.5) * 1.5 + dy * (r2 - 0.5) * 1.5; t = hash2(gy + sd, gx * 4.3 + 2); } else if (d < d2) d2 = d; }
  const c = Math.min(1, (d2 - d1) * 15); FC[0] = h; FC[1] = c; FC[2] = t; return FC.slice();
}
function packLayer(p, o, n, alb, nrm, off) {
  const A = p.A.getImageData(0, 0, n, n).data, D = p.D.getImageData(0, 0, n, n).data;
  const H = new Float32Array(n * n), n4 = NZ[4], n8 = NZ[8], n16 = NZ[16], n32 = NZ[32], n64 = NZ[64], n128 = NZ[128], gr = NZ.grain;
  const am = o.a || 0, hm = o.h || 0;
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i++) {
      let f = n8[i] * 0.34 + n16[i] * 0.26 + n32[i] * 0.2 + n64[i] * 0.12 + n128[i] * 0.08;
      let hh = D[i * 4] / 255, k;
      const m = D[i * 4 + 2] / 255;
      if (o.ridged) {
        // split, faceted granite: two sizes of angular block with cracks between them
        const wx = x / n + (n8[i] - 0.5) * 0.11 + (n32[i] - 0.5) * 0.02, wy = y / n + (n16[i] - 0.5) * 0.07, a = facet(wx, wy, 5, 8, 11), c = facet(wx + (n32[i] - 0.5) * 0.02, wy, 15, 21, 57);
        hh = clamp01(0.18 + a[0] * 0.6 + c[0] * 0.34 + (n64[i] - 0.5) * 0.14 + (n128[i] - 0.5) * 0.12) * (0.62 + 0.38 * a[1]) * (0.9 + 0.1 * c[1]); f = 0.5 + (hh - 0.5) * 0.7 + (a[2] - 0.5) * 0.4 + (c[2] - 0.5) * 0.25 - (n4[i] - 0.5) * 0.3;
      } else if (o.ripple) {
        hh = 0.5 + 0.28 * Math.sin((y / n) * 6.283 * 26 + (n4[i] + n8[i]) * 7) * n8[i] + (f - 0.5) * 0.3;
      } else hh += (f - 0.5) * hm * (1 - m) + (gr[i] - 0.5) * hm * 0.25 * (1 - m);
      H[i] = hh;
      k = 1 + (f - 0.5) * 2 * am * (1 - m * 0.8) + (gr[i] - 0.5) * am * 0.5 * (1 - m);
      if (o.streak) k *= 1 - o.streak * (1 - m) * Math.max(0, n64[(((n >> 1) * n) + x) % (n * n)] * 0.6 + n128[(((n >> 2) * n) + x) % (n * n)] * 0.4 - 0.42) * 0.9;
      A[i * 4] = Math.min(255, A[i * 4] * k); A[i * 4 + 1] = Math.min(255, A[i * 4 + 1] * k); A[i * 4 + 2] = Math.min(255, A[i * 4 + 2] * k);
    }
  }
  const b = (o.bump || 1) * (n / 512) * 3.2;
  for (let y = 0; y < n; y++) {
    const yu = ((y + n - 1) % n) * n, yd = ((y + 1) % n) * n, yy = y * n, oy = (n - 1 - y) * n;
    const y6u = ((y + n - 6) % n) * n, y6d = ((y + 6) % n) * n;
    for (let x = 0; x < n; x++) {
      const xl = (x + n - 1) % n, xr = (x + 1) % n, i = yy + x, t = off + (oy + x) * 4;
      let nx = (H[yy + xl] - H[yy + xr]) * b, ny = (H[yd + x] - H[yu + x]) * b;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const avg = (H[yy + ((x + 6) % n)] + H[yy + ((x + n - 6) % n)] + H[y6u + x] + H[y6d + x]) * 0.25;
      alb[t] = A[i * 4]; alb[t + 1] = A[i * 4 + 1]; alb[t + 2] = A[i * 4 + 2]; alb[t + 3] = D[i * 4 + 2];
      nrm[t] = (nx * l * 0.5 + 0.5) * 255; nrm[t + 1] = (ny * l * 0.5 + 0.5) * 255;
      nrm[t + 2] = D[i * 4 + 1]; nrm[t + 3] = clamp01(1 - (avg - H[i]) * 1.5) * 255;
    }
  }
}

function mkArray(data, n, layers, srgb, aniso) {
  const t = new THREE.DataArrayTexture(data, n, n, layers);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

/** Builds the opaque surface arrays. `tick` is awaited between layers so the loading bar can move. */
export async function buildSurfaceArrays(n, aniso, tick) {
  makeNoise(n);
  const L = LAYERS.length, sz = n * n * 4, alb = new Uint8Array(sz * L), nrm = new Uint8Array(sz * L), p = new Painter(n);
  for (let i = 0; i < L; i++) {
    LAYERS[i][3](p, new Rng(i * 31 + 7));
    packLayer(p, LAYERS[i][4], n, alb, nrm, sz * i);
    if (i % 4 === 3) await tick(i / L);
  }
  return { albedo: mkArray(alb, n, L, true, aniso), normal: mkArray(nrm, n, L, false, aniso) };
}

// ------------------------------------------------------------------ cut-outs (foliage, fences)
function leafCluster(p, R, cols, count, size, spread = 0.46, aspect = 0.5) {
  // leaves grow along curved twigs that radiate from the middle of the card: natural gaps, no blobs
  const twigs = []; for (let i = 0; i < 17; i++) { let a = (i / 17) * 6.283 + R.range(-0.2, 0.2), x = 0.5 + Math.cos(a) * 0.03, y = 0.5 + Math.sin(a) * 0.03; const pts = [], L = spread * R.range(0.7, 1), b = R.range(-1.3, 1.3); for (let k = 0; k <= 12; k++) { pts.push([x, y]); x += (Math.cos(a) * L) / 12; y += (Math.sin(a) * L) / 12; a += b / 12; } twigs.push(pts); for (let k = 0; k < 12; k++) p.line(...pts[k], ...pts[k + 1], 0.005 * (1 - k / 14), [62, 50, 36], [0.3, 0.9, 1]); }
  for (let i = 0; i < count; i++) {
    const T = R.pick(twigs), f = Math.pow(R.next(), 0.75) * 11.9, k = f | 0, u = f - k, t = i / count, off = R.range(0.3, 1) * size * 2.3, b = R.range(0, 6.283), x = T[k][0] + (T[k + 1][0] - T[k][0]) * u + Math.cos(b) * off, y = T[k][1] + (T[k + 1][1] - T[k][1]) * u + Math.sin(b) * off;
    if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue;
    const c = vary(R, R.pick(cols), 0.22).map((v) => v * (0.42 + 0.72 * t)), l = size * R.range(0.7, 1.25), w = l * aspect, d = b + R.range(-0.5, 0.5), cx = Math.cos(d), sx = Math.sin(d), q = (m, n) => [x + m * cx - n * sx, y + m * sx + n * cx];
    p.poly([q(-l, 0), q(-l * 0.35, w * 0.85), q(l * 0.3, w * 0.8), q(l, 0), q(l * 0.3, -w * 0.8), q(-l * 0.35, -w * 0.85)], c, [0.3 + 0.6 * t, 0.66, 1]);
    p.poly([q(-l, 0), q(-l * 0.35, w * 0.85), q(l * 0.3, w * 0.8), q(l, 0)], c.map((v) => v * 1.16), null);
  }
}
const CUTS = [
  ['bark', 1, 2, (p, R) => { p.reset([96, 84, 70], [0.4, 0.95, 1]); for (let i = 0; i < 500; i++) { const x = R.next(), y = R.next(); p.rect(x, y, R.range(0.004, 0.02), R.range(0.05, 0.25), vary(R, [104, 92, 76], 0.3), [R.range(0.2, 0.9), 0.95, 1]); } }, [96, 84, 70]],
  ['leafA', 1, 1, (p, R) => leafCluster(p, R, [[70, 86, 34], [82, 98, 40], [56, 74, 30], [92, 102, 46]], 1500, 0.0165, 0.45, 0.62), [60, 74, 30]],
  ['leafB', 1, 1, (p, R) => leafCluster(p, R, [[48, 62, 30], [60, 74, 34], [38, 54, 26], [70, 80, 40]], 2100, 0.0135, 0.45, 0.55), [44, 58, 27]],
  ['leafC', 1, 1, (p, R) => { leafCluster(p, R, [[88, 98, 46], [102, 110, 52], [74, 88, 38]], 1700, 0.0155, 0.45, 0.36); }, [78, 88, 40]],
  ['pine', 1, 1, (p, R) => { for (let i = 0; i < 46; i++) { const a = R.range(0, 6.283), r = Math.sqrt(R.next()) * 0.34, x = 0.5 + Math.cos(a) * r, y = 0.5 + Math.sin(a) * r, k = 0.5 + 0.6 * (i / 46); for (let j = 0; j < 46; j++) { const b = R.range(0, 6.283), l = R.range(0.06, 0.13); p.line(x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, 0.0045, vary(R, [46, 62, 36], 0.22).map((v) => v * k), [0.3 + 0.6 * k, 0.7, 1]); } } }, [34, 47, 27]],
  ['palm', 1, 1, (p, R) => { for (let i = 0; i < 26; i++) { const x = 0.5 + R.range(-0.04, 0.04), e = R.range(-0.44, 0.44); p.poly([[x - 0.014, 1], [0.5 + e * 0.6 - 0.016, 0.45], [0.5 + e, 0.02], [0.5 + e * 0.6 + 0.016, 0.45], [x + 0.014, 1]], vary(R, [104, 126, 64], 0.25), [R.range(0.3, 0.9), 0.5, 1]); } }, [88, 108, 54]],
  ['tuft', 1, 1, (p, R) => { for (let i = 0; i < 170; i++) { const x = R.range(0.05, 0.95), h = Math.pow(R.next(), 0.7) * 0.8 + 0.16, b = R.range(-0.2, 0.2), c = vary(R, R.chance(0.24) ? [150, 138, 94] : R.chance(0.4) ? [108, 118, 60] : [84, 100, 47], 0.22); p.poly([[x - 0.0045, 1], [x + b * 0.35 - 0.0035, 1 - h * 0.55], [x + b, 1 - h], [x + b * 0.35 + 0.0035, 1 - h * 0.55], [x + 0.005, 1]], c.map((v) => v * (0.6 + 0.45 * h)), [R.range(0.3, 0.8), 0.9, 1]); } }, [70, 80, 40]],
  ['weeds', 1, 1, (p, R) => {
    for (let i = 0; i < 40; i++) { const x = R.range(0.08, 0.92), h = R.range(0.35, 0.95), b = R.range(-0.1, 0.1); p.line(x, 1, x + b, 1 - h, 0.0045, vary(R, [70, 84, 40], 0.2), [0.5, 0.8, 1]); for (let k = 0; k < 5; k++) { const t = R.range(0.1, 0.8); p.blob(R, x + b * t + R.range(-0.03, 0.03), 1 - h * t, 0.014, vary(R, [66, 84, 38], 0.2), [0.6, 0.7, 1], 6, 0.5); } const fc = R.pick([[142, 78, 128], [190, 164, 66], [200, 196, 180], [134, 80, 120]]); for (let k = 0; k < 10; k++) p.blob(R, x + b + R.range(-0.018, 0.018), 1 - h + k * 0.011, 0.0075, vary(R, fc, 0.2), [0.9, 0.7, 1], 6); }
  }, [66, 80, 38]],
  ['reeds', 1, 1, (p, R) => { for (let i = 0; i < 120; i++) { const x = 0.5 + (R.next() + R.next() + R.next() - 1.5) * 0.52, h = R.range(0.3, 0.98) * (1 - Math.pow(Math.min(1, Math.abs(x - 0.5) * 2.1), 2) * 0.62), b = (x - 0.5) * 0.18 + R.range(-0.06, 0.06); p.line(x, 1, x + b, 1 - h, 0.006, vary(R, R.chance(0.4) ? [112, 118, 62] : [138, 122, 82], 0.22), [R.range(0.3, 0.8), 0.9, 1]); if (R.chance(0.4)) p.rect(x + b - 0.009, 1 - h - 0.01, 0.018, 0.09, [120, 96, 66], [0.9, 0.9, 1]); } }, [150, 134, 88]],
  ['palisade', 2, 2, (p) => { for (let i = 0; i < 13; i++) { const x = i / 13 + 0.014; p.poly([[x, 1], [x, 0.07], [x + 0.022, 0.0], [x + 0.044, 0.07], [x + 0.044, 1]], [150, 154, 152], [0.8, 0.5, 1]); p.rect(x + 0.018, 0.07, 0.008, 0.93, [112, 116, 114], [0.4, 0.5, 1]); } for (const y of [0.18, 0.84]) p.rect(0, y, 1, 0.035, [136, 140, 138], [0.6, 0.5, 1]); }, [140, 144, 142]],
  ['railing', 2, 1.2, (p) => { for (let i = 0; i < 16; i++) { const x = (i + 0.3) / 16; p.rect(x, 0.05, 0.015, 0.95, [236, 236, 236], [0.7, 0.45, 1]); p.poly([[x - 0.008, 0.07], [x + 0.0075, 0.0], [x + 0.023, 0.07]], [236, 236, 236], [0.9, 0.45, 1]); } for (const y of [0.11, 0.9]) p.rect(0, y, 1, 0.045, [226, 226, 226], [0.85, 0.45, 1]); }, [220, 220, 220]],
  ['mesh', 1.2, 1.2, (p) => { for (let i = -12; i < 24; i++) { p.line(i / 12, 0, i / 12 + 1, 1, 0.009, [164, 170, 168], [0.6, 0.5, 1]); p.line(i / 12, 1, i / 12 + 1, 0, 0.009, [150, 156, 154], [0.6, 0.5, 1]); } p.rect(0, 0, 1, 0.03, [140, 146, 144], [0.9, 0.5, 1]); }, [150, 156, 154]],
  ['seafence', 2, 1.1, (p) => { for (const y of [0.03, 0.34, 0.64]) p.rect(0, y, 1, 0.045, [228, 232, 234], [0.7, 0.4, 1]); p.rect(0.0, 0, 0.04, 1, [228, 232, 234], [0.9, 0.4, 1]); p.rect(0.5, 0, 0.03, 1, [228, 232, 234], [0.9, 0.4, 1]); }, [210, 214, 216]],
  ['lattice', 2, 2, (p) => { p.rect(0, 0, 1, 0.07, [170, 176, 176], [0.8, 0.5, 1]); p.rect(0, 0.93, 1, 0.07, [170, 176, 176], [0.8, 0.5, 1]); for (const [a, b, c, d] of [[0, 1, 0.5, 0], [0.5, 0, 1, 1], [0, 0, 0.5, 1], [0.5, 1, 1, 0]]) p.line(a, b, c, d, 0.05, [164, 170, 170], [0.6, 0.5, 1]); p.rect(0, 0, 0.05, 1, [170, 176, 176], [0.9, 0.5, 1]); p.rect(0.48, 0, 0.05, 1, [170, 176, 176], [0.9, 0.5, 1]); }, [160, 166, 166]],
  ['hedgecut', 1.6, 1.6, (p, R) => { p.rect(0, 0.16, 1, 0.84, [28, 38, 17], [0.3, 0.9, 1]); for (let i = 0; i < 2200; i++) { const t = i / 2200, y = R.range(0.1, 1); if (y < 0.18 && R.chance(0.5)) continue; p.blob(R, R.next(), y, R.range(0.012, 0.024), vary(R, R.pick([[50, 66, 28], [64, 80, 34], [40, 56, 24]]), 0.22).map((v) => v * (0.4 + 0.7 * t)), [0.2 + 0.7 * t, 0.72, 1], 5, 0.7); } }, [58, 80, 32]],
];
export const CUT = {}, CUTTILE = [];
CUTS.forEach(([name, w, h], i) => { CUT[name] = i; CUTTILE[i] = [w, h]; });

export async function buildCutArrays(n, aniso, tick) {
  const L = CUTS.length, sz = n * n * 4, alb = new Uint8Array(sz * L), nrm = new Uint8Array(sz * L), p = new Painter(n);
  for (let i = 0; i < L; i++) {
    p.reset(CUTS[i][4], [0, 0.9, 0]);
    CUTS[i][3](p, new Rng(i * 17 + 5));
    packLayer(p, { a: 0.1, h: 0.02, bump: 1.3 }, n, alb, nrm, sz * i);
    if (i % 5 === 4) await tick(i / L);
  }
  return { albedo: mkArray(alb, n, L, true, aniso), normal: mkArray(nrm, n, L, false, aniso) };
}

// ------------------------------------------------------------------ misc single textures
/** Tileable water normal map built from summed directional sines + noise. */
export function buildWaterNormals(n = 256) {
  const R = new Rng(9), H = new Float32Array(n * n), waves = [];
  for (let i = 0; i < 46; i++) { const k = Math.pow(R.next(), 1.6) * 24 + 1.5, a = R.range(-1.1, 1.1); waves.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), R.range(0, 6.283), 1 / Math.pow(k, 1.05)]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let h = 0; for (const w of waves) h += (1 - Math.abs(Math.sin(((x / n) * w[0] + (y / n) * w[1]) * 3.14159 + w[2]))) * w[3]; H[y * n + x] = h; }
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, nx = (H[y * n + ((x + n - 1) % n)] - H[y * n + ((x + 1) % n)]) * 1.5, ny = (H[((y + n - 1) % n) * n + x] - H[((y + 1) % n) * n + x]) * 1.5, l = 1 / Math.hypot(nx, ny, 1);
    d[i * 4] = (nx * l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (ny * l * 0.5 + 0.5) * 255; d[i * 4 + 2] = clamp01(H[i] / 3.4) * 255; d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** RGBA smooth noise texture used for cloud shadows, puddles, macro variation. */
export function buildNoiseTexture(n = 256) {
  const R = new Rng(4), d = new Uint8Array(n * n * 4);
  for (let ch = 0; ch < 4; ch++) {
    const f0 = [3, 7, 15, 31][ch], acc = new Float32Array(n * n); let tot = 0;
    for (let o = 0, f = f0, a = 1; o < 4 && f < n; o++, f *= 2, a *= 0.52) {
      const L = new Float32Array(f * f).map(() => R.next()); tot += a;
      for (let y = 0; y < n; y++) { const fy = (y / n) * f, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % f; for (let x = 0; x < n; x++) { const fx = (x / n) * f, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f; acc[y * n + x] += a * ((L[y0 * f + x0] * (1 - sx) + L[y0 * f + x1] * sx) * (1 - sy) + (L[y1 * f + x0] * (1 - sx) + L[y1 * f + x1] * sx) * sy); } }
    }
    for (let i = 0; i < n * n; i++) d[i * 4 + ch] = clamp01((acc[i] / tot - 0.5) * 1.7 + 0.5) * 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
