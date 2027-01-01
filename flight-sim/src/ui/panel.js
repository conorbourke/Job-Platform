// The flight panel in the corner of the screen: speed, attitude and altitude drawn big enough to read at a glance.
import { clamp, pad } from '../core/math.js';
const FN = '"Bahnschrift","DIN Alternate","Roboto Condensed","Arial Narrow",Arial,sans-serif', INK = '#ffffff', DIM = '#a9b6c6', GRN = '#37e58c', YEL = '#f6c915', RED = '#ff5d52', MAG = '#ff7df3', R = Math.PI / 180;
const T = (x, s, X, Y, c, size, al = 'center', w = 700) => { x.font = `${w} ${size}px ${FN}`; x.textAlign = al; x.textBaseline = 'middle'; x.fillStyle = c; x.fillText(s, X, Y); };
const tri = (x, X, Y, s, up, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(X, Y - (up ? s : -s)); x.lineTo(X - s, Y + (up ? s * .7 : -s * .7)); x.lineTo(X + s, Y + (up ? s * .7 : -s * .7)); x.fill(); };
export class FlightPanel {
  constructor(cv) { this.cv = cv; this.x = cv.getContext('2d'); this.W = 456; this.H = 190; this.resize(); }
  resize() { const k = Math.max(1, Math.min(2.5, devicePixelRatio || 1)); this.k = k; this.cv.width = Math.round(this.W * k); this.cv.height = Math.round(this.H * k); }
  draw(d) {
    const x = this.x, W = this.W, H = this.H; x.setTransform(this.k, 0, 0, this.k, 0, 0); x.fillStyle = '#070d17'; x.fillRect(0, 0, W, H);
    this.num(d, 0, 124, 'SPEED', 'kt', Math.round(Math.max(0, d.ias)), 62, d.selSpd, d.ground ? null : d.ias - d.selSpd, 7, (d.vmax && d.ias > d.vmax) || (d.vmin && !d.ground && d.ias < d.vmin));
    this.num(d, W - 142, 142, 'ALTITUDE', 'ft', Math.round(Math.max(0, d.alt) / 10) * 10, 53, d.selAlt, d.ground ? null : d.alt - d.selAlt, 150, false);
    // vertical speed under the altitude, ground speed under the speed
    const vs = Math.round(d.vs / 50) * 50, rx = W - 71; if (Math.abs(vs) >= 100) { const c = d.warn ? RED : INK, s = `${Math.abs(vs).toLocaleString('en')} ft/min`; T(x, s, rx + 8, H - 20, c, 17); x.font = `700 17px ${FN}`; tri(x, rx - x.measureText(s).width / 2 - 2, H - 20, 6, vs > 0, c); } else T(x, d.ground ? 'On the ground' : 'Level', rx, H - 20, DIM, 16, 'center', 600); T(x, `Ground ${Math.round(d.gs)} kt`, 62, H - 20, DIM, 16, 'center', 600);
    this.ball(d, 124, W - 142 - 124, H);
  }
  num(d, X, w, label, unit, v, size, tgt, diff, tol, bad) {
    const x = this.x, cx = X + w / 2, ok = diff != null && Math.abs(diff) < tol; T(x, label, cx, 18, DIM, 14, 'center', 600); const s = v.toLocaleString('en'); T(x, s, cx, 66, bad ? RED : INK, s.length > 5 ? size - 9 : s.length > 4 ? size - 4 : size);
    T(x, unit, cx, 99, DIM, 15, 'center', 600); if (tgt == null) return; const y = 130, t = Math.round(tgt).toLocaleString('en'), c = diff == null ? MAG : ok ? GRN : MAG; x.fillStyle = 'rgba(255,255,255,.07)'; x.beginPath(); x.roundRect(X + 10, y - 14, w - 20, 28, 6); x.fill(); x.font = `700 20px ${FN}`; const ar = diff != null && !ok, tw = x.measureText(t).width, o = (tw + 30 + (ar ? 15 : 0)) / 2; T(x, 'Set', cx - o, y + 1, DIM, 14, 'left', 600); T(x, t, cx - o + 30 + tw, y + 1, c, 20, 'right'); if (ar) tri(x, cx + o - 5, y, 5, diff < 0, c);
  }
  ball(d, X, w, H) {
    const x = this.x, cx = X + w / 2, cy = 88, k = 3.7; x.save(); x.beginPath(); x.roundRect(X + 1, 0, w - 2, H, 0); x.clip(); x.save(); x.translate(cx, cy); x.rotate(-d.roll * R); x.translate(0, clamp(d.pitch, -40, 40) * k);
    let g = x.createLinearGradient(0, -130, 0, 0); g.addColorStop(0, '#1160c4'); g.addColorStop(1, '#5cb8ff'); x.fillStyle = g; x.fillRect(-300, -600, 600, 600); g = x.createLinearGradient(0, 0, 0, 130); g.addColorStop(0, '#b87a34'); g.addColorStop(1, '#6a4115'); x.fillStyle = g; x.fillRect(-300, 0, 600, 600); x.fillStyle = '#fff'; x.fillRect(-300, -1.5, 600, 3);
    for (let p = -30; p <= 30; p += 5) { if (!p || Math.abs(p - d.pitch) > 17) continue; const q = p % 10 === 0 ? 30 : 15; x.fillStyle = '#fff'; x.fillRect(-q, -p * k - 1, q * 2, 2); if (p % 10 === 0) for (const s of [-1, 1]) T(x, Math.abs(p), s * (q + 14), -p * k + .5, '#fff', 15); } x.restore();
    x.save(); x.translate(cx, cy); x.strokeStyle = '#fff'; x.lineWidth = 2; for (const a of [-45, -30, -20, -10, 10, 20, 30, 45]) { const q = (a - 90) * R, l = a % 30 === 0 ? 10 : 6; x.beginPath(); x.moveTo(Math.cos(q) * 72, Math.sin(q) * 72); x.lineTo(Math.cos(q) * (72 + l), Math.sin(q) * (72 + l)); x.stroke(); } x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -72); x.lineTo(-7, -84); x.lineTo(7, -84); x.fill(); x.rotate(-d.roll * R); x.fillStyle = Math.abs(d.roll) > 35 ? YEL : '#fff'; x.beginPath(); x.moveTo(0, -70); x.lineTo(-7, -58); x.lineTo(7, -58); x.fill(); x.restore();
    if (d.fd) { x.fillStyle = MAG; x.fillRect(cx - 40, cy - clamp(d.fd.p - d.pitch, -14, 14) * k - 1.5, 80, 3); x.fillRect(cx + clamp(((d.fd.r - d.roll + 540) % 360 - 180) * 1.1, -48, 48) - 1.5, cy - 40, 3, 80); }
    x.lineCap = 'square'; for (const [c, lw] of [['#0a0c10', 9], [YEL, 5]]) { x.strokeStyle = x.fillStyle = c; x.lineWidth = lw; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * 66, cy); x.lineTo(cx + s * 28, cy); x.lineTo(cx + s * 28, cy + 10); x.stroke(); } const q = lw / 2 + 1; x.fillRect(cx - q, cy - q, q * 2, q * 2); }
    // heading along the bottom, height above ground when it matters
    const by = H - 30; x.fillStyle = 'rgba(7,13,23,.88)'; x.fillRect(X, by, w, 30); T(x, 'HDG', cx - 18, by + 16, DIM, 14, 'right', 600); T(x, pad(Math.round(d.hdg) % 360 || 360, 3) + '°', cx - 12, by + 16, INK, 22, 'left'); if (d.ra < 2500 && !d.ground) { const s = `${(d.ra < 100 ? Math.round(d.ra) : Math.round(d.ra / 10) * 10).toLocaleString('en')} ft to ground`; x.font = `700 14px ${FN}`; const tw = x.measureText(s).width + 14; x.fillStyle = 'rgba(7,13,23,.78)'; x.beginPath(); x.roundRect(cx - tw / 2, by - 23, tw, 19, 4); x.fill(); T(x, s, cx, by - 13, d.ra < 200 ? YEL : INK, 14); }
    x.restore();
  }
}
