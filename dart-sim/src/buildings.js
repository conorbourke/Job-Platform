// Procedural Dublin architecture. Every function draws in a local frame: x in [0,w] along the street,
// z = 0 is the front face (looking towards +z), the body extends to z = -dep, y = 0 is street level.
import { RECT, SHOPS, PUBS } from './signs.js';

const DOORS = [0xb3262e, 0x1f5f9e, 0x2b7a4b, 0xe0b82e, 0x5b2a6e, 0x16181c, 0xd85f8c, 0x1b8a8f, 0xc8501e, 0x3a4a8c];
const STUCCO = [0xf4f1e8, 0xe9dfc6, 0xd7e2e6, 0xf0d9c8, 0xe6e9d8, 0xcfdbe6, 0xf3e6b8, 0xe8cfd2, 0xffffff];
const DASH = [0xffffff, 0xf3ead8, 0xe6ddca, 0xece9e2, 0xf5f0dc, 0xdfe3e2];
const F0 = -3; // foundations

function door(b, x, y, z, w, h, col, lit = 0.25) { b.m('door', col, lit); b.quad(x, y, z, x + w, y, z, x + w, y + h, z, x, y + h, z); }
export function chimney(b, x, z, y0, y1, wall, tint, pots = 2, along = true) {
  const a = along ? 0.28 : 0.5, c = along ? 0.55 : 0.28;
  b.m(wall, tint); b.box(x - a, y0, z - c, x + a, y1, z + c, 0b11111); b.m('concrete', 0xd8d2c4); b.box(x - a - 0.06, y1, z - c - 0.06, x + a + 0.06, y1 + 0.1, z + c + 0.06, 0b11111);
  b.m('brickred', 0xe0a080); for (let i = 0; i < pots; i++) { const t = pots > 1 ? (i / (pots - 1) - 0.5) * 1.3 : 0; b.cyl(x + (along ? 0 : t * a), y1 + 0.1, z + (along ? t * c : 0), 0.12, y1 + 0.55, 0.1, 6, false); }
}
function bay(b, x0, x1, y0, y1, dz, layer, tint, nv, roofCol) {
  const s = dz * 0.8; b.m(layer, tint);
  b.facade(x0 + s, dz, x1 - s, dz, y0, y1, 1, nv); b.quad(x0, y0, 0.01, x0 + s, y0, dz, x0 + s, y1, dz, x0, y1, 0.01, 0.25, 0, 0.75, nv); b.quad(x1 - s, y0, dz, x1, y0, 0.01, x1, y1, 0.01, x1 - s, y1, dz, 0.25, 0, 0.75, nv);
  b.m('slate', roofCol || 0xffffff); b.quad(x0 + s, y1, dz, x1 - s, y1, dz, x1 - s, y1 + 0.5, 0, x0 + s, y1 + 0.5, 0, 0, 0, 1, 0.3); b.tri3(x0, y1, 0, x0 + s, y1, dz, x0 + s, y1 + 0.5, 0, 0, 0, 0.3, 0, 0.3, 0.3); b.tri3(x1 - s, y1, dz, x1, y1, 0, x1 - s, y1 + 0.5, 0, 0, 0, 0.3, 0, 0, 0.3);
}

