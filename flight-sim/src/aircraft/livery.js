// Airline paint schemes drawn in code onto a fuselage wrap (u = nose->tail, v = bottom, left, top, right, bottom) and fin panel.
import * as THREE from 'three';
import { section } from './geom.js';
import { clamp, lerp } from '../core/math.js';

const LEN = 39.47;
export const AIRLINES = {
  RYR: { name: 'Ryanair', call: 'Ryanair', title: 'RYANAIR', text: '#0b2f83', font: '900 %px "Arial Black",Arial,Helvetica,sans-serif', size: 1.72, at: 7.1, sp: .16, ty: 1.24, belly: '#0a2e82', line: '#f2c62c', fin: '#0a2e82', eng: [.04, .17, .5], tip: [.04, .17, .5], logo: 'harp', sweep: true },
  EIN: { name: 'Aer Lingus', call: 'Shamrock', title: 'Aer Lingus', text: '#00576a', font: '700 %px Georgia,"Times New Roman",serif', size: 1.75, at: 7.6, sp: 0, belly: '#ffffff', line: null, fin: '#00576a', eng: [.93, .94, .95], tip: [0, .36, .42], logo: 'shamrock', sweep: true },
  EZY: { name: 'easyJet', call: 'Easy', title: 'easyJet', text: '#ff6600', font: '900 %px "Arial Black",Arial,sans-serif', size: 2.3, at: 8.2, sp: 0, belly: '#ffffff', line: null, fin: '#ff6600', eng: [1, .4, 0], tip: [1, .4, 0], logo: 'ej', sweep: true },
  EXS: { name: 'Jet2', call: 'Channex', title: 'Jet2', text: '#d5001c', font: 'italic 900 %px Arial,sans-serif', size: 2.9, at: 8.4, sp: 0, belly: '#b9bdc4', line: '#d5001c', fin: '#d5001c', eng: [.72, .74, .77], tip: [.84, 0, .1], logo: 'j2', sweep: true },
  BAW: { name: 'British Airways', call: 'Speedbird', title: 'BRITISH AIRWAYS', text: '#1d2a5c', font: '600 %px Georgia,serif', size: 1.05, at: 6.6, sp: .05, belly: '#1d2a5c', line: null, fin: '#ffffff', eng: [.11, .17, .36], tip: [.11, .17, .36], logo: 'ba' },
  TOM: { name: 'TUI', call: 'Tomjet', title: 'TUI', text: '#d40e14', font: '900 %px Arial,sans-serif', size: 2.4, at: 8, sp: .1, belly: '#70cbf4', line: null, fin: '#70cbf4', eng: [.44, .8, .96], tip: [.83, .05, .08], logo: 'tui', sweep: true },
  DLH: { name: 'Lufthansa', call: 'Lufthansa', title: 'Lufthansa', text: '#0a1d44', font: '700 %px Helvetica,Arial,sans-serif', size: 1.35, at: 7.2, sp: .02, belly: '#ffffff', line: null, fin: '#0a1d44', eng: [.93, .94, .95], tip: [.93, .94, .95], logo: 'crane', sweep: true },
  EAI: { name: 'Emerald Airlines', call: 'Gaelforce', title: 'Aer Lingus Regional', text: '#00576a', font: '700 %px Georgia,serif', size: 1.15, at: 7.6, sp: 0, belly: '#ffffff', line: null, fin: '#00576a', eng: [.93, .94, .95], tip: [0, .36, .42], logo: 'shamrock' },
  CGO: { name: 'Swift Cargo', call: 'Swiftair', title: 'CARGO', text: '#4d2a86', font: '900 %px Arial,sans-serif', size: 2, at: 8, sp: .2, belly: '#ffffff', line: null, fin: '#4d2a86', eng: [.9, .9, .92], tip: [1, .4, 0], logo: 'box', freight: true },
};

