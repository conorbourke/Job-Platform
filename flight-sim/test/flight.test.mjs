// Flies full autopilot sectors without a browser: taxi out, take off, route, ILS, autoland, taxi in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeo, groundAt, heightAt, project, AIRPORTS } from '../src/world/geo.js';
import { buildTaxiGraph, taxiOut, taxiIn, pathLine, makePlan, surfaceOn, ils } from '../src/sim/nav.js';
import { Flight, GEAR_H } from '../src/sim/physics.js';
import { Autopilot, AutoTaxi } from '../src/sim/autopilot.js';
import { DEG, KT } from '../src/core/math.js';

buildGeo(); for (const k in AIRPORTS) buildTaxiGraph(AIRPORTS[k]);
const surf = (x, z) => { for (const k in AIRPORTS) { const A = AIRPORTS[k], [e, n] = A.toLocal(x, z), s = surfaceOn(A, e, n); if (s) return s; } return heightAt(x, z) < .2 ? 'water' : 'rough'; };
const env = (wind = [0, 0, 0], turb = 0) => ({ ground: groundAt, surface: surf, wind, turb, wet: 0, t: 0 });
const log = process.env.LOG;

test('every gate can reach both runway directions and be reached from them', () => {
  for (const k in AIRPORTS) { const A = AIRPORTS[k]; for (const dir of ['west', 'east']) for (const g of A.gates) { const o = taxiOut(A, g, A.ops[dir].dep); assert.ok(o.steps?.length, `${k} ${g.id} out ${dir}`); assert.ok(!o.steps.slice(0, -1).some((s) => s.ed.runway), `${k} ${g.id} out crosses runway`);
    const R = A.rwyEnds[A.ops[dir].arr], L = ils(R, R.x, R.z), e = R.e + (A.rwyEnds[R.runway.ids.find((i) => i !== R.id)].e - R.e) * .42, n = R.n + (A.rwyEnds[R.runway.ids.find((i) => i !== R.id)].n - R.n) * .42; const o2 = A.rwyEnds[R.runway.ids.find((i) => i !== R.id)], u = [(o2.e - R.e) / R.len, (o2.n - R.n) / R.len]; const t = taxiIn(A, e, n, u, g, R.id); assert.ok(t, `${k} ${g.id} in ${dir}`); const ln = pathLine(A, t.steps); assert.ok(ln.len < 5200, `${k} ${g.id} in ${dir} ${ln.len}`); } } });

function sector(dep, arr, dir, wx) {
  const D = AIRPORTS[dep], A = AIRPORTS[arr], dR = D.rwyEnds[D.ops[dir].dep], aR = A.rwyEnds[A.ops[dir].arr], plan = makePlan(dR, aR, project), f = new Flight(), E = env(wx?.wind, wx?.turb); const out = { maxBank: 0, minAgl: 1e9, t: 0 };
  // taxi out
  const g = D.gates.find((q) => q.ryr), o = taxiOut(D, g, dR.id), line = pathLine(D, o.steps), at = new AutoTaxi(); const p0 = line.pts[0], p1 = line.pts[1]; f.reset({ x: p0.x, y: D.elev + GEAR_H, z: p0.z, hdg: Math.atan2(p1.x - p0.x, -(p1.z - p0.z)) / DEG }); let t = 0; const dt = 1 / 30;
  for (; t < 420; t += dt) { const c = at.drive(f, line, dt); f.step(dt, c, E); assert.ok(!f.crashed, f.crashed); if (c.done) break; } out.taxiOut = t; assert.ok(t < 415, `taxi out stuck at ${at.s}/${line.len}`); const L0 = ils(dR, f.x, f.z); assert.ok(Math.abs(L0.lat) < 14, `line-up offset ${L0.lat}`);
  f.flapIdx = 2; f.flapPos = 5; const ap = new Autopilot(); ap.engage(f, plan); let td = null; f.onTouchdown = (x) => { td ??= x; }; let fl = 0;
  for (t = 0; t < 1500; t += dt) { E.t = t; const c = ap.fly(f, plan, dt); f.step(dt, c, E); assert.ok(!f.crashed, `${f.crashed} @${plan.idx} agl ${f.agl}`); if (!f.onGround) { fl += dt; out.maxBank = Math.max(out.maxBank, Math.abs(f.roll / DEG)); if (fl > 75 && plan.idx < plan.pts.length - 1) out.minAgl = Math.min(out.minAgl, f.agl); } if (log && Math.round(t / dt) % 600 === 0) console.log(`${t.toFixed(0)}s wp ${plan.pts[plan.idx].name} alt ${(f.y / .3048).toFixed(0)} ias ${f.iasKt.toFixed(0)} tgt ${ap.spdCmd?.toFixed(0)}/${((ap.altCmd || 0) / .3048).toFixed(0)} thr ${f.throttle.toFixed(2)} bank ${(f.roll / DEG).toFixed(0)} dtg ${ap.g?.dtg.toFixed(0)} xte ${ap.g?.xte.toFixed(0)} fl ${f.flapIdx} g ${f.gearDown} ${ap.fma}`); if (ap.done) break; }
  out.air = fl; out.td = td; const L = ils(aR, td.x, td.z); out.tdLat = L.lat; out.tdAlong = L.along; out.stopAlong = ils(aR, f.x, f.z).along; out.rwy = aR.len;
  const ga = A.gates.find((q) => q.ryr), [e, n] = A.toLocal(f.x, f.z), u = [Math.sin(f.hdg - A.axis * DEG + Math.PI / 2), 0]; const hh = f.hdg - A.axis * DEG; const uv = [Math.cos(hh), -Math.sin(hh)]; const ti = taxiIn(A, e, n, uv, ga, aR.id), l2 = pathLine(A, ti.steps), a2 = new AutoTaxi(); for (t = 0; t < 420; t += dt) { const c = a2.drive(f, l2, dt); f.step(dt, c, E); assert.ok(!f.crashed, f.crashed); if (c.done) break; } out.taxiIn = t; const [ge, gn] = A.toLocal(f.x, f.z); out.parkErr = Math.hypot(ge - ga.e, gn - ga.n); return out;
}
for (const [a, b, d, wx] of [['EIDW', 'EGAA', 'west'], ['EIDW', 'EGAC', 'west', { wind: [7, 0, 2], turb: .4 }], ['EGAA', 'EIDW', 'west'], ['EGAC', 'EIDW', 'west'], ['EIDW', 'EGAA', 'east'], ['EGAC', 'EIDW', 'east'], ['EIDW', 'EGAC', 'east'], ['EGAA', 'EGAC', 'west'], ['EGAC', 'EGAA', 'west'], ['EGAA', 'EGAC', 'east'], ['EGAC', 'EGAA', 'east']])
  test(`autopilot sector ${a} -> ${b} (${d})`, () => { const o = sector(a, b, d, wx); console.log(a, b, d, JSON.stringify(o, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v)); assert.ok(o.td.fpm < 420, `touchdown ${o.td.fpm}`); assert.ok(Math.abs(o.tdLat) < 9, `off centre ${o.tdLat}`); assert.ok(o.tdAlong > 60 && o.tdAlong < 900, `touchdown point ${o.tdAlong}`); assert.equal(o.td.surface, 'runway'); assert.ok(o.stopAlong < o.rwy, 'overran'); assert.ok(o.minAgl > 120, `terrain ${o.minAgl}`); assert.ok(o.parkErr < 2.5, `park ${o.parkErr}`); });