/** One terraced house; neighbours share party walls. */
export function terrace(b, sg, R, w, dep, o) {
  const fh = o.fh || (o.style === 'georgian' ? 3.4 : o.style === 'stucco' ? 3.2 : 3.0), n = o.floors, H = fh * n, lay = { georgian: 'f_georgian', victorian: 'f_victorian', stucco: 'f_stucco' }[o.style], wall = o.style === 'stucco' ? 'dash' : o.style === 'georgian' ? 'brickbrown' : 'brickred';
  const tint = o.tint ?? 0xffffff, mods = Math.max(2, Math.round(w / 2.9)); b.seed = R.int(0, 255);
  const base = o.base ?? 0.35;
  b.m('granite', 0xffffff, 0.1, 0.9); b.wall(0, 0, w, 0, F0, base);
  b.m(lay, tint, 0.12).ao(0.72, 1); b.facade(0, 0, w, 0, base, base + H, mods, n);
  b.m(lay, tint); b.facade(w, -dep, 0, -dep, base, base + H, mods, n); b.m(wall, tint); b.wall(w, 0, w, -dep, F0, base + H); b.wall(0, -dep, 0, 0, F0, base + H);
  const mw = w / mods, dm = o.flip ? mods - 1 : 0, dx = dm * mw;
  // door bay covers the ground-floor window module
  if (o.shop != null) {
    b.m('f_shop', STUCCO[R.int(0, 8)], 0.35); b.facade(0.05, 0.06, w - 0.05, 0.06, 0.02, fh, Math.max(1, Math.round(w / 4.6)), 1); b.m('plain', 0x555555); b.top(0, -0.1, w, 0.06, fh + 0.005);
    sg.sign(o.pub ? 'pub' + (o.shop % PUBS.length) : 'shop' + (o.shop % SHOPS.length), w / 2, fh - 0.42, 0.1, Math.min(w - 0.5, 5), 0, 0.12, false, 0.62);
    if (R.chance(0.35)) { b.m('plain', R.pick([0xa83232, 0x2f5d3a, 0x27466b, 0xd8b04a])); b.quad(0.4, fh - 0.95, 1.5, w - 0.4, fh - 0.95, 1.5, w - 0.4, fh - 0.55, 0.1, 0.4, fh - 0.55, 0.1); b.quad(w - 0.4, fh - 0.96, 1.5, 0.4, fh - 0.96, 1.5, 0.4, fh - 0.56, 0.1, w - 0.4, fh - 0.56, 0.1); }
  } else {
    b.m(wall, tint, 0.15, 0.85); b.quad(dx + 0.02, base, 0.03, dx + mw - 0.02, base, 0.03, dx + mw - 0.02, base + fh - 0.12, 0.03, dx + 0.02, base + fh - 0.12, 0.03, 0, 0, mw / b.tw, fh / b.th);
    b.m('plain', 0xefeae0, 0.2); b.box(dx + mw / 2 - 0.78, base, 0.02, dx + mw / 2 + 0.78, base + 2.85, 0.09, 0b11101); door(b, dx + mw / 2 - 0.55, base, 0.1, 1.1, 2.65, R.pick(DOORS), 0.35);
    b.m('granite', 0xffffff, 0.2); const st = Math.max(1, Math.round(base / 0.18)); for (let i = 0; i < st; i++) b.box(dx + mw / 2 - 0.9, -0.1, 0.02, dx + mw / 2 + 0.9, base - (i * base) / st, 0.45 + i * 0.32, 0b11101);
    if (o.bay) { const bx = o.flip ? 0 : mw; bay(b, bx + 0.15, bx + mw * Math.max(1, mods - 1) - 0.15, base, base + fh * (o.bay2 ? 2 : 1) - 0.1, 0.75, lay, tint, o.bay2 ? 2 : 1); }
  }
  const top = base + H;
  if (o.style === 'georgian' || o.parapet) {
    b.m('granite', 0xffffff); b.box(0, top, -0.25, w, top + 0.18, 0.08, 0b11101); b.m(wall, tint); b.box(0, top + 0.18, -0.3, w, top + 1.0, 0, 0b10011); b.m('slate'); b.gable(0, -dep, w, -0.3, top, 1.9, 0);
    chimney(b, w, -dep * 0.45, top, top + 3, wall, tint, 4);
  } else {
    const rh = o.roof ?? dep * 0.42; b.m(o.tile ? 'tile' : 'slate', o.roofTint ?? 0xffffff); b.gable(0, -dep, w, 0, top, rh, 0.25, null);
    b.m(wall, tint); for (const X of [[w, 1], [0, -1]]) { const x = X[0]; X[1] > 0 ? b.tri3(x, top, 0, x, top, -dep, x, top + rh, -dep / 2, 0, 0, dep / b.tw, 0, dep / 2 / b.tw, rh / b.th) : b.tri3(x, top, -dep, x, top, 0, x, top + rh, -dep / 2, 0, 0, dep / b.tw, 0, dep / 2 / b.tw, rh / b.th); }
    chimney(b, w, -dep * 0.5, top + rh * 0.4, top + rh + 1.15, wall, tint, 4); b.m('plain', 0x2a2c2e); b.box(0, top - 0.12, 0.1, w, top + 0.02, 0.24, 0b100011); b.box(0.06, 0, 0.02, 0.16, top, 0.12, 0b1101);
  }
  // back return
  if (o.rear !== false && R.chance(0.72)) backReturn(b, R, w, dep, base, fh, n, lay, wall, tint);
}

