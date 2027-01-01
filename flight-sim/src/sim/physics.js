// 737-800 flight model. Forces are real (lift curve, drag polar, N1 lag, ground roll); the attitude loop is "fly-by-wire":
// the player commands bank and climb angle, the model finds the angle of attack. Pure maths, no rendering, testable in node.
import { clamp, lerp, damp, DEG, KT, approach, wrap180 } from '../core/math.js';

export const G = 9.81, MASS0 = 61000, S = 124.6, GEAR_H = 3.35;
export const FLAPS = [0, 1, 5, 15, 30, 40];
const DCL = [0, .22, .52, .78, 1.05, 1.18], DCD = [0, .006, .016, .032, .062, .085], DA = [0, 1, 1, .5, 0, -.5];
const table = (t, pos) => { for (let i = 0; i < FLAPS.length - 1; i++) if (pos <= FLAPS[i + 1]) return lerp(t[i], t[i + 1], (pos - FLAPS[i]) / (FLAPS[i + 1] - FLAPS[i])); return t[t.length - 1]; };
export const rho = (h) => 1.225 * Math.exp(-h / 9200);

export class Flight {
  constructor() { this.reset({ x: 0, y: GEAR_H, z: 0, hdg: 0 }); }
  reset(o) {
    Object.assign(this, { x: o.x, y: o.y, z: o.z, hdg: o.hdg * DEG, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, throttle: 0, n1: [.2, .2], engines: o.engines ?? true, flapIdx: 0, flapPos: 0, gearDown: true, gearPos: 1, spoiler: false, spoilerPos: 0, spoilerArmed: false, reverse: false, parking: true, brake: 0, onGround: true, alpha: 0, gammaCmd: null, inPitch: 0, inRoll: 0, inYaw: 0, steer: 0, fuel: o.fuel ?? 6200, pax: o.pax ?? 189, stall: false, overspeed: false, nz: 1, crashed: null, onTouchdown: null, groundY: 0, compress: 0, thrust: 0, aoaLim: 15, slipT: 0, assist: o.assist ?? true, towed: false, rollRate: 0, airborneT: 0, trimG: 0 });
    if (o.speed) { const g = (o.gamma || 0) * DEG; this.vx = Math.sin(this.hdg) * o.speed * Math.cos(g); this.vz = -Math.cos(this.hdg) * o.speed * Math.cos(g); this.vy = o.speed * Math.sin(g); this.onGround = false; this.parking = false; this.pitch = g + 3 * DEG; this.gearDown = o.gear ?? false; this.gearPos = this.gearDown ? 1 : 0; this.throttle = o.throttle ?? .5; this.n1 = [.6, .6]; this.flapIdx = o.flaps || 0; this.flapPos = FLAPS[this.flapIdx]; this.airborneT = 99; }
    return this;
  }
  get mass() { return 41500 + this.pax * 92 + this.fuel; }
  get speed() { return Math.hypot(this.vx, this.vy, this.vz); }
  get gs() { return Math.hypot(this.vx, this.vz); }
  get ias() { return this.speed * Math.sqrt(rho(Math.max(0, this.y)) / 1.225); }
  get iasKt() { return this.ias / KT; }
  get gamma() { const v = this.speed; return v < 1 ? 0 : Math.asin(clamp(this.vy / v, -1, 1)); }
  get track() { return this.gs < .5 ? this.hdg : Math.atan2(this.vx, -this.vz); }
  get agl() { return this.y - GEAR_H - this.groundY; }
  get gross() { return this.mass * G; }
  vref(flap = this.flapPos) { const clm = this.clMax(flap); return Math.sqrt(2 * this.gross / (1.225 * S * clm)) * 1.25; }   // m/s
  vstall(flap = this.flapPos) { return Math.sqrt(2 * this.gross / (1.225 * S * this.clMax(flap))); }
  clMax(f) { return .15 + 5.2 * 14.5 * DEG * .92 + table(DCL, f); }

