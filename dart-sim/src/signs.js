// A single canvas atlas with every sign, poster, shop front and display in the game.
import * as THREE from 'three';
import { MB } from './build.js';
import { enhance, M } from './materials.js';
import { H_STATIONS, A_STATIONS } from './geo.js';
import { Rng } from './util.js';

const S = 2048;
export const RECT = {};
let ctx, sx = 2, sy = 2, sh = 0;
function slot(key, w, h, draw) {
  if (sx + w + 2 > S) { sx = 2; sy += sh + 2; sh = 0; }
  ctx.save(); ctx.translate(sx, sy); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); draw(ctx, w, h); ctx.restore();
  RECT[key] = [(sx + 0.5) / S, 1 - (sy + h - 0.5) / S, (sx + w - 0.5) / S, 1 - (sy + 0.5) / S, w / h];
  sx += w + 2; sh = Math.max(sh, h);
}
const fit = (c, t, font, size, w) => { let s = size; do { c.font = font.replace('$', s); s -= 1; } while (c.measureText(t).width > w && s > 7); };
const SANS = '"Helvetica Neue",Arial,sans-serif';
export const SHOPS = ["Byrne's Bakery", 'The Harbour Café', 'Glas Pharmacy', 'Doyle & Sons', 'An Siopa Beag', 'Bay Books', 'Liffey Cycles', 'Copper Kettle', 'Quay Records', 'Hair by Aoife', 'Seaside Chipper', 'Kelly Butchers', 'Pearl Launderette', 'Corner Deli', 'Martello Wines', 'Viking Barbers', 'Strand Flowers', 'Nolan Hardware', 'Bread & Brine', 'Lir Opticians', 'Wren Coffee', 'City Noodle', 'Fitzgerald Estates', 'Tír na Toys'];
export const PUBS = ["The Sailor's Rest", "O'Hanlon's", 'The Gandon', 'Finnegan & Daughter', "Molloy's", 'The Signal Box'];