function backReturn(b, R, w, dep, base, fh, n, lay, wall, tint) {
  const fl = Math.max(1, n - 1), rw = Math.min(3.1, w * 0.52), rd = 3.6 + R.range(0, 2.2), z0 = -dep - rd, yt = base + fh * fl, rise = 1.15; b.m(wall, tint); b.wall(0, z0, 0, -dep, F0, yt); b.wall(rw, -dep, rw, z0, F0, base + 0.02); b.wall(rw, z0, 0, z0, F0, yt);
  b.m(lay, tint); b.facade(rw, -dep, rw, z0, base, yt, 2, fl); // side windows look into the yard
  b.m(wall, tint); b.quad(rw, yt, z0, 0, yt, z0, 0, yt + rise, z0, rw, yt + 0.02, z0, 0, 0, rw / b.tw, rise / b.th); b.wall(0, z0, 0, -dep, yt, yt + rise);
  b.m('plain', 0xe8e8e4, 0.1); const sash = (x, y, ww, hh) => { b.m('granite', 0xffffff); b.box(x - 0.08, y - 0.12, z0 - 0.07, x + ww + 0.08, y, z0, 31); b.m('plain', 0xf0f0ec, 0.1); b.box(x - 0.05, y, z0 - 0.03, x + ww + 0.05, y + hh + 0.05, z0, 31); b.m('plain', 0x161c20, 0.05); b.box(x, y + 0.05, z0 - 0.04, x + ww, y + hh / 2 - 0.03, z0, 31); b.box(x, y + hh / 2 + 0.03, z0 - 0.04, x + ww, y + hh, z0, 31); };
  for (let i = 0; i < fl; i++) if (i || R.chance(0.6)) sash(rw * 0.3, base + i * fh + 0.95, rw * 0.38, 1.45); b.m('slate'); b.quad(rw + 0.18, yt - 0.06, -dep, rw + 0.18, yt - 0.06, z0 - 0.15, -0.05, yt + rise + 0.03, z0 - 0.15, -0.05, yt + rise + 0.03, -dep, 0, 0, rd / b.tw, 0, rd / b.tw, (rw + 0.3) / b.th, 0, (rw + 0.3) / b.th);
  b.m('plain', 0x1e2022); b.box(rw + 0.1, yt - 0.14, z0 - 0.1, rw + 0.22, yt - 0.03, -dep, 31); b.cyl(rw + 0.14, 0, z0 + 0.12, 0.05, yt - 0.1, 0.05, 6, false); if (R.chance(0.55)) chimney(b, 0.3, z0 + 0.5, yt + rise * 0.5, yt + rise + 0.9, wall, tint, 2);
  if (R.chance(0.35)) { const x0 = rw + 0.05, x1 = w - 0.1, zz = -dep - 2.6; b.m('plain', 0xf2f2ee, 0.1); b.box(x0, F0, zz, x1, base + 0.5, -dep, 31); b.m('f_glass', 0xe8f0f0); b.facade(x1, zz, x0, zz, base + 0.5, base + 2.3, 3, 1); b.m('plain', 0x9fb4bc, 0.2); b.quad(x1, base + 3, -dep, x1, base + 2.3, zz - 0.1, x0, base + 2.3, zz - 0.1, x0, base + 3, -dep); } // little conservatory
}