  /** c: {pitch:-1..1 (+ = nose up), roll:-1..1 (+ = right), yaw:-1..1, throttle:0..1, brake:0..1}; ap: optional {bank, gamma} in rad */
  step(dt, c, env) {
    if (this.crashed) return; const n = Math.max(1, Math.ceil(dt / .02)); for (let i = 0; i < n; i++) this._step(dt / n, c, env);
  }
  _step(dt, c, env) {
    const m = this.mass; this.inPitch = damp(this.inPitch, c.pitch || 0, 9, dt); this.inRoll = damp(this.inRoll, c.roll || 0, 9, dt); this.inYaw = damp(this.inYaw, c.yaw || 0, 9, dt); this.brake = c.brake || 0;
    this.gearPos = approach(this.gearPos, this.gearDown ? 1 : 0, dt / 6); this.flapPos = approach(this.flapPos, FLAPS[this.flapIdx], dt * 3.4); this.spoilerPos = approach(this.spoilerPos, this.spoiler ? 1 : 0, dt * 1.6);
    const thr = this.engines ? c.throttle ?? this.throttle : 0; for (let i = 0; i < 2; i++) { const tgt = !this.engines ? 0 : this.reverse ? .22 + .62 * Math.min(1, thr * 1.2 + .0) : .21 + .79 * thr; const rate = this.engines ? (.10 + .42 * this.n1[i]) : .07; this.n1[i] = approach(this.n1[i], tgt, dt * rate); }
    const wind = env.wind || [0, 0, 0], ax = this.vx - wind[0], ay = this.vy - wind[1], az = this.vz - wind[2], V = Math.hypot(ax, ay, az), R = rho(Math.max(0, this.y)), q = .5 * R * V * V;
    const sH = Math.sin(this.hdg), cH = Math.cos(this.hdg); this.groundY = env.ground(this.x, this.z);
    const nn = (this.n1[0] + this.n1[1]) / 2, mach = V / 330, tf = Math.pow(Math.max(0, (nn - .18) / .82), 1.75); this.thrust = tf * 232000 * Math.pow(R / 1.225, .7) * (1 - .55 * mach) * (this.reverse ? -.42 : 1) + (this.engines && !this.reverse ? 3500 * (1 - clamp(V / 60, 0, 1)) : 0);
    this.fuel = Math.max(0, this.fuel - dt * (.16 + tf * 2.1) * (this.engines ? 1 : 0)); if (this.fuel <= 0) this.engines = false;
    const ge = this.agl < 18 ? 1 - .35 * (1 - clamp(this.agl / 18, 0, 1)) : 1; // ground effect on induced drag
    const dcl = table(DCL, this.flapPos), cl0 = .15 + dcl - .55 * this.spoilerPos * (this.onGround ? 1 : .25), aLim = (14.5 + table(DA, this.flapPos)) * DEG; this.aoaLim = aLim / DEG;
    const qS = q * S; const gam = this.gamma;
    if (!this.onGround) {
      this.airborneT += dt; const v = Math.max(V, 20);
      // --- lateral: bank command
      const maxBank = (this.assist ? 42 : 67) * DEG, auth = clamp((this.ias - 35) / 40, 0, 1); let p = 0;
      if (c.bank !== undefined) p = clamp((c.bank - this.roll) * 1.5, -14 * DEG, 14 * DEG);
      else if (Math.abs(this.inRoll) > .02) { p = this.inRoll * 26 * DEG; if (this.roll * p > 0) p *= clamp((maxBank - Math.abs(this.roll)) / (12 * DEG), 0, 1); }
      else if (this.assist) p = clamp(-this.roll * 1.1, -9 * DEG, 9 * DEG); else if (Math.abs(this.roll) < 4 * DEG) p = -this.roll * .8;
      this.rollRate = damp(this.rollRate, p * auth, 5, dt); this.roll += this.rollRate * dt;
      // --- longitudinal: climb-angle command -> required lift -> angle of attack
      let gd; const gmax = 18 * DEG;
      if (c.gamma !== undefined) { gd = clamp((c.gamma - gam) * .9, -2.6 * DEG, 2.6 * DEG); this.trimG = gam; }
      else if (Math.abs(this.inPitch) > .03) { gd = this.inPitch * 4.2 * DEG * clamp(this.ias / 85, .5, 1.15); if (this.assist) { if (gam > gmax && gd > 0) gd *= clamp(1 - (gam - gmax) / (6 * DEG), 0, 1); if (gam < -gmax && gd < 0) gd *= clamp(1 - (-gam - gmax) / (6 * DEG), 0, 1); } this.trimG = gam; }
      else gd = clamp((this.trimG - gam) * .8, -2 * DEG, 2 * DEG);
      const cphi = Math.max(.35, Math.cos(this.roll)); let nz = (Math.cos(gam) + v * gd / G) / cphi; nz = clamp(nz, -.4, this.assist ? 2.2 : 2.9);
      let aReq = (nz * this.gross / Math.max(qS, 1) - cl0) / 5.2; this.stall = aReq > aLim * .93 && !this.onGround; if (aReq > aLim) { aReq = aLim; this.trimG = Math.min(this.trimG, gam); } aReq = Math.max(aReq, -6 * DEG);
      this.alpha = damp(this.alpha, aReq, 3.2, dt);
    } else { this.stall = false; this.airborneT = 0; this.alpha = damp(this.alpha, this.pitch - gam, 12, dt); this.trimG = Math.max(0, this.pitch * .6); }
    const a = this.alpha; let CL = cl0 + 5.2 * a; const CD = .0205 + .0425 * CL * CL * ge + table(DCD, this.flapPos) + .019 * this.gearPos + .052 * this.spoilerPos + (this.stall ? .05 : 0); const L = qS * CL, D = qS * CD; this.nz = L / this.gross;
    this.overspeed = this.iasKt > (this.flapIdx ? [340, 250, 250, 200, 175, 162][this.flapIdx] + 12 : 345);
    const turb = env.turb || 0; let bx = 0, by = 0; if (turb && !this.onGround) { const t = env.t || 0; by = (Math.sin(t * 2.1) * .5 + Math.sin(t * 3.7 + 1) * .35 + Math.sin(t * 6.3 + 2) * .25) * turb * .55; bx = (Math.sin(t * 1.3 + 4) + Math.sin(t * 2.9)) * turb * .006; this.roll += bx * dt * 1.6; }
    const cg = Math.cos(gam), sg = Math.sin(gam);
    if (!this.onGround) {
      // velocity axes: along track, vertical, turn
      const along = (this.thrust * Math.cos(a) - D) / m - G * sg, lift = (L + this.thrust * Math.sin(a)) / m; let v = this.speed; let tr = this.track; const turn = lift * Math.sin(this.roll) / Math.max(20, v * cg) + this.inYaw * .035 * clamp(this.ias / 80, 0, 1);
      let gd2 = (lift * Math.cos(this.roll) - G * cg) / Math.max(20, v) + by / Math.max(40, v); v = Math.max(5, v + along * dt); const g2 = clamp(gam + gd2 * dt, -1.4, 1.4); tr += turn * dt;
      this.vx = Math.sin(tr) * v * Math.cos(g2); this.vz = -Math.cos(tr) * v * Math.cos(g2); this.vy = v * Math.sin(g2);
      const wx = wind[0], wz = wind[2]; const at = Math.atan2(this.vx - wx, -(this.vz - wz)); let hd = at - this.hdg; hd = Math.atan2(Math.sin(hd), Math.cos(hd)); this.hdg += clamp(hd * 2.2, -.5, .5) * dt + this.inYaw * .02 * dt; this.pitch = damp(this.pitch, g2 + a * Math.cos(this.roll), 9, dt);
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      this._contact(env, c);
    } else this._ground(dt, c, env, L, D, V, m, qS);
    this.hdg = Math.atan2(Math.sin(this.hdg), Math.cos(this.hdg));
  }
  _contact(env, c) {
    const g = env.ground(this.x, this.z), legs = this.gearPos > .9, h = legs ? GEAR_H : 2.05; if (this.y - h > g) { const wingLow = 17 * Math.abs(Math.sin(this.roll)) - 1.2; if (this.y - wingLow < g - .2 && this.y - g < 9) { this.crashed = 'Wing strike'; } return; }
    const vs = -this.vy, surf = env.surface(this.x, this.z); this.groundY = g;
    const td = { fpm: vs / .00508, ias: this.iasKt, pitch: this.pitch / DEG, roll: this.roll / DEG, surface: surf, x: this.x, z: this.z, hdg: this.hdg / DEG };
    if (surf === 'water') { this.crashed = 'Ditched in the water'; this.y = Math.max(this.y, g + .5); return; }
    if (vs > 7.2) { this.crashed = `Hit the ground at ${Math.round(td.fpm)} ft/min`; return; } if (Math.abs(this.roll) > 17 * DEG) { this.crashed = 'Wing strike on touchdown'; return; } if (surf === 'rough') { this.crashed = 'Came down off the airfield'; return; }
    if (!legs) { this.belly = true; }
    this.y = g + h; this.onTouchdown?.(td); this.compress = Math.min(.42, vs * .11); if (vs > 3.4 && !this.spoilerArmed) { this.vy = vs * .22; this.y += .03; return; }   // bounce
    this.onGround = true; this.vy = 0; if (this.spoilerArmed) { this.spoiler = true; this.spoilerArmed = false; }
  }
  _ground(dt, c, env, L, D, V, m, qS) {
    const sH = Math.sin(this.hdg), cH = Math.cos(this.hdg); let vf = this.vx * sH - this.vz * cH, vl = this.vx * cH + this.vz * sH; const kt = Math.abs(vf) / KT;
    this.roll = damp(this.roll, 0, 5, dt); const W = this.gross, load = clamp(1 - L * Math.cos(this.pitch) / W, 0, 1); this.compress = damp(this.compress, 0, 2.5, dt);
    // rotation about the main gear
    const vr = this.vref(5) * .94; let pr; if (c.gamma !== undefined && vf > vr * .97) pr = clamp((9 * DEG - this.pitch) * 1, -3 * DEG, 3.2 * DEG); else if (this.inPitch > .05 && vf > vr * .8) pr = this.inPitch * 3.6 * DEG * clamp((vf - vr * .78) / (vr * .18), .15, 1); else pr = -(this.pitch > .002 ? 2.2 * DEG : 0);
    this.pitch = clamp(this.pitch + pr * dt, 0, 10.2 * DEG);
    const surf = env.surface(this.x, this.z), soft = surf === 'grass'; if (surf === 'water') { this.crashed = 'Rolled into the water'; return; } if (surf === 'rough') { if (kt > 25) { this.crashed = 'Left the airfield at speed'; return; } }
    const wet = env.wet || 0, mu = soft ? .11 : this.belly ? .38 : .013, br = Math.max(this.brake, this.parking ? 1 : 0) * (.40 - .14 * wet) * (soft ? .6 : 1); let acc = (this.thrust * Math.cos(this.pitch) - D * Math.sign(vf || 1)) / m;
    const fr = (mu + (this.belly ? 0 : br)) * G * load; if (this.towed) { acc = 0; } const nv = vf + acc * dt; vf = Math.abs(nv) <= fr * dt && Math.abs(acc) <= fr ? 0 : nv - Math.sign(nv) * Math.min(Math.abs(nv), fr * dt);
    // steering: tiller at low speed fading to rudder
    const lim = lerp(62, 3.0, clamp((kt - 8) / 62, 0, 1) ** .62) * DEG, st = clamp((c.steer ?? this.inYaw + (c.roll ? 0 : 0)), -1, 1) * lim; this.steer = damp(this.steer, st, 4.5, dt); const wb = 15.6; let yr = vf * Math.tan(this.steer) / wb; const latMax = (.32 - .1 * wet) * G; if (Math.abs(vf) > 1) yr = clamp(yr, -latMax / Math.abs(vf), latMax / Math.abs(vf)); this.hdg += yr * dt;
    vl = damp(vl, 0, 6 * load + .4, dt); const s2 = Math.sin(this.hdg), c2 = Math.cos(this.hdg); this.vx = s2 * vf + c2 * vl; this.vz = -c2 * vf + s2 * vl;
    const up = (L * Math.cos(this.pitch) + this.thrust * Math.sin(this.pitch)) / m - G; const wants = (this.inPitch > .1 || c.gamma !== undefined || this.ias > vr * 1.2) && !this.spoiler && !this.reverse; if (up > 0 && this.pitch > 2 * DEG && wants) { this.vy = up * dt; this.onGround = false; this.y += .02; this.trimG = 6 * DEG; this.airborneT = 0; } else this.vy = 0;
    this.x += this.vx * dt; this.z += this.vz * dt; const g = env.ground(this.x, this.z); this.groundY = g; const h = this.belly ? 2.05 : GEAR_H; if (this.onGround) this.y = damp(this.y, g + h - this.compress + Math.sin(this.pitch) * 1.1, 14, dt); if (Math.abs(this.y - g - h) > 3) this.y = g + h;
    this.slipT = soft && kt > 20 ? 1 : 0;
  }
}