function logo(x, id, cx, cy, s, c2) { // centred on cx,cy with size s (px)
  x.save(); x.translate(cx, cy); x.lineCap = 'round'; x.lineJoin = 'round';
  if (id === 'harp') { // winged figure leaning into a harp
    x.fillStyle = x.strokeStyle = '#f2c62c'; x.scale(s / 100, s / 100);
    x.beginPath(); x.moveTo(-34, 44); x.bezierCurveTo(-26, 10, -14, -22, 4, -44); x.bezierCurveTo(10, -50, 18, -48, 18, -41); x.bezierCurveTo(17, -34, 9, -33, 6, -28); x.bezierCurveTo(-4, -6, -12, 18, -18, 46); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(2, -30); x.bezierCurveTo(22, -40, 32, -18, 52, -26); x.bezierCurveTo(44, -8, 24, -8, 8, -14); x.closePath(); x.fill(); x.beginPath(); x.arc(13, -52, 7.5, 0, 7); x.fill();
    x.lineWidth = 9; x.beginPath(); x.moveTo(48, -24); x.bezierCurveTo(40, 14, 14, 40, -26, 47); x.stroke(); x.lineWidth = 2.6; for (let i = 0; i < 7; i++) { const t = (i + 1) / 8; x.beginPath(); x.moveTo(lerp(6, 46, t), lerp(-16, -20, t)); x.lineTo(lerp(-20, 38, t), lerp(42, 2, t)); x.stroke(); }
  } else if (id === 'shamrock') { const leaf = (px, py, k, a) => { x.save(); x.translate(px, py); x.rotate(a); x.scale(k, k); for (let i = 0; i < 3; i++) { x.save(); x.rotate((i - 1) * 2.05); x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-22, -8, -22, -34, -8, -34); x.bezierCurveTo(-3, -34, 0, -30, 0, -26); x.bezierCurveTo(0, -30, 3, -34, 8, -34); x.bezierCurveTo(22, -34, 22, -8, 0, 0); x.fill(); x.restore(); } x.lineWidth = 4; x.strokeStyle = x.fillStyle; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(4, 16, 14, 26); x.stroke(); x.restore(); }; x.fillStyle = '#fff'; leaf(4, 10, s / 62, .15); x.fillStyle = '#7fc241'; leaf(-s * .30, s * .42, s / 130, -.2); leaf(s * .36, -s * .44, s / 160, .4);
  } else if (id === 'ej') { x.fillStyle = '#fff'; x.font = `900 ${s * .42}px "Arial Black",Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.rotate(-.05); x.fillText('easyJet', 0, 0);
  } else if (id === 'j2') { x.fillStyle = '#fff'; x.font = `italic 900 ${s * .7}px Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Jet2', 0, 0);
  } else if (id === 'ba') { const b = s; for (const [c, o, w] of [['#1d2a5c', .32, .34], ['#c8102e', -.06, .17], ['#1d2a5c', -.36, .10]]) { x.fillStyle = c; x.beginPath(); x.moveTo(-b, o * b + .28 * b); x.bezierCurveTo(-b * .3, o * b - .22 * b, b * .3, o * b + .3 * b, b, o * b - .25 * b); x.lineTo(b, (o + w) * b - .25 * b); x.bezierCurveTo(b * .3, (o + w) * b + .3 * b, -b * .3, (o + w) * b - .22 * b, -b, (o + w) * b + .28 * b); x.fill(); }
  } else if (id === 'tui') { x.strokeStyle = '#d40e14'; x.lineWidth = s * .13; x.beginPath(); x.moveTo(-s * .4, -s * .2); x.lineTo(-s * .05, -s * .2); x.moveTo(-s * .22, -s * .2); x.bezierCurveTo(-s * .22, s * .4, s * .28, s * .4, s * .28, -s * .2); x.stroke(); x.fillStyle = '#d40e14'; x.beginPath(); x.arc(s * .28, -s * .38, s * .09, 0, 7); x.fill();
  } else if (id === 'crane') { x.strokeStyle = '#fff'; x.lineWidth = s * .05; x.beginPath(); x.arc(0, 0, s * .42, 0, 7); x.stroke(); x.beginPath(); x.moveTo(-s * .3, s * .1); x.quadraticCurveTo(0, -s * .05, s * .28, -s * .22); x.moveTo(-s * .05, 0); x.lineTo(s * .05, s * .26); x.moveTo(-s * .02, 0); x.lineTo(s * .2, s * .14); x.stroke();
  } else if (id === 'box') { x.fillStyle = '#ff6600'; x.fillRect(-s * .35, -s * .18, s * .7, s * .36); x.fillStyle = '#fff'; x.font = `900 ${s * .2}px Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SWIFT', 0, 0); }
  x.restore();
}

export function paintFuselage(code, hi, reg = 'EI-DUB') {
  const A = AIRLINES[code], W = hi ? 4096 : 2048, H = hi ? 1024 : 512, k = W / LEN, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const e = document.createElement('canvas'); e.width = W / 2; e.height = H / 2; const g = e.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W / 2, H / 2);
  const ro = document.createElement('canvas'); ro.width = W / 2; ro.height = H / 2; const q = ro.getContext('2d'); q.fillStyle = 'rgb(0,74,0)'; q.fillRect(0, 0, W / 2, H / 2);
  // (s,y,side) -> canvas; v runs bottom(0) .. left(.25) .. top(.5) .. right(.75) .. bottom(1)
  const V = (s, y, side) => { const [, cy, hh] = section(s); const a = Math.asin(clamp((y - cy) / hh, -1, 1)) / Math.PI; const v = .25 + a * .5; return (side < 0 ? v : 1 - v) * H; };
  const P = (s, y, side) => [s * k, V(s, y, side)];
  const poly = (pts, side, col, ctx = x, sc = 1) => { ctx.fillStyle = col; ctx.beginPath(); pts.forEach(([s, y], i) => { const p = P(s, y, side); i ? ctx.lineTo(p[0] * sc, p[1] * sc) : ctx.moveTo(p[0] * sc, p[1] * sc); }); ctx.closePath(); ctx.fill(); };
  x.fillStyle = '#f3f5f7'; x.fillRect(0, 0, W, H);
  const edge = (s) => { let y = -1.02 - .10 * Math.sin(s * .2); if (A.sweep && s > 24) y += ((s - 24) / 11) ** 2 * 3.2; if (s < 3) y -= (3 - s) * .12; return y; };
  for (const side of [-1, 1]) { const top = [], bot = []; for (let s = 0; s <= LEN + .01; s += .25) { top.push([s, Math.min(edge(s), 2.2)]); bot.push([s, -2.3]); }
    if (A.line) { const l = top.map(([s, y]) => [s, y + .30 + Math.max(0, s - 24) * .02]); poly([...l, ...bot.slice().reverse()], side, A.line); }
    if (A.belly !== '#ffffff' || A.sweep) poly([...top.filter((p) => A.belly !== '#ffffff' || p[0] > 26), ...bot.filter((p) => A.belly !== '#ffffff' || p[0] > 26).reverse()], side, A.belly === '#ffffff' ? A.fin : A.belly); }
  // panel seams and grime
  x.strokeStyle = 'rgba(40,50,70,.11)'; x.lineWidth = Math.max(1, W / 3000); for (const s of [3.9, 7.1, 9.9, 13.2, 16.4, 19.8, 23.1, 26.3, 29.2, 32.6]) { x.beginPath(); x.moveTo(s * k, 0); x.lineTo(s * k, H); x.stroke(); } for (const v of [.13, .2, .36, .5, .64, .8, .87]) { x.beginPath(); x.moveTo(5 * k, v * H); x.lineTo(33 * k, v * H); x.stroke(); }
  for (const side of [-1, 1]) {
    // title
    const px = A.size * H / 12.25; x.save(); x.fillStyle = A.text; x.font = A.font.replace('%', px.toFixed(0)); x.textBaseline = 'middle'; const y = V(12, A.freight ? .2 : A.ty ?? .42, side); x.translate(side < 0 ? A.at * k : A.at * k, y); x.letterSpacing = `${(A.sp * px).toFixed(1)}px`; const str = k / (H / 12.25);
    if (side < 0) { x.scale(1 * str, -1); x.textAlign = 'left'; } else { x.scale(-1 * str, 1); x.textAlign = 'right'; } x.fillText(A.title, 0, 0); x.restore();
    // registration
    x.save(); x.fillStyle = A.sweep ? '#fff' : A.text; x.font = `700 ${.42 * H / 12.25}px Arial`; x.textBaseline = 'middle'; x.translate(31.4 * k, V(31.4, .95, side)); if (side < 0) x.scale(str, -1); else { x.scale(-str, 1); } x.textAlign = 'center'; x.fillText(reg, 0, 0); x.restore();
    // doors
    const door = (s, w, y0, y1, r = .12) => { x.strokeStyle = 'rgba(30,40,60,.55)'; x.lineWidth = W / 1700; const a = P(s, y0, side), b = P(s + w, y1, side); x.beginPath(); x.roundRect(a[0], Math.min(a[1], b[1]), b[0] - a[0], Math.abs(b[1] - a[1]), r * k); x.stroke(); };
    door(4.75, .86, -.72, 1.12); door(31.0, .76, -.5, 1.15); if (side > 0) { door(9.0, 1.3, -1.6, -.72); door(25.2, 1.3, -1.55, -.68); } door(17.2, .5, -.1, .9); door(18.1, .5, -.1, .9);
    // cabin windows
    if (!A.freight) for (let s = 6.6; s < 30.6; s += .508) { if ((s > 16.9 && s < 17.2)) continue; const w = .25, h = .36, a = P(s, .44 - h / 2, side), b = P(s + w, .44 + h / 2, side), yy = Math.min(a[1], b[1]), hh = Math.abs(a[1] - b[1]); x.fillStyle = 'rgba(150,158,170,.9)'; x.beginPath(); x.roundRect(a[0] - 1, yy - 1, w * k + 2, hh + 2, .11 * k); x.fill(); x.fillStyle = '#10151c'; x.beginPath(); x.roundRect(a[0], yy, w * k, hh, .1 * k); x.fill(); const lit = Math.sin(s * 91.7 + side) > -.55; g.fillStyle = lit ? '#ffdfae' : '#3a2f20'; g.fillRect(a[0] / 2, yy / 2, w * k / 2, hh / 2); q.fillStyle = 'rgb(0,18,0)'; q.fillRect(a[0] / 2, yy / 2, w * k / 2, hh / 2); }
    // flight deck glazing
    const glz = [[[2.02, .86], [2.10, .80], [2.52, .84], [3.04, 1.42], [2.94, 1.505]], [[2.60, .84], [3.16, .80], [3.44, 1.28], [3.16, 1.42]], [[3.25, .80], [3.78, .88], [3.86, 1.16], [3.52, 1.27]]];
    poly([[1.97, .84], [2.05, .74], [3.2, .72], [3.86, .82], [3.95, 1.22], [3.1, 1.55], [2.93, 1.57]], side, '#7d848d'); for (const p of glz) { poly(p, side, '#0a0f16'); poly(p, side, 'rgb(0,10,0)', q, .5); poly(p, side, '#2a2317', g, .5); }
  }
  // radome seam + exhaust staining
  x.strokeStyle = 'rgba(60,70,90,.35)'; x.beginPath(); x.moveTo(1.15 * k, 0); x.lineTo(1.15 * k, H); x.stroke(); const im = x.createLinearGradient(20 * k, 0, 36 * k, 0); im.addColorStop(0, 'rgba(60,55,50,0)'); im.addColorStop(1, 'rgba(60,55,50,.10)'); x.fillStyle = im; x.fillRect(20 * k, 0, 17 * k, H);
  const tx = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = hi ? 8 : 4; t.wrapT = THREE.RepeatWrapping; return t; };
  let bump = null; if (hi) { const b = document.createElement('canvas'); b.width = W; b.height = H; const z = b.getContext('2d'); z.fillStyle = '#808080'; z.fillRect(0, 0, W, H); for (let i = 0; i < 260; i++) { const X = (i * 977) % W, Y = (i * 389) % H, R = 30 + (i * 53) % 70, g2 = z.createRadialGradient(X, Y, 0, X, Y, R), v = i % 2 ? 255 : 0; g2.addColorStop(0, `rgba(${v},${v},${v},.045)`); g2.addColorStop(1, `rgba(${v},${v},${v},0)`); z.fillStyle = g2; z.fillRect(X - R, Y - R, R * 2, R * 2); }
    z.strokeStyle = 'rgba(0,0,0,.8)'; z.lineWidth = 1.5; const SX = [3.9, 5.3, 7.1, 8.5, 9.9, 11.5, 13.2, 14.8, 16.4, 18.1, 19.8, 21.4, 23.1, 24.7, 26.3, 27.8, 29.2, 30.9, 32.6, 34.4, 36.2]; for (const s of SX) { z.beginPath(); z.moveTo(s * k, 0); z.lineTo(s * k, H); z.stroke(); } const VS = [.06, .13, .2, .29, .36, .43, .5, .57, .64, .71, .8, .87, .94]; for (const v of VS) { z.beginPath(); z.moveTo(4 * k, v * H); z.lineTo(36 * k, v * H); z.stroke(); }
    z.fillStyle = 'rgba(255,255,255,.55)'; for (const s of SX) for (let y = 0; y < H; y += 7) { z.fillRect(s * k - 5, y, 2, 2); z.fillRect(s * k + 4, y, 2, 2); } for (const v of VS) for (let s = 4 * k; s < 36 * k; s += 8) { z.fillRect(s, v * H - 4, 2, 2); z.fillRect(s, v * H + 3, 2, 2); }
    for (const side of [-1, 1]) for (let s = 6.6; s < 30.6; s += .508) { const a = P(s - .03, .22, side), q2 = P(s + .28, .66, side); z.fillStyle = 'rgba(0,0,0,.55)'; z.beginPath(); z.roundRect(a[0], Math.min(a[1], q2[1]), q2[0] - a[0], Math.abs(a[1] - q2[1]), .13 * k); z.fill(); } bump = tx(b, false); }
  return { map: tx(c, true), emissive: tx(e, true), rough: tx(ro, false), bump };
}
/** Fin art: u = forward->aft, v = up */
export function paintFin(code, hi) { const A = AIRLINES[code], S = hi ? 1024 : 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = A.fin; x.fillRect(0, 0, S, S); if (A.line) { x.fillStyle = A.line; } logo(x, A.logo, S * .60, S * .47, S * (A.logo === 'ba' ? .8 : A.logo === 'harp' ? .50 : .40)); x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = S / 400; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
