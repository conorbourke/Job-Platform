// Owns everything you can see: terrain, sea, cities, airports, aircraft, lights. Updated once per rendered frame.
import * as THREE from 'three';
import { buildGeo, AIRPORTS, groundAt } from '../world/geo.js';
import { makeGroundTiles } from '../world/groundtiles.js';
import { Terrain, makeTerrainMaterial } from '../world/terrain.js';
import { Water } from '../world/water.js';
import { Autogen } from '../world/autogen.js';
import { buildLandmarks } from '../world/landmarks.js';
import { RoadTraffic, RampTraffic } from '../world/roads.js';
import { DynamicLights, lightMaterial } from '../world/lights.js';
import { buildAirport, paveU } from '../airport/build.js';
import { Turnaround, Pushback } from '../airport/turnaround.js';
import { Crowd } from '../airport/vehicles.js';
import { PlayerJet } from '../aircraft/model.js';
import { Cockpit } from '../aircraft/cockpit.js';
import { Traffic } from '../sim/traffic.js';
import { buildTaxiGraph } from '../sim/nav.js';
import { Guides } from './guides.js';
import { Particles, Rain } from '../fx/particles.js';
import { clamp, lerp, DEG } from '../core/math.js';

export class World {
  /** Generator: yields [fraction, label] so the loading screen can breathe between the heavy steps */
  *build(engine, q) {
    const e = (this.e = engine), s = e.scene; this.q = q; yield [.02, 'Surveying the Irish coast']; buildGeo(); for (const k in AIRPORTS) buildTaxiGraph(AIRPORTS[k]); yield [.10, 'Painting fields and streets']; const g = makeGroundTiles(1024); let r; while (!(r = g.next()).done) yield [.10 + r.value * .42, 'Painting fields and streets'];
    this.mat = makeTerrainMaterial(r.value.texture); this.ter = new Terrain(s, this.mat, q); yield [.54, 'Filling the Irish Sea']; this.water = new Water(s); e.far.hide.push(this.water.mesh); this.ag = new Autogen(s, r.value.layers, q); yield [.58, 'Building Dublin and Belfast']; this.land = buildLandmarks(s, q); this.signs = []; let i = 0; for (const k in AIRPORTS) { yield [.64 + i++ * .07, `Building ${AIRPORTS[k].full}`]; buildAirport(AIRPORTS[k], s, q); this.signs.push(AIRPORTS[k].signMat); }
    yield [.85, 'Rolling out the 737']; this.jet = new PlayerJet(); s.add(this.jet.group); this.jet.group.rotation.order = 'YXZ'; yield [.90, 'Wiring the flight deck']; this.cockpit = new Cockpit(e.ckScene); yield [.93, 'Calling the ground crew']; this.turnaround = new Turnaround(s, this.jet); this.pushback = new Pushback(s); this.marshal = new Crowd(s, 2); yield [.95, 'Filing other people’s flight plans']; this.traffic = new Traffic(s, AIRPORTS, {}, q.traffic); this.roads = new RoadTraffic(s, Math.round(520 * q.traffic)); this.ramp = new RampTraffic(s, AIRPORTS);
    this.pool = new DynamicLights(s, 2400); this.guides = new Guides(s); this.parts = new Particles(s); this.rain = new Rain(s); this.spot = new THREE.SpotLight(0xfff0d8, 0, 520, .34, .85, 1.0); this.spot.position.set(0, 3.5, -19.5); this.spot.target.position.set(0, -4.2, -70); this.jet.group.add(this.spot, this.spot.target); this.lightsOn = true; this.v = new THREE.Vector3(); this.M = new THREE.Matrix4(); this.flashT = 9; yield [1, 'Ready'];
  }
  /** Place the player's aircraft from simulation state */
  pose(f, dt) { const g = this.jet.group; g.position.set(f.x, f.y, f.z); g.rotation.set(f.pitch, -f.hdg, -f.roll, 'YXZ'); this.jet.animate(f, dt); g.updateMatrixWorld(); }
  /** Build all scenery around the camera right now (behind a fade) */
  warm(cam) { for (let i = 0; i < 14; i++) this.ter.update(cam, 400); this.ag.update(cam, 1e9); }
  /** sim: Session, n: nav snapshot, show: guidance visible */
  update(dt, time, sim, n, show, storm) {
    const e = this.e, c = e.cam.position, f = sim.f, wx = sim.wx, sky = e.sky, night = sky.night; this.ter.update(c, dt > .045 ? 1 : 2); this.ag.update(c, dt > .045 ? 2 : 4); this.water.update(c, time, sky, wx); this.land.update(time, c, sky, wx); this.roads.update(time, dt, c, sky.sunDir.y); this.ramp.update(time, c, f.onGround ? f : null);
    const wet = (this.wet = lerp(this.wet ?? wx.rain, wx.rain, Math.min(1, dt * .05))); paveU.uWet.value = this.mat.userData.u.uWet.value = wet; for (const m of this.signs) m.emissiveIntensity = night * .5; this.jet.fusMat.emissiveIntensity = night * .42 * (f.engines || sim.turnaround.active ? 1 : .3);
    const lm = lightMaterial().uniforms; lm.uT.value = time; lm.uPx.value = e.Hh / (2 * Math.tan(e.cam.fov * DEG / 2)); const P = this.pool; P.begin(c); this.traffic.lights(P, night, time, c); if (night > .25) this.roads.glow(P); this.land.glow(P); sim.turnaround.beacons((x, y, z, k) => P.add(x, y, z, [1, .55, .05], 1.5, 3.2, 4, null, k.length * .17, 1.25)); this.own(P, f, sim, night); P.end();
    // landing light pool on the ground
    const ll = this.lightsOn && f.engines && f.y < 3200 ? 1 : 0; this.spot.intensity = ll * (.15 + .85 * night) * (f.gearPos > .2 || f.agl < 300 ? 1 : .3) * (f.onGround ? 130 : 420); this.spot.target.position.set(0, f.onGround ? -4.2 : -14, f.onGround ? -68 : -150); this.jet.finMat.emissiveIntensity = this.lightsOn ? night * .16 : 0;
    const t = sim.taxi, app = (sim.phase === 'approach' || (sim.phase === 'enroute' && n.R)) && !f.onGround; if (app !== this.appOn || this.appR !== sim.aR) { this.appOn = app; this.appR = sim.aR; this.guides.setApproach(app ? sim.aR : null); } this.guides.update(dt, t?.s || 0, t?.out && !sim.cleared ? t.holdS : 1e9, night, show, sim.phase === 'enroute' && sim.g && !sim.g.final ? sim.g.t : null); this.guides.ribbon.visible = show && !!t; this.guides.stand.visible = show && !!t && !t.out;
    this.marshaller(sim, time); const day = .10 + .9 * Math.pow(1 - night, 2), E = sim.env; this.parts.update(dt, E.wind, day * (.55 + .45 * (1 - wx.dark))); this.trail(dt, f, E, wet); const under = clamp((wx.top - c.y) / 400, 0, 1), cv = this.cv ||= [0, 0, 0]; if (this.cp && dt > 0) { const k = 1 / dt; for (const [i, a] of ['x', 'y', 'z'].entries()) cv[i] = lerp(cv[i], clamp((c[a] - this.cp[a]) * k, -140, 140), .3); } (this.cp ||= c.clone()).copy(c); this.rain.update(dt, wx.rain * under, [cv[0] - E.wind[0], cv[1], cv[2] - E.wind[2]], .12 + .5 * (1 - night) * (1 - .5 * wx.dark)); e.wet = wx.rain * under * (e.cockpitOn ? 1 : .16);
    // lightning
    this.flashT -= dt; let fl = 0; if (wx.storm > .4 && this.flashT < 0) { if (this.flashT < -.42) { this.flashT = 4 + Math.random() * 11; storm(1.2 + Math.random() * 4); } const q = -this.flashT; fl = (q < .07 || (q > .13 && q < .2) || (q > .29 && q < .33)) ? 1 : .15; } e.flash = fl; e.expMul = 1 + fl * .55;
  }
  own(P, f, sim, night) {
    const L = this.jet.lights, m = this.jet.group.matrixWorld, v = this.v, k = .4 + night, s = (c, col, sz, I, mode, dir, w, r) => { v.set(c[0], c[1], c[2]).applyMatrix4(m); P.add(v.x, v.y, v.z, col, sz, I, mode, dir, w, r); }; if (this.e.cockpitOn) return; if (this.lightsOn && (f.engines || night > .3)) { s(L.left, [1, .05, .03], .9, 1.7 * k); s(L.right, [.05, 1, .25], .9, 1.7 * k); s(L.tail, [1, .95, .85], .9, 1.5 * k); } if (f.engines) { s(L.top, [1, .08, .04], 1.7, 3.6, 4, null, 0, .95); s(L.bot, [1, .08, .04], 1.7, 3.6, 4, null, .5, .95); } if (f.engines && this.lightsOn && (!sim.onGroundPhase)) { s(L.left, [1, 1, 1], 2.3, 7, 4, null, .1, 1.1); s(L.right, [1, 1, 1], 2.3, 7, 4, null, .1, 1.1); const d = [Math.sin(f.hdg), .05, -Math.cos(f.hdg)]; if (f.y < 3200) for (const c of L.land) s(c, [1, .97, .88], 3.2, 9, 5, d); } else if (f.engines && this.lightsOn) s(L.taxi, [1, .96, .85], 2, 4, 5, [Math.sin(f.hdg), .05, -Math.cos(f.hdg)]);
  }
  marshaller(sim, time) { const M = this.marshal; M.begin(); if (sim.phase === 'taxiIn' && sim.taxi && sim.taxi.line.len - sim.taxi.s < 420) { const g = sim.gateTo, h = g.hdg * DEG, d = 27, x = g.x + Math.sin(h) * d - Math.cos(h) * 2.4, z = g.z - Math.cos(h) * d - Math.sin(h) * 2.4; M.add(x, g.airport.elev, z, Math.PI - h + Math.PI, time * 5, 0, 3, 2); } M.end(); }
  /** spray, dust, reverse-thrust mist */
  trail(dt, f, E, wet) { if (!f.onGround || f.gs < 22) return; this.tr = (this.tr || 0) + dt; if (this.tr < .035) return; this.tr = 0; const s = Math.sin(f.hdg), c = Math.cos(f.hdg), W = (x, z) => [f.x + x * c - z * s, f.z + x * s + z * c]; if (wet > .25) for (const x of [-2.9, 2.9]) { const p = W(x, 2.5); this.parts.add(p[0], f.y - 3, p[1], f.vx * .25 + (Math.random() - .5) * 5, 1.5 + Math.random() * 2, f.vz * .25 + (Math.random() - .5) * 5, .7, 5, .9, [.8, .84, .88], .20 * wet); } else if (f.slipT) for (const x of [-2.9, 2.9]) { const p = W(x, 2); this.parts.add(p[0], f.y - 3, p[1], f.vx * .2, 2, f.vz * .2, 1, 5, 1.6, [.42, .36, .26], .3); } if (f.reverse) for (const x of [-4.8, 4.8]) { const p = W(x, -5); this.parts.add(p[0], f.y - 2.4, p[1], f.vx * 1.08, .8, f.vz * 1.08, 1.5, 6, .7, [.85, .88, .9], .05 + .16 * wet); } }
  touchdown(f, td) { const s = Math.sin(f.hdg), c = Math.cos(f.hdg); for (const x of [-2.86, 2.86]) this.parts.puff(f.x + x * c - 1.5 * s, groundAt(f.x, f.z), f.z + x * s + 1.5 * c, f.vx, f.vz, 1 + Math.min(1, td.fpm / 500)); }
}