/** Pair of semi-detached houses, the default Dublin suburb. */
export function semi(b, R, w, dep, o = {}) {
  const fh = 2.75, H = 5.6, half = w / 2, c0 = R.pick(DASH), c1 = R.chance(0.6) ? c0 : R.pick(DASH), brick = R.chance(0.65);
  for (const k of [0, 1]) {
    const x0 = k * half, x1 = x0 + half, col = k ? c1 : c0, dx = k ? x1 - 1.75 : x0 + 0.45; b.seed = R.int(0, 255);
    b.m(brick ? 'brickred' : 'dash', brick ? 0xffffff : col, 0.08).ao(0.75, 1); b.wall(x0, 0, x1, 0, F0, fh); b.m('dash', col); b.wall(x0, 0, x1, 0, fh, H);
    b.m('f_semiup', col, 0.06); b.facade(k ? x0 + 0.5 : x1 - 3.3, 0.02, k ? x0 + 3.3 : x1 - 0.5, 0.02, fh + 0.1, H - 0.05, 1, 1);
    // box bay on the ground floor
    const bx0 = k ? x0 + 0.5 : x1 - 3.3, bx1 = bx0 + 2.8; bay(b, bx0, bx1, 0.02, fh - 0.1, 0.55, brick ? 'f_semidn' : 'f_semiup', brick ? 0xffffff : col, 1, 0xd8b0a0);
    b.m('plain', 0xf2f0ea, 0.1); b.box(dx - 0.18, 0, 0.0, dx + 1.38, 2.55, 0.06, 0b11101); door(b, dx, 0.08, 0.08, 1.15, 2.3, R.pick(DOORS), 0.3);
    b.m('plain', 0xeae6dc); b.box(dx - 0.35, 2.55, 0, dx + 1.55, 2.68, 0.85, 0b111101); b.m('concrete'); b.box(dx - 0.3, -0.2, 0, dx + 1.5, 0.07, 1.0, 0b11101);
  }
  b.m('dash', c1); b.wall(w, 0, w, -dep, F0, H); b.m('dash', c0); b.wall(0, -dep, 0, 0, F0, H);
  b.m('f_semiup', c0); b.facade(w, -dep, 0, -dep, 0.1, H, 4, 2); b.m('dash', c0); b.wall(w, -dep, 0, -dep, F0, 0.1);
  b.m(R.chance(0.6) ? 'tile' : 'slate', R.pick([0xffffff, 0xe8d8d0, 0xd0c8c4])); if (R.chance(0.75)) b.hip(0, -dep, w, 0, H, 2.9, 0.45); else b.gable(0, -dep, w, 0, H, 3, 0.4, 'dash', c0);
  chimney(b, half, -dep * 0.5, H + 1.7, H + 4.0, brick ? 'brickred' : 'dash', brick ? 0xffffff : c0, 4, false);
  if (o.ext && R.chance(0.5)) { b.m('dash', c1); b.box(w, F0, -dep + 1, w + 2.6, 2.6, -0.5, 0b10111); b.m('garage', R.pick([0xffffff, 0x7c8c84, 0x9aa4ac, 0x6c4a3a])); b.facade(w + 0.2, -0.48, w + 2.4, -0.48, 0, 2.15, 1, 1); }
}

export function villa(b, R, w, dep, o = {}) {
  const st = R.chance(0.6), col = R.pick(STUCCO), fh = 3.2, n = R.chance(0.75) ? 2 : 3, H = fh * n + 0.4; b.seed = R.int(0, 255);
  const L = st ? 'f_stucco' : 'f_victorian', W = st ? 'dash' : 'brickred', c = st ? col : 0xffffff, mu = Math.round(w / 2.9), md = Math.round(dep / 3);
  b.m('granite'); b.box(0, F0 - 3, -dep, w, 0.4, 0, 0b1111); b.m(L, c, 0.08).ao(0.75, 1); b.facade(0, 0, w, 0, 0.4, H, mu, n); b.facade(w, -dep, 0, -dep, 0.4, H, mu, n); b.facade(w, 0, w, -dep, 0.4, H, md, n); b.facade(0, -dep, 0, 0, 0.4, H, md, n);
  b.m('plain', 0xf4f1ea); b.box(-0.2, H, -dep - 0.2, w + 0.2, H + 0.25, 0.2, 0b101111); b.m('slate'); b.hip(0, -dep, w, 0, H + 0.25, 2.6, 0.5);
  chimney(b, w * 0.22, -dep / 2, H + 1, H + 3.9, W, c, 3); chimney(b, w * 0.78, -dep / 2, H + 1, H + 3.9, W, c, 3);
  const dx = w / 2 - 0.6; b.m('plain', 0xf0ece2, 0.2); b.box(dx - 0.9, 0.2, 0, dx + 2.1, 3.1, 0.05, 1 | 4 | 8); door(b, dx, 0.3, 0.07, 1.2, 2.6, R.pick(DOORS), 0.4); for (const x of [dx - 0.8, dx + 2.0]) b.cyl(x, 0, 1.3, 0.14, 3.0, 0.12, 8, false); b.m('plain', 0xf4f1ea); b.box(dx - 1.1, 3.0, 0, dx + 2.3, 3.35, 1.6, 0b111101); b.m('granite'); b.box(dx - 1.1, -0.6, 0, dx + 2.3, 0.28, 1.7, 0b11101);
  if (R.chance(0.6)) bay(b, 0.5, 3.9, 0.4, fh * 2, 0.9, L, c, 2);
}

