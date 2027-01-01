// Railway simulation without any rendering: player physics, driver assistance, signalling, timetable, station work, scoring and the other trains.
import { PATHS, JN_S, H_LEVEL } from './geo.js';
import { clamp, damp, lerp, Rng } from './util.js';

export const CAR_LEN = 20.4, GAP = 0.42, TRAIN_LEN = 6 * CAR_LEN + 5 * GAP, MARK = 64.5, STOP_TOL = 7;
export const DOOR_DS = []; for (let i = 0; i < 6; i++) for (const x of [5.1, -5.1]) DOOR_DS.push(MARK - CAR_LEN / 2 - i * (CAR_LEN + GAP) + (i === 5 ? -x : x));
const BUSY = { bray: 0.8, dunlaoghaire: 0.9, blackrock: 0.7, pearse: 1, tara: 1, connolly: 1, gcd: 0.85, lansdowne: 0.55, howthjn: 0.6, howth: 0.7, airport: 1, sydney: 0.6, clongriffin: 0.5, woodbrook: 0.3, clontarf: 0.5 };
export const ROUTES = [
  { id: 'north', name: 'Bray to Howth', P: 'H', dir: 1, from: 0, to: 27, dest: 'Howth' }, { id: 'south', name: 'Howth to Bray', P: 'H', dir: -1, from: 27, to: 0, dest: 'Bray' },
  { id: 'air', name: 'Bray to Dublin Airport', P: 'A', dir: 1, from: 0, to: 26, dest: 'Airport' }, { id: 'airs', name: 'Dublin Airport to Bray', P: 'A', dir: -1, from: 26, to: 0, dest: 'Bray' },
];
export const marker = (st, dir) => st.s + dir * MARK;
const lim = (P, s) => P.limitAt(clamp(s, 0, P.len)) / 3.6;

/** Seconds needed to run between two stops at normal driving. */
export function runTime(P, a, b) {
  const dir = Math.sign(b - a), L = Math.abs(b - a), ds = 15, n = Math.max(2, Math.ceil(L / ds)), v = new Float64Array(n + 1); for (let i = 0; i <= n; i++) v[i] = lim(P, a + dir * i * ds) * 0.93; v[0] = 0; v[n] = 0;
  for (let i = 1; i <= n; i++) { const ac = v[i - 1] < 11 ? 0.9 : 0.9 * 11 / v[i - 1]; v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * ac * ds)); } for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 0.72 * ds)); let t = 0; for (let i = 0; i < n; i++) t += ds / Math.max(0.8, (v[i] + v[i + 1]) / 2); return t;
}

// ------------------------------------------------------------------ signals
function buildSignals() {
  const out = {}; for (const P of [PATHS.H, PATHS.A]) for (const dir of [1, -1]) {
    const L = [], lo = P.name === 'A' ? JN_S + 30 : 30, hi = P.len - 30; for (const st of P.stations) { const s = marker(st, dir) + dir * 16; if (s > lo && s < hi) L.push({ s, st }); } L.sort((a, b) => (a.s - b.s) * dir);
    const all = []; for (let i = 0; i < L.length; i++) { all.push(L[i]); if (i + 1 < L.length) { const g = Math.abs(L[i + 1].s - L[i].s), k = Math.floor(g / 720); for (let q = 1; q < k; q++) { let s = Math.round(L[i].s + (dir * q * g) / k); const z = P.zoneAt(s).L[0]; if (z === 'tunnel' || z === 'bridge') s += dir * 90; if (P.CROSS?.some((c) => Math.abs(c.s - s) < 12)) s += dir * 22; if (P.stations.some((st) => Math.abs(st.s - s) < 80)) continue; all.push({ s }); } } } all.forEach((x) => Object.assign(x, { P, dir, aspect: 'G' })); out[P.name + dir] = all; }
  return out;
}
export const SIGNALS = buildSignals();
export function signalsFor(P, dir) { if (P.name === 'H') return SIGNALS['H' + dir]; const k = 'seqA' + dir; return (SIGNALS[k] ||= [...SIGNALS['H' + dir].filter((x) => x.s < JN_S - 20), ...SIGNALS['A' + dir]].sort((a, b) => (a.s - b.s) * dir)); }
const share = (t, P, s) => t.P === P || t.s < JN_S + 5 || (t.dir < 0 && Math.min(t.s, s) < JN_S + 900 && t.s < s);

