// Autoflight: LNAV/VNAV along the plan, HDG/ALT/SPD hold, ILS capture, autoland, autobrake. Plus an auto-taxi driver.
import { clamp, DEG, KT, wrap180, damp, lerp, FPM } from '../core/math.js';
import { ils, guide, GS, TDZ } from './nav.js';
import { GEAR_H } from './physics.js';
const nrm = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Autopilot {
  constructor() { this.on = false; this.mode = 'NAV'; this.hdg = 0; this.alt = 1500; this.spd = 220; this.at = false; this.land = false; this.phase = 'OFF'; this.iTh = 0; this.fma = ['', '', '']; }
  engage(f, plan) { this.on = true; this.at = true; this.iTh = f.throttle; this.mode = plan ? 'NAV' : 'SEL'; this.hdg = Math.round(((f.hdg / DEG) + 360) % 360); this.alt = Math.max(600, Math.round(f.y / 30.48) * 30.48); this.spd = clamp(Math.round(f.iasKt / 5) * 5, 140, 320); this.land = this.rollout = this.done = this.flare = false; this.wasAir = !f.onGround || f.gs > 45 && f.spoilerPos > 0; }
  off() { this.on = false; this.at = false; this.phase = 'OFF'; this.fma = ['', '', '']; }
  /** returns controls for Flight.step, mutates f config when copilot assistance is on */
  fly(f, plan, dt, copilot = true) {
    const c = { pitch: 0, roll: 0, yaw: 0, brake: 0, throttle: f.throttle }; let spd = this.spd, gCmd = 0, trk = this.hdg * DEG, xte = null, ph = 'ALT'; const v = Math.max(60, f.gs); const g = plan ? guide(plan, f) : null; this.g = g;
    if (!f.onGround && f.agl > 8) this.wasAir = true; if (f.onGround && !this.wasAir) { // take-off roll
      const R = plan?.dep; c.throttle = 1; f.parking = false; f.reverse = false; f.spoiler = false; const i = R ? ils(R, f.x, f.z) : null; const err = R ? nrm(R.hdg * DEG - f.hdg) : 0; c.steer = R ? clamp(err * 3.2 - i.lat * .035, -1, 1) : 0; c.gamma = f.ias > f.vref(5) * .92 ? 9 * DEG : undefined; if (c.gamma === undefined) delete c.gamma; c.yaw = c.steer; this.fma = ['TO/GA', 'RWY', 'TO/GA']; this.phase = 'TAKEOFF'; f.throttle = 1; return c; }
    if (this.rollout || f.onGround) { this.rollout = true; const R = plan?.arr, i = R ? ils(R, f.x, f.z) : { lat: 0 }; const err = R ? nrm(R.hdg * DEG - f.hdg) : 0; c.steer = c.yaw = clamp(err * 3.4 - i.lat * .04, -1, 1); c.throttle = f.throttle = f.gs > 32 ? .55 : 0; f.reverse = f.gs > 32; f.spoiler = true; c.brake = f.gs > 9 ? .52 : .2; this.fma = ['REV', 'ROLLOUT', 'AUTOBRK']; this.phase = 'ROLLOUT'; if (f.gs < 12) { f.reverse = false; f.spoiler = false; f.throttle = 0; this.off(); this.rollout = false; this.done = true; } return c; }
    let tgtAlt = this.alt;
    if (this.mode === 'NAV' && g) { trk = g.trk; xte = g.xte; tgtAlt = g.alt; spd = g.spd; ph = g.final ? 'APP' : g.alt > f.y + 60 ? 'CLB' : g.alt < f.y - 60 ? 'DES' : 'ALT'; const low = f.y - plan.dep.elev, near = Math.hypot(f.x - plan.dep.x, f.z - plan.dep.z) < 9000; if (!g.final && near && low < 800) spd = Math.min(spd, low < 450 ? 185 : 215); if (!g.final && near && low < 260) { trk = plan.dep.hdg * DEG; xte = null; } this.init = near && low < 900 && !g.final; }
    const R = plan?.arr, L = R && ils(R, f.x, f.z), onFinal = g?.final && this.mode === 'NAV'; const wheel = f.y - GEAR_H;
    if (onFinal) { const vr = f.vref() / KT + 4; spd = L.d > 9500 ? 185 : L.d > 7200 ? 170 : L.d > 5200 ? 155 : vr; if (f.flapIdx < 4) spd = Math.max(spd, f.vref() / KT + 6); xte = L.lat; trk = R.hdg * DEG; }
    // --- lateral
    let want = trk; if (xte !== null) { const la = onFinal ? clamp(v * 9, 500, 1500) : clamp(v * 13, 900, 3000); want = trk - Math.atan2(clamp(xte, -6000, 6000), la); } const te = nrm(want - f.track); const bl = (f.agl < 30 ? 6 : f.iasKt < 180 ? 25 : 27) * DEG; c.bank = clamp(te * (onFinal ? 1.5 : 1.25), -bl, bl);
    // --- vertical
    if (onFinal) { const dev = L.gsAlt - wheel; const vt = -v * Math.tan(GS) + clamp(dev * .11, -5.5, 3.5); gCmd = Math.atan2(vt, v); if (f.agl < 16) { const sink = lerp(-.75, -v * Math.tan(GS), clamp(f.agl / 16, 0, 1) ** .8); gCmd = Math.atan2(sink, v); c.throttle = 0; this.flare = true; this.iTh = 0; } else this.flare = false; ph = this.flare ? 'FLARE' : 'G/S'; if (L.d < -900 && f.agl > 20) { this.warn = 'GO AROUND'; } }
    else { const dh = tgtAlt - f.y; const climbG = f.iasKt < f.vref() / KT + 12 ? 1.5 * DEG : 7.5 * DEG; const lim = this.init ? Math.max(climbG, f.iasKt > f.vref(5) / KT ? 9 * DEG : 0) : climbG; gCmd = clamp(dh * .0035 / Math.max(1, v / 100), -4.2 * DEG, lim); if (gCmd > 3 * DEG && f.iasKt < spd - 8) gCmd = lerp(gCmd, 3.2 * DEG, clamp((spd - 8 - f.iasKt) / 30, 0, .8)); }
    c.gamma = gCmd;
    // --- speed
    const e = spd - f.iasKt; if (!this.flare) { const acc = (f.iasKt - (this.ls ?? f.iasKt)) / Math.max(dt, .001); this.la = damp(this.la || 0, acc, 1.2, dt); this.iTh = clamp(this.iTh + (e * .010 - this.la * .030) * dt, 0, 1); c.throttle = clamp(this.iTh + e * .030 - this.la * .09, 0, 1); } this.ls = f.iasKt; f.throttle = damp(f.throttle, c.throttle, 3, dt); c.throttle = f.throttle;
    if (copilot) configure(f, g, L, onFinal, spd); if (e < -22 && !onFinal && f.agl > 600) f.spoiler = true; else if (f.spoiler && !f.onGround && e > -8) f.spoiler = false; if (onFinal) { f.spoiler = e < -25 && f.agl > 300; f.spoilerArmed = true; }
    this.spdCmd = spd; this.altCmd = tgtAlt; this.hdgCmd = ((want / DEG) + 360) % 360; this.phase = ph; this.fma = [this.flare ? 'RETARD' : 'SPEED', onFinal ? 'LOC' : this.mode === 'NAV' ? 'LNAV' : 'HDG SEL', onFinal ? ph : this.mode === 'NAV' ? 'VNAV ' + ph : Math.abs(tgtAlt - f.y) < 40 ? 'ALT HOLD' : 'LVL CHG']; return c;
  }
}
/** Copilot: flaps and gear on schedule */
export function configure(f, g, L, onFinal, spdT) {
  const k = f.iasKt; if (f.onGround) return; const fin = onFinal || (g && g.dtg < 15000);
  if (!fin) { if (f.airborneT > 4 && f.vy > 1 && f.agl > 15 && f.agl < 2000) f.gearDown = false; if (f.agl > 250) { const t = k > 215 ? 0 : k > 190 ? 1 : 2; if (t < f.flapIdx && f.vy > -3) f.flapIdx = t; } }
  else { let t = f.flapIdx; if (k < 245) t = Math.max(t, 1); if (k < 215 && g.dtg < 13500) t = Math.max(t, 2); if (k < 192 && onFinal && L.d < 9800) { t = Math.max(t, 3); f.gearDown = true; } if (k < 172 && onFinal && L.d < 7600) t = Math.max(t, 4); f.flapIdx = t; if (onFinal && L.d < 7000) { f.gearDown = true; f.spoilerArmed = true; } }
}