export function apartments(b, R, w, dep, n, o = {}) {
  const lay = o.lay || R.pick(['f_apt', 'f_apt2', 'f_apt']), fh = 3, H = fh * n, wl = lay === 'f_apt' ? 'brickyel' : 'dash', tint = o.tint ?? R.pick([0xffffff, 0xf1e6d6, 0xd9d4cc]); b.seed = R.int(0, 255);
  const mu = Math.max(2, Math.round(w / 3.6)), md = Math.max(2, Math.round(dep / 3.6)), mw = w / mu; b.m('concrete'); b.box(0, F0, -dep, w, 0, 0, 0b1111);
  b.m(lay, tint, 0.06).ao(0.75, 1); b.facade(0, 0, w, 0, 0, H, mu, n); b.facade(w, -dep, 0, -dep, 0, H, mu, n); b.facade(w, 0, w, -dep, 0, H, md, n); b.facade(0, -dep, 0, 0, 0, H, md, n);
  b.m('tarmacplat'); b.top(0, -dep, w, 0, H + 0.3); b.m('metal', 0xb0b4b6); b.box(0, H, -0.25, w, H + 0.8, 0, 0b10011); b.box(0, H, -dep, w, H + 0.8, -dep + 0.25, 0b10011); b.box(0, H, -dep, 0.25, H + 0.8, 0, 0b11100); b.box(w - 0.25, H, -dep, w, H + 0.8, 0, 0b11100);
  for (const [z, d] of [[0, 1], [-dep, -1]]) for (let f = 1; f < n; f++) for (let i = 0; i < mu; i++) if ((i + f * (o.stag ? 1 : 0)) % 2 === 0) {
    const x0 = i * mw + 0.15, x1 = x0 + mw * 0.66, y = f * fh, z1 = z + d * 1.45, a = Math.min(z, z1), c = Math.max(z, z1);
    b.m('concrete', 0xe8e6e0); b.box(x0, y - 0.18, a, x1, y + 0.02, c); b.m('f_glass', 0xb8ccd0); b.seed = 0; const g = (p, q, r, s) => { b.quad(p, y, q, r, y, s, r, y + 1.05, s, p, y + 1.05, q, 0.05, 0.3, 0.45, 0.7); b.quad(r, y, s, p, y, q, p, y + 1.05, q, r, y + 1.05, s, 0.05, 0.3, 0.45, 0.7); }; g(x0, z1, x1, z1); g(x0, z, x0, z1); g(x1, z, x1, z1); b.m('metal', 0x888c90); b.box(x0, y + 1.05, z1 - 0.03, x1, y + 1.11, z1 + 0.03, 0b110011);
  }
  b.m('corrugated', 0x9aa0a4); b.box(w * 0.4, H + 0.3, -dep * 0.65, w * 0.4 + 3.5, H + 2.6, -dep * 0.35, 0b11111);
}

export function office(b, sg, R, w, dep, n, o = {}) {
  const lay = o.lay || R.pick(['f_glass', 'f_glass', 'f_ribbon', 'f_grid', 'f_seventies']), fh = 3.6, H = fh * n, tint = o.tint ?? (lay === 'f_glass' ? R.pick([0xffffff, 0xd8ecf0, 0xe6f2e6]) : R.pick([0xffffff, 0xf0e8dc, 0xdedbd4])); b.seed = R.int(0, 255);
  const mu = Math.max(2, Math.round(w / 3.1)), md = Math.max(2, Math.round(dep / 3.1)), g = 4.4;
  b.m('concrete'); b.box(0, F0, -dep, w, 0, 0, 0b1111); b.m('f_terminal', 0xffffff, 0.15).ao(0.6, 0.8);
  const i0 = 0.8; b.facade(i0, -i0, w - i0, -i0, 0, g, Math.round(w / 4), 1); b.facade(w - i0, -dep + i0, i0, -dep + i0, 0, g, Math.round(w / 4), 1); b.facade(w - i0, -i0, w - i0, -dep + i0, 0, g, Math.round(dep / 4), 1); b.facade(i0, -dep + i0, i0, -i0, 0, g, Math.round(dep / 4), 1);
  b.m('concrete', 0xc8c6c0); b.under(0, -dep, w, 0, g); for (let i = 0; i <= Math.round(w / 7); i++) for (const z of [-0.35, -dep + 0.35]) { const x = 0.35 + (i * (w - 0.7)) / Math.round(w / 7); b.box(x - 0.3, 0, z - 0.3, x + 0.3, g, z + 0.3, 0b1111); }
  const setb = n > 6 && R.chance(0.5), n1 = setb ? n - 2 : n - 1, sec = (x0, z0, x1, z1, y0, m2) => { const y1 = y0 + m2 * fh; b.m(lay, tint).ao(0.85, 1); const a = Math.round((x1 - x0) / 3.1), d = Math.round((z1 - z0) / 3.1); b.facade(x0, z1, x1, z1, y0, y1, a, m2); b.facade(x1, z0, x0, z0, y0, y1, a, m2); b.facade(x1, z1, x1, z0, y0, y1, d, m2); b.facade(x0, z0, x0, z1, y0, y1, d, m2); b.m('tarmacplat'); b.top(x0, z0, x1, z1, y1); b.m('metal', 0xa0a6aa); b.box(x0, y1, z1 - 0.2, x1, y1 + 0.9, z1, 0b10011); b.box(x0, y1, z0, x1, y1 + 0.9, z0 + 0.2, 0b10011); b.box(x0, y1, z0, x0 + 0.2, y1 + 0.9, z1, 0b11100); b.box(x1 - 0.2, y1, z0, x1, y1 + 0.9, z1, 0b11100); return y1; };
  let y = sec(0, -dep, w, 0, g, n1); if (setb) y = sec(3, -dep + 3, w - 3, -3, y, 2);
  b.m('corrugated', 0x8c9296); b.box(w * 0.3, y, -dep * 0.7, w * 0.7, y + 2.4, -dep * 0.35, 0b11111); b.m('metal', 0xb8bcc0); for (let i = 0; i < 3; i++) b.box(w * 0.12 + i * 2, y, -dep * 0.4, w * 0.12 + i * 2 + 1.3, y + 1.2, -dep * 0.4 + 1.6, 0b11111);
  if (o.sign) sg.sign('office', w * 0.3, y + 1.4, 0.05, 7, 0, 0.7);
}