export function buildSigns(aniso) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; ctx = cv.getContext('2d'); ctx.fillStyle = '#888'; ctx.fillRect(0, 0, S, S); ctx.textBaseline = 'middle';
  for (const st of [...H_STATIONS, ...A_STATIONS]) slot('st:' + st.id, 500, 118, (c, w, h) => {
    c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#8cc63f'; c.fillRect(0, h - 10, w, 10); c.fillStyle = '#fff'; c.textAlign = 'center';
    fit(c, st.ga, `italic 600 $px ${SANS}`, 32, w - 40); c.fillStyle = '#f3e9a8'; c.fillText(st.ga, w / 2, 30);
    fit(c, st.en, `700 $px ${SANS}`, 50, w - 40); c.fillStyle = '#fff'; c.fillText(st.en, w / 2, 74);
  });
  SHOPS.forEach((n, i) => slot('shop' + i, 320, 48, (c, w, h) => { const P = [['#1f4d3a', '#f4ecd2'], ['#7a1f2b', '#fbe9c8'], ['#20324f', '#f2f2ee'], ['#f2efe6', '#23313a'], ['#3b2c4f', '#f0dca0'], ['#c9542f', '#fff6e6'], ['#14181b', '#d9b45a'], ['#2f6f86', '#ffffff']][i % 8]; c.fillStyle = P[0]; c.fillRect(0, 0, w, h); c.strokeStyle = P[1]; c.globalAlpha = 0.5; c.strokeRect(4, 4, w - 8, h - 8); c.globalAlpha = 1; c.fillStyle = P[1]; c.textAlign = 'center'; fit(c, n, `${i % 3 ? '700' : 'italic 600'} $px ${i % 2 ? 'Georgia,serif' : SANS}`, 30, w - 30); c.fillText(n, w / 2, h / 2 + 2); }));
  PUBS.forEach((n, i) => slot('pub' + i, 420, 48, (c, w, h) => { c.fillStyle = ['#101613', '#5a1016', '#0f2a44'][i % 3]; c.fillRect(0, 0, w, h); c.fillStyle = '#e8c768'; c.textAlign = 'center'; fit(c, n, '700 $px Georgia,serif', 34, w - 30); c.fillText(n, w / 2, h / 2 + 2); }));
  const ads = [['FLY SOUTH', 'Sun from €39', '#f26b3a', '#ffe28a'], ['Lough Tea', 'Strong. Like home.', '#7c1d1d', '#f4d9a8'], ['CROSS THE BAY', 'Ferries daily', '#0f5c86', '#d8f1ff'], ['Night at the Gandon', 'Live jazz Fridays', '#1a1330', '#c8a4ff'], ['Mind the gap', 'between the train & platform', '#f0c020', '#222'], ['READ MORE', 'Bay Books', '#f1ece0', '#2a4d3c'], ['Sea swim club', 'Seapoint 7am', '#0d7f8c', '#fff'], ['Oats & Co', 'Breakfast, sorted', '#e9dcc2', '#6a4022']];
  ads.forEach((a, i) => slot('ad' + i, 150, 220, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a[2]); g.addColorStop(1, '#0008'); c.fillStyle = a[2]; c.fillRect(0, 0, w, h); c.globalAlpha = 0.35; c.fillStyle = g; c.fillRect(0, 0, w, h); c.globalAlpha = 1; c.fillStyle = a[3]; c.globalAlpha = 0.25; const R = new Rng(i + 3); for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(R.range(0, w), R.range(h * 0.4, h), R.range(14, 60), 0, 7); c.fill(); } c.globalAlpha = 1; c.fillStyle = a[3]; c.textAlign = 'center'; fit(c, a[0], `800 $px ${SANS}`, 30, w - 16); c.fillText(a[0], w / 2, 44); fit(c, a[1], `500 $px ${SANS}`, 16, w - 16); c.fillText(a[1], w / 2, 76); }));
  slot('map', 220, 220, (c, w, h) => { c.fillStyle = '#f5f6f2'; c.fillRect(0, 0, w, h); c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, 30); c.fillStyle = '#fff'; c.font = `700 16px ${SANS}`; c.fillText('Network map', 10, 16); c.strokeStyle = '#6cae2c'; c.lineWidth = 6; c.beginPath(); c.moveTo(170, 205); c.bezierCurveTo(180, 150, 70, 150, 90, 110); c.bezierCurveTo(100, 80, 140, 80, 190, 60); c.stroke(); c.strokeStyle = '#e0762a'; c.beginPath(); c.moveTo(135, 80); c.lineTo(70, 48); c.stroke(); c.fillStyle = '#fff'; c.strokeStyle = '#222'; c.lineWidth = 2; for (let i = 0; i < 14; i++) { c.beginPath(); c.arc(90 + Math.sin(i * 0.9) * 40, 50 + i * 11, 3.4, 0, 7); c.fill(); c.stroke(); } });
  const led = (key, rows, w = 380, h = 96) => slot(key, w, h, (c) => { c.fillStyle = '#060605'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff9a1f'; c.font = '700 22px "Courier New",monospace'; rows.forEach((r, i) => { c.textAlign = 'left'; c.fillText(r[0], 12, 20 + i * 28); c.textAlign = 'right'; c.fillText(r[1], w - 12, 20 + i * 28); }); c.fillStyle = '#060605'; for (let x = 0; x < w; x += 3) c.fillRect(x, 0, 1, h); for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 1); });
  led('ledN', [['Howth', 'Due'], ['Airport', '9 min'], ['Malahide', '14 min']]); led('ledS', [['Bray', '4 min'], ['Greystones', '16 min'], ['Mind the gap', '']]);
  for (const [k, t] of [['Howth', 'HOWTH · Binn Éadair'], ['Bray', 'BRAY · Bré'], ['Airport', 'DUBLIN AIRPORT'], ['Drogheda', 'DROGHEDA'], ['Maynooth', 'MAYNOOTH']]) slot('dst:' + k, 300, 50, (c, w, h) => { c.fillStyle = '#060605'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffb02e'; c.textAlign = 'center'; fit(c, t, `700 $px ${SANS}`, 34, w - 16); c.fillText(t, w / 2, h / 2 + 2); c.fillStyle = 'rgba(6,6,5,.55)'; for (let x = 0; x < w; x += 3) c.fillRect(x, 0, 1, h); for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 1); });
  led('ledClock', [['DUBLIN', '']], 200, 40);
  slot('dart', 300, 90, (c, w, h) => { c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#a4d233'; c.textAlign = 'center'; c.font = `italic 900 70px ${SANS}`; c.fillText('DART', w / 2, h / 2 + 4); });
  slot('dartw', 300, 90, (c, w, h) => { c.fillStyle = '#7fb928'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.font = `italic 900 70px ${SANS}`; c.fillText('DART', w / 2, h / 2 + 4); });
  for (const v of [30, 40, 50, 60, 80, 100, 120]) slot('v' + v, 72, 72, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#c11f1f'; c.lineWidth = 8; c.beginPath(); c.arc(w / 2, h / 2, 29, 0, 7); c.stroke(); c.fillStyle = '#111'; c.textAlign = 'center'; c.font = `800 ${v > 99 ? 26 : 32}px ${SANS}`; c.fillText(v, w / 2, h / 2 + 2); });
  slot('stop', 96, 96, (c, w, h) => { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd400'; c.fillRect(6, 6, w - 12, h - 12); c.fillStyle = '#111'; c.textAlign = 'center'; c.font = `900 34px ${SANS}`; c.fillText('STOP', w / 2, 36); c.fillText('6 CAR', w / 2, 68); });
  slot('p1', 72, 72, (c, w, h) => { c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `800 52px ${SANS}`; c.fillText('1', w / 2, h / 2 + 3); });
  slot('p2', 72, 72, (c, w, h) => { c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `800 52px ${SANS}`; c.fillText('2', w / 2, h / 2 + 3); });
  slot('exit', 200, 56, (c, w, h) => { c.fillStyle = '#0d3b2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 28px ${SANS}`; c.fillText('Exit · Amach', w / 2, h / 2 + 2); });
  slot('volt', 80, 70, (c, w, h) => { c.fillStyle = '#ffd400'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.beginPath(); c.moveTo(44, 8); c.lineTo(26, 38); c.lineTo(38, 38); c.lineTo(32, 62); c.lineTo(54, 30); c.lineTo(42, 30); c.fill(); });
  slot('bus', 64, 120, (c, w, h) => { c.fillStyle = '#1b5e3b'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd34d'; c.textAlign = 'center'; c.font = `800 24px ${SANS}`; c.fillText('BUS', w / 2, 24); c.fillStyle = '#fff'; c.font = `700 18px ${SANS}`; ['4', '7', '45a', '145'].forEach((t, i) => c.fillText(t, w / 2, 52 + i * 18)); });
  slot('hotel', 420, 64, (c, w, h) => { c.fillStyle = '#18222b'; c.fillRect(0, 0, w, h); c.fillStyle = '#f0d9a0'; c.textAlign = 'center'; c.font = '600 40px Georgia,serif'; c.fillText('ROYAL BAY HOTEL', w / 2, h / 2 + 2); });
  slot('airport', 760, 90, (c, w, h) => { c.fillStyle = '#0e2a47'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 46px ${SANS}`; c.fillText('Aerfort Bhaile Átha Cliath · Dublin Airport', w / 2, h / 2 + 2, w - 40); });
  slot('connolly', 500, 60, (c, w, h) => { c.fillStyle = '#d8cfb8'; c.fillRect(0, 0, w, h); c.fillStyle = '#3c3a33'; c.textAlign = 'center'; c.font = '700 36px Georgia,serif'; c.fillText('CONNOLLY STATION', w / 2, h / 2 + 2); });
  slot('office', 300, 60, (c, w, h) => { c.fillStyle = '#1b2026'; c.fillRect(0, 0, w, h); c.fillStyle = '#9fd6ff'; c.textAlign = 'center'; c.font = `700 34px ${SANS}`; c.fillText('LIFFEY CLOUD', w / 2, h / 2 + 2); });
  slot('mural', 600, 200, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#0c5d73'); g.addColorStop(0.5, '#f1a33c'); g.addColorStop(1, '#b6342c'); c.fillStyle = g; c.fillRect(0, 0, w, h); const R = new Rng(12); for (let i = 0; i < 40; i++) { c.globalAlpha = 0.55; c.fillStyle = R.pick(['#f6e7c1', '#123044', '#e2543a', '#2f9e8f', '#f7c948']); c.beginPath(); const x = R.range(0, w), y = R.range(0, h); c.moveTo(x, y); for (let k = 0; k < 4; k++) c.quadraticCurveTo(x + R.range(-90, 90), y + R.range(-80, 80), x + R.range(-90, 90), y + R.range(-80, 80)); c.fill(); } c.globalAlpha = 1; });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  M.sign = enhance(new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), (sh2) => {
    sh2.vertexShader = sh2.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aData; varying float vGl;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvGl = aData.y / 255.;');
    sh2.fragmentShader = sh2.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGl;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGl * mix( .9, 1.5, uNight );');
  }, 'sign');
  return cv;
}

export class SignB extends MB {
  constructor(ox, oy, oz) { super(ox, oy, oz); this.tw = this.th = 1; this.layer = 0; }
  /** Flat sign centred on (x,y,z) facing local yaw (0 = +z). lit: 0..1 */
  sign(key, x, y, z, w, yaw = 0, lit = 0, double = false, h = null) {
    const r = RECT[key]; if (!r) return; const H = h ?? w / r[4], c = Math.cos(yaw) * w / 2, s = Math.sin(yaw) * w / 2;
    this.gl0 = this.gl1 = lit * 255; this.ao0 = this.ao1 = 255;
    this.quad(x - c, y - H / 2, z - s, x + c, y - H / 2, z + s, x + c, y + H / 2, z + s, x - c, y + H / 2, z - s, r[0], r[1], r[2], r[3]);
    if (double) this.quad(x + c, y - H / 2, z + s, x - c, y - H / 2, z - s, x - c, y + H / 2, z - s, x + c, y + H / 2, z + s, r[0], r[1], r[2], r[3]);
  }
}