/** Drives along a taxi polyline ({pts}) */
export class AutoTaxi {
  constructor() { this.i = 0; this.on = false; }
  /** limit: optional stop distance along the path; returns controls */
  drive(f, line, dt, limit = Infinity, obstacle = 1e9) {
    const P = line.pts, NG = 14.5, nx = f.x + Math.sin(f.hdg) * NG, nz = f.z - Math.cos(f.hdg) * NG; const pr = project(line, nx, nz, this.s0 ?? -1); this.s0 = pr.s; this.s = pr.s; const end = Math.min(line.len, limit) - pr.s; const la = clamp(8 + f.gs * .8, 9, 24), T = at(line, Math.min(line.len, pr.s + la)); let dx = T.x - f.x, dz = T.z - f.z; if (pr.s + la > line.len) { const L = P[P.length - 1], K = P[P.length - 2], l = Math.hypot(L.x - K.x, L.z - K.z), o = pr.s + la - line.len; dx = L.x + (L.x - K.x) / l * o - f.x; dz = L.z + (L.z - K.z) / l * o - f.z; }
    const err = nrm(Math.atan2(dx, -dz) - f.hdg); const c = { pitch: 0, roll: 0, yaw: 0, brake: 0 };
    // curvature ahead limits speed
    let v = 18; for (let d = 8; d < 130; d += 12) { const a = at(line, pr.s + d), b = at(line, pr.s + d + 14); const k = Math.abs(nrm(b.h - a.h)); const vt = k > .12 ? clamp(5.2 / (k * 1.3 + .25), 4.2, 15) : 18; v = Math.min(v, Math.sqrt(vt * vt + 2 * .75 * d)); } if (Math.abs(err) > .25) v = Math.min(v, 5.5); v = Math.min(v, Math.sqrt(Math.max(0, 2 * .62 * Math.max(0, end - .2)))); v = Math.min(v, Math.sqrt(Math.max(0, 2 * 1.0 * Math.max(0, obstacle - 12)))); if (end < 12) v = Math.min(v, .5 + end * .25); if (end < .35) v = 0;
    const lim = lerp(62, 3, clamp((f.gs / KT - 8) / 62, 0, 1) ** .62) * DEG; c.steer = clamp(Math.atan2(2 * 15.6 * (Math.abs(err) > 1.57 ? Math.sign(err) : Math.sin(err)), Math.min(Math.hypot(dx, dz), 30)) * 1.15 / lim, -1, 1);/* pure pursuit, still turning hard when far off the line */ const e = v - f.gs; c.throttle = f.throttle = e > 0 && v > 0 ? clamp(.16 + e * .12, 0, .46) : 0; c.brake = e < -.3 || v === 0 ? clamp(-e * .22 + (v === 0 ? .5 : 0), .05, .9) : 0; f.parking = false; this.end = end; c.done = end < .6 && f.gs < .15; return c;
  }
}
export function project(line, x, z, hint = -1) { let b = { s: 0, d: 1e9 }; const P = line.pts; for (let i = 0; i + 1 < P.length; i++) { const a = P[i], c = P[i + 1]; if (hint >= 0 && (c.s < hint - 40 || a.s > hint + 160)) continue; const dx = c.x - a.x, dz = c.z - a.z, l = c.s - a.s || 1, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (l * l), 0, 1), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t); if (d < b.d) b = { s: a.s + l * t, d, i }; } if (b.d > 1e8) return project(line, x, z); return b; }
export function at(line, s) { const P = line.pts; if (P.length < 2) return { x: P[0]?.x || 0, z: P[0]?.z || 0, h: 0 }; s = clamp(s, 0, line.len); let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].s <= s) lo = m; else hi = m; } const a = P[lo], b = P[lo + 1], t = (s - a.s) / (b.s - a.s || 1); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: Math.atan2(b.x - a.x, -(b.z - a.z)), id: b.id }; }