export function shed(b, R, w, dep, h) {
  const c = R.pick([0xffffff, 0xb9c6cc, 0x9fb0a6, 0xc9bfae, 0x8ea4b8]); b.seed = R.int(0, 255); b.m('f_ware', c).ao(0.75, 1); const mu = Math.round(w / 5), md = Math.round(dep / 5);
  b.facade(0, 0, w, 0, -1, h, mu, 1); b.facade(w, -dep, 0, -dep, -1, h, mu, 1); b.facade(w, 0, w, -dep, -1, h, md, 1); b.facade(0, -dep, 0, 0, -1, h, md, 1); b.m('corrugated', R.pick([0xc8ccce, 0xa8b0b2, 0x9a8f86])); b.gable(0, -dep, w, 0, h, Math.min(3, dep * 0.12), 0.3, 'f_ware', c);
  b.m('garage', 0x9aa6ac); for (let i = 0; i < Math.floor(w / 12); i++) b.facade(4 + i * 12, 0.03, 8 + i * 12, 0.03, 0, 4, 1, 1);
}
/** Cheap distant house / block used for the city-wide backfill. */
export function lowHouse(b, R, w, dep, n, kind) {
  b.seed = R.int(0, 255);
  if (kind === 'block') { const lay = R.pick(['f_georgian', 'f_ribbon', 'f_seventies', 'f_grid', 'f_victorian', 'f_glass', 'f_apt']), H = n * 3.4; b.m(lay, R.pick([0xffffff, 0xe9e0d2, 0xd6d2ca]), 0.06).ao(0.7, 1); const a = Math.round(w / 3), d = Math.round(dep / 3); b.facade(0, 0, w, 0, 0, H, a, n); b.facade(w, -dep, 0, -dep, 0, H, a, n); b.facade(w, 0, w, -dep, 0, H, d, n); b.facade(0, -dep, 0, 0, 0, H, d, n); b.m(R.chance(0.5) ? 'tarmacplat' : 'slate'); if (R.chance(0.5)) b.top(0, -dep, w, 0, H); else b.hip(0, -dep, w, 0, H, 2.5, 0.2); return; }
  const H = n * 2.8; b.m('f_semiup', R.pick(DASH), 0.08).ao(0.75, 1); b.facade(0, 0, w, 0, 0, H, Math.round(w / 3.2), n); b.facade(w, -dep, 0, -dep, 0, H, Math.round(w / 3.2), n); b.m('dash', R.pick(DASH)); b.wall(w, 0, w, -dep, 0, H); b.wall(0, -dep, 0, 0, 0, H); b.m(R.chance(0.5) ? 'tile' : 'slate', R.pick([0xffffff, 0xe0d4cc])); b.hip(0, -dep, w, 0, H, 2.6, 0.35);
  b.m('brickred'); b.box(w / 2 - 0.4, H + 1.4, -dep / 2 - 0.3, w / 2 + 0.4, H + 3.4, -dep / 2 + 0.3, 0b1111);
}
export { DOORS, STUCCO, DASH, F0 };