// ------------------------------------------------------------------ the simulation
export class Sim {
  constructor(o = {}) {
    const r = (this.route = ROUTES.find((x) => x.id === (o.route || 'north'))), P = (this.P = PATHS[r.P]), dir = (this.dir = r.dir); this.R = new Rng(o.seed || 7); this.time = (o.hour ?? 8.5) * 3600; this.assist = o.assist !== false; this.autoDoors = !!o.autoDoors; this.events = []; this.rain = 0;
    const a = o.from ?? r.from, b = o.to ?? r.to; this.stops = []; for (let i = a; dir > 0 ? i <= b : i >= b; i += dir) this.stops.push(P.stations[i]);
    const s0 = this.stops[0]; this.player = { id: 1, player: true, P, dir, s: marker(s0, dir), v: 0, a: 0, len: TRAIN_LEN, livery: 'dart', dest: o.to != null && o.to !== r.to ? null : r.dest, doors: 0, pax: 0 }; this.player.dest ||= r.dest;
    this.idx = 0; this.state = 'dwell'; this.pow = 0; this.lever = 0; this.eb = false; this.atp = false; this.job = null; this.score = { pts: 0, stops: [], speed: 0, comfort: 100, missed: 0 }; this.trains = [this.player]; this.next = s0; this.canOpen = true; this.canClose = false; this.chimeT = 0; this.dwellT = 0; this.sigT = 0; this.reverse = false; this.holdS = 0; this.brakeHint = 0; this.runT = 0; this.startTime = this.time; this.dist = 0;
    this.legs = this.stops.map((_, i) => (i ? this.leg(i) : 0)); this.sched = [{ arr: this.time, dep: this.time + 24 }]; this.stops.forEach((_, i) => { if (i) { const t = this.sched[i - 1].dep + this.legs[i]; this.sched.push({ arr: t, dep: t + 24 }); } });
    this.ai = o.traffic === false ? [] : this.spawnAI(); this.trains.push(...this.ai); this.updateSignals(0);
  }
  emit(type, d = {}) { this.events.push({ type, ...d }); }
  importance(st) { const h = (this.time / 3600) % 24, peak = Math.exp(-((h - 8.3) ** 2) / 1.2) + Math.exp(-((h - 17.4) ** 2) / 2.2) + 0.45 * Math.exp(-((h - 13) ** 2) / 9); return (BUSY[st.id] ?? 0.42) * (0.45 + 0.75 * Math.min(1, peak)); }
  // ---------------------------------------------------------------- other trains
  spawnAI() {
    const out = [], p = this.player, mk = (P, dir, s, k) => { const t = { id: 10 + k, P, dir, s, v: 10, len: TRAIN_LEN, doors: 0, dwell: 0, livery: k % 5 === 3 ? 'dmu' : 'dart', dest: dir > 0 ? (P.name === 'A' ? 'Airport' : 'Howth') : 'Bray', pax: 80 + ((k * 97) % 220) }; if (t.livery === 'dmu') t.dest = dir > 0 ? 'Drogheda' : 'Bray'; this.aim(t); out.push(t); }; let k = 0;
    const gap = 4300; for (const dir of [1, -1]) { const first = dir === p.dir ? p.s + dir * 4300 : p.s + dir * -700; for (let q = -12; q <= 12; q++) { const s = first + q * gap; if (s < 400 || s > PATHS.H.len - 200) continue; const gp = (s - p.s) * p.dir; if (dir === p.dir && gp < 3000 && gp > -3000) continue; if (dir !== p.dir && gp < 0 && gp > -600) continue; const P = s > JN_S + 300 && k % 2 ? PATHS.A : k % 3 === 1 ? PATHS.A : PATHS.H; mk(P, dir, s, k++); } } this.aiN = k; return out;
  }
  aim(t) { const L = t.P.stations.filter((st) => (marker(st, t.dir) - t.s) * t.dir > 1); L.sort((a, b) => (a.s - b.s) * t.dir); t.nextSt = L[0] || null; }
  gapAhead(t) { let g = 1e9; for (const o of this.trains) { if (o === t || o.dir !== t.dir || !share(o, t.P, t.s)) continue; const d = (o.s - t.s) * t.dir; if (d > 0) g = Math.min(g, d - o.len); } return g; }
  updateAI(dt) {
    for (let i = this.ai.length - 1; i >= 0; i--) { const t = this.ai[i];
      if (t.dwell > 0) { t.dwell -= dt; t.v = 0; t.doors = clamp(t.doors + (t.dwell > 2.4 ? dt / 1.8 : -dt / 2), 0, 1); if (t.dwell <= 0) { t.doors = 0; t.at = null; this.aim(t); } continue; }
      let vmax = lim(t.P, t.s - t.dir * 2) * 0.93; for (const q of [60, 150, 300, 500]) { const l = lim(t.P, t.s + t.dir * q) * 0.93; vmax = Math.min(vmax, Math.sqrt(l * l + 2 * 0.55 * q)); } const st = t.nextSt; let D = 1e9; if (st) { D = (marker(st, t.dir) - t.s) * t.dir; vmax = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 0.68 * (D - 0.2)))); } const g = this.gapAhead(t); vmax = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 0.5 * (g - 120))));
      const a = clamp((vmax - t.v) / Math.max(dt, 0.05), -1.15, t.v < 11 ? 0.9 : 10 / t.v); t.v = Math.max(0, t.v + a * dt); if (st && D < 1.2 && t.v < 1) { t.v = 0; t.s = marker(st, t.dir); t.dwell = 24; t.at = st; t.served = false; continue; } if (st && D < 3) t.v = Math.max(t.v, 0.35); t.s += t.v * t.dir * dt; if (D < -2) this.aim(t);
      if (!st && (t.s < 130 || t.s > t.P.len - 25)) { const dir = t.dir, far = Math.abs(t.s - this.player.s) > 900; if (far) { // re-enter at the start of the line once it is clear
        const P = t.P, s0 = dir > 0 ? 150 : P.len - 30; if (this.trains.every((o) => o === t || o.dir !== dir || o.P !== P || Math.abs(o.s - s0) > 1700) && Math.abs(this.player.s - s0) > 900) { t.s = s0; t.v = 5; this.aim(t); } else t.v = 0; } else if (t.s < 60 || t.s > t.P.len - 5) { t.v = 0; } } }
  }
  updateSignals(dt) { this.sigT -= dt; if (this.sigT > 0) return; this.sigT = 0.4; for (const P of [PATHS.H, PATHS.A]) for (const dir of [1, -1]) {
      const L = signalsFor(P, dir); L.forEach((x, i) => { if (x.P !== P) return; let g = 1e9;
        for (const t of this.trains) { if (t.dir !== dir) continue; // trains on the other branch matter on the shared trunk, and when they reach the junction first
          if (t.P !== P && !(t.s < JN_S + 5) && !(dir < 0 && !t.player && t.s < JN_S + 700 && x.s < JN_S + 1600 && t.s < this.player.s)) continue;
          if ((t.s - x.s) * dir > 0.5) g = Math.min(g, Math.max(0, (t.s - dir * t.len - x.s) * dir)); }
        let n = 0; for (let k = i + 1; k < L.length && n < 3; k++) if (Math.abs(L[k].s - x.s) <= g) n++; else break; if (i + 3 >= L.length && g > 1e8) n = 3; x.aspect = g > 1e8 ? 'G' : ['R', 'Y', 'YY', 'G'][n]; }); }
    const p = this.player; this.sig = signalsFor(p.P, p.dir).find((x) => (x.s - p.s) * p.dir > 0.5) || null; }

  // ---------------------------------------------------------------- player
  /** input: {fwd, back, eb} booleans or analogue 0..1 ; actions through openClose() */
  update(dt, inp) {
    this.time += dt; this.updateAI(dt); this.updateSignals(dt); const p = this.player, P = this.P, dir = this.dir, mu = 1 - 0.12 * this.rain; this.dwell(dt);
    const D = (this.next ? marker(this.next, dir) - p.s : 1e9) * dir; this.D = D; const limit = Math.min(lim(P, p.s), lim(P, p.s - dir * p.len * (p.v > 3 ? 1 : 0))); this.limit = limit; let nl = null; for (let q = 20; q < 900; q += 20) { const l = lim(P, p.s + dir * q); if (Math.abs(l - limit) > 0.5) { nl = { v: l, d: q }; break; } } this.nextLimit = nl;
    let want = 0; const fw = clamp(+inp.fwd || 0, 0, 1), bk = clamp(+inp.back || 0, 0, 1); this.atp = false; const moving = p.v > 0.04;
    if (bk > 0) { if (!moving && !this.reverse) { this.holdS += this.sRel ? dt : 0; if (this.sRel && this.holdS > 0.5 && p.doors === 0 && D < 2 && D > -60) this.reverse = true; } want = -bk; } else { this.sRel = !moving; this.holdS = 0; } if (fw > 0 || (bk === 0 && this.reverse && !moving)) { this.reverse = false; } if (fw > 0 && bk === 0) want = fw;
    if (inp.eb) want = -1.5; this.eb = !!inp.eb;
    // driver assistance: brake exactly to the marker while S is held, creep prevention, limiter
    const req = D > 0.3 ? (p.v * p.v) / (2 * D) : 9; this.req = D > 0 && D < 2500 ? req : 0; let assist = false;
    if (this.assist && !this.reverse && D > 0 && D < 1600 && p.v > 0.1 && !inp.eb) { const active = bk > 0 || (fw === 0 && (req > 0.9 || (D < 40 && p.v < 7))); if (active && req < 1.45) { assist = true; if (bk > 0 && req < 0.42 && D > 25) { want = -lerp(0.35, 0.55, clamp(p.v / 25, 0, 1)) * bk; if (D < 500 && p.v < 9) want = 0; } else want = -clamp(req * 1.02 + 0.0, 0, 1.45) / 1.2; if (D < 14 && p.v < 0.55) want = 0.12; } else if (active && bk > 0) want = -1.2; }
    if (this.assist && !this.reverse && !inp.eb && fw === 0 && D <= 0.3 && D > -STOP_TOL && p.v > 0 && p.v < 5) { assist = true; want = -1; } // just past the marker: hold the train there
    this.assisting = assist;
    if (!this.reverse && p.v > 1) { // ATP: lower limits and red signals ahead
      const over = p.v - limit; if (this.assist && over > -0.4 && want > 0) want = clamp(-over * 1.2, -0.3, 1) * 0.5; let cap = 1e9; if (nl && nl.v < limit) cap = Math.sqrt(nl.v * nl.v + 2 * 0.62 * Math.max(0, nl.d - 15)); if (this.sig && this.sig.aspect === 'R') cap = Math.min(cap, Math.sqrt(2 * 0.7 * Math.max(0, (this.sig.s - p.s) * dir - 12))); if (over > 2.6) cap = Math.min(cap, limit + 1.5); if (p.v > cap + (this.assist ? 0 : 0.8)) { this.atp = true; want = Math.min(want, -clamp(0.55 + (p.v - cap) * 0.5, 0.5, 1.1)); } } else if (!this.reverse && this.sig?.aspect === 'R' && (this.sig.s - p.s) * dir < 14 && want > 0) { want = 0; this.atp = true; }
    const endD = dir > 0 ? P.len - p.s : p.s; if (endD < 60 && p.v > Math.sqrt(2 * 0.8 * Math.max(0, endD - 12)) && !this.reverse) { want = -1.2; this.atp = true; }
    if (p.doors > 0 || this.state === 'dwell') want = Math.min(want, 0) || -1; this.lever = damp(this.lever, clamp(want, -1.2, 1), 9, dt); const rate = want < this.pow ? 2.6 : 1.5; this.pow += clamp(want - this.pow, -rate * dt * (inp.eb ? 2 : 1), rate * dt);
    // longitudinal dynamics
    const sl = (P.elev(p.s + dir * 10) - P.elev(p.s - dir * 50)) / 60; this.slope = sl; let a; const r = 0.012 + 0.0009 * p.v + 0.00011 * p.v * p.v; if (this.reverse) { const tv = bk > 0 ? -1.9 : 0; const nv = p.v0 = damp(p.v0 || 0, tv, 1.6, dt); p.s += nv * dir * dt; p.v = 0; p.rv = nv; a = 0; if (bk === 0 && Math.abs(nv) < 0.05) { this.reverse = false; p.v0 = 0; } } else { p.rv = 0; p.v0 = 0; const tr = this.pow > 0 ? this.pow * 1.15 * mu * Math.min(1, 11.5 / Math.max(0.1, p.v)) : 0, br = this.pow < 0 ? -this.pow * 1.2 * mu : 0; a = tr - br - (p.v > 0.02 ? r : 0) - 9.81 * sl * 0.7; if (p.v <= 0.02 && this.pow <= 0.02) a = Math.min(0, a); const nv = Math.max(0, p.v + a * dt); p.s += ((p.v + nv) / 2) * dir * dt; this.dist += p.v * dt; p.v = nv; if (p.v < 0.06 && this.pow <= 0) { p.v = 0; } }
    const j = Math.abs(a - (this.pa ?? a)) / Math.max(dt, 1e-3); this.pa = a; p.a = damp(p.a, a, 10, dt); this.jerk = damp(this.jerk || 0, j, 6, dt); if (moving && (this.jerk > 3.2 || a < -1.42)) this.score.comfort = Math.max(0, this.score.comfort - 7 * dt); if (p.v > limit + 1.4) { this.score.speed += dt; if (!this.ovr) { this.ovr = true; this.emit('overspeed'); } } else if (p.v < limit + 0.5) this.ovr = false;
    // arrival / missed stop
    const err = -D; this.canOpen = this.state === 'run' && p.v === 0 && !this.reverse && Math.abs(err) <= STOP_TOL && p.doors === 0; if (this.canOpen && !this.wasOpen) { this.emit('arrived', { st: this.next, err }); if (this.autoDoors || this.wantDoors) this.openT = this.wantDoors ? 0.05 : 0.6; } if (p.v > 2) this.wantDoors = false; this.wasOpen = this.canOpen; if (this.openT > 0) { this.openT -= dt; if (this.openT <= 0 && this.canOpen) this.toggleDoors(); }
    if (this.state === 'run' && err > 62 && this.next) { const last = this.idx >= this.stops.length - 1; this.emit('missed', { st: this.next }); this.score.missed++; this.score.pts = Math.max(0, this.score.pts - 150); this.score.stops.push({ st: this.next, missed: true, pts: 0 }); if (last) this.finish(); else { this.idx++; this.next = this.stops[this.idx]; } }
    if (this.state === 'run') { for (const [d, k] of [[650, 'approach']]) if (D < d && this.ann !== this.next.id + k) { this.ann = this.next.id + k; this.emit(k, { st: this.next, last: this.idx === this.stops.length - 1 }); } }
  }
  toggleDoors() {
    const p = this.player; if (this.state === 'run' && !this.canOpen && p.v > 0 && p.v < 2 && Math.abs(this.D) <= STOP_TOL) { this.wantDoors = true; return true; } this.wantDoors = false; if (this.state === 'run' && this.canOpen) { const err = -this.D, late = this.time - this.sched[this.idx].arr; this.state = 'dwell'; this.dwellT = 0; this.phase = 'opening'; const acc = Math.abs(err), A = acc < 0.6 ? 400 : acc < 1.5 ? 330 : acc < 3 ? 240 : 120, T = Math.round(250 * clamp(1 - Math.max(0, Math.abs(late) - 15) / 120, 0, 1)), C = Math.round(1.5 * this.score.comfort); this.score.comfort = 100; const pts = A + T + C, rating = acc < 0.6 ? 'Perfect stop' : acc < 1.5 ? 'Great stop' : acc < 3 ? 'Good stop' : 'Untidy stop'; this.score.pts += pts; const rec = { st: this.next, err, late, pts, rating, acc: A, time: T, comf: C }; this.score.stops.push(rec); this.emit('stop', rec); this.startWork(); return true; }
    if (this.state === 'dwell') { if (this.phase === 'ready' && p.doors === 0) { this.phase = 'opening'; this.dwellT = 0; this.startWork(); return true; } if (this.canClose) { this.phase = 'closing'; this.canClose = false; this.emit('closing'); return true; } } return false;
  }
  startWork() { const st = this.next, R = this.R, k = this.importance(st), first = this.idx === 0, last = this.idx === this.stops.length - 1, p = this.player; this.emit('doors', { st }); let A = first ? 0 : Math.round(k * R.range(24, 62)), B = last ? 0 : Math.round(k * R.range(28, 70)) + (first ? 20 : 2); A = last ? Math.min(90, p.pax) : Math.min(A, Math.round(p.pax * 0.55)); const hook = this.crowd?.(st, this.dir > 0 ? -1 : 1, A, B, DOOR_DS.map((d) => (d - (this.D || 0)) * this.dir)); this.job = hook || { A0: A, B, off: 0, on: 0, t: 0, sim: true }; if (last) this.lastA = p.pax; this.job.paxBase = p.pax; }
  dwell(dt) {
    const p = this.player, j = this.job; if (this.state !== 'dwell') return; this.dwellT += dt;
    if (!this.phase) { this.phase = 'ready'; this.emit('ready', { st: this.next }); if (this.autoDoors) this.toggleDoors(); return; } if (this.phase === 'ready') return;
    if (this.phase === 'opening') { p.doors = Math.min(1, p.doors + dt / 1.6); if (p.doors >= 1) { this.phase = 'work'; j.open = true; } }
    if (this.phase === 'work') { if (j.sim) { j.t += dt; j.off = Math.min(j.A0, Math.floor(j.t * 9)); j.on = Math.min(j.B, Math.max(0, Math.floor((j.t - j.A0 / 9) * 9))); } p.pax = Math.max(0, j.paxBase - j.off + j.on); if ((j.off >= j.A0 && j.on >= j.B) || this.dwellT > 23) { p.pax = Math.max(0, j.paxBase - j.A0 + j.B); j.off = j.A0; j.on = j.B; this.phase = 'done'; this.chimeT = 0; if (this.idx === this.stops.length - 1) { p.pax = 0; this.emit('terminus', { st: this.next }); } else { this.canClose = true; this.emit('boarded', { st: this.next }); } } }
    if (this.phase === 'done') { this.chimeT += dt; if (this.idx === this.stops.length - 1) { if (this.chimeT > 2.5) this.finish(); } else if (this.canClose && (this.chimeT > 5 || (this.autoDoors && this.chimeT > 1.2))) this.toggleDoors(); }
    if (this.phase === 'closing') { p.doors = Math.max(0, p.doors - dt / 1.9); if (p.doors <= 0) { if (j) j.open = false; this.job = null; this.phase = null; this.state = 'run'; this.idx++; this.next = this.stops[this.idx]; this.score.comfort = 100; this.reschedule(); this.emit('depart', { st: this.next, prev: this.stops[this.idx - 1] }); } }
  }
  finish() { if (this.done) return; this.done = true; const s = this.score, n = Math.max(1, this.stops.length - 1), max = n * 800, q = clamp((s.pts - s.speed * 6) / max, 0, 1); this.result = { pts: Math.round(s.pts), max, stars: q > 0.88 ? 5 : q > 0.74 ? 4 : q > 0.56 ? 3 : q > 0.35 ? 2 : 1, missed: s.missed, speed: s.speed, time: this.time - this.startTime, dist: this.dist, stops: s.stops }; this.emit('finish', this.result); }
  leg(i) { return runTime(this.P, marker(this.stops[i - 1], this.dir), marker(this.stops[i], this.dir)) * 1.03 + 2; }
  reschedule() { let t = this.time; for (let i = this.idx; i < this.stops.length; i++) { t += this.legs[i]; this.sched[i] = { arr: t, dep: t + 24 }; t += 24; } }
  lateness() { return this.time - (this.state === 'dwell' ? this.sched[this.idx].dep : this.sched[this.idx].arr) + (this.state === 'run' ? this.eta() : 0); }
  eta() { const p = this.player, D = Math.max(0, this.D ?? 0), v = Math.max(p.v, lim(this.P, p.s) * 0.75); return D / v + (D > 50 ? 8 : 2); }
  /** simple robot driver used for the autopilot and the tests */
  pilot() {
    const p = this.player; if (this.state === 'dwell' || p.doors > 0) { if (this.phase === 'ready' || (this.canClose && this.chimeT > 0.8)) this.toggleDoors(); return { back: 1 }; } if (this.canOpen) { this.toggleDoors(); return { back: 1 }; } if (this.D < 0.3 && this.D > -STOP_TOL) return { back: p.v > 0 ? 1 : 0 };
    let v = this.limit * 0.97; if (this.nextLimit && this.nextLimit.v < this.limit) v = Math.min(v, Math.sqrt(this.nextLimit.v ** 2 + 2 * 0.5 * Math.max(0, this.nextLimit.d - 30))); if (this.sig?.aspect === 'R') v = Math.min(v, Math.sqrt(2 * 0.5 * Math.max(0, (this.sig.s - p.s) * this.dir - 30))); else if (this.sig?.aspect === 'Y') v = Math.min(v, 14); if (this.req > 0.72) return { back: 1 }; return p.v < v - 0.6 ? { fwd: 1 } : p.v > v + 0.8 ? { back: 0.5 } : {};
  }
}
