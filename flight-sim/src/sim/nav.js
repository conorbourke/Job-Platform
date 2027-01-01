// Taxi graph, routing, ILS geometry, flight plans and profile guidance.
import { clamp, DEG, wrap180, wrap360, segDist, FT, lerp, NM } from '../core/math.js';

// ---- taxi network ------------------------------------------------------------
const seg = (a, b, c, d) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; return t >= -1e-4 && t <= 1.0001 && u >= -1e-4 && u <= 1.0001 ? [a[0] + r[0] * t, a[1] + r[1] * t, t] : null; };
export function buildTaxiGraph(A) {
  const nodes = [], edges = [], key = new Map(); const node = (e, n) => { for (const q of nodes) if (Math.hypot(q.e - e, q.n - n) < 2.5) return q; const q = { i: nodes.length, e, n, ed: [] }; nodes.push(q); return q; };
  const lines = A.taxiways.map((t) => ({ ...t })); for (const r of A.runways) lines.push({ id: r.ids.join('/'), pts: [r.a, r.b], runway: r });
  for (const g of A.gates) { const lane = A.taxiways.find((t) => t.id === g.lane), a = lane.pts[0], b = lane.pts[1]; const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = clamp(((g.e - a[0]) * (b[0] - a[0]) + (g.n - a[1]) * (b[1] - a[1])) / L2, 0, 1); g.entry = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; lines.push({ id: g.id, pts: [g.entry, [g.e, g.n]], gate: g }); }
  for (const l of lines) { const [a, b] = l.pts, cuts = [[a[0], a[1], 0], [b[0], b[1], 1]]; for (const m of lines) if (m !== l) { if ((l.gate && m.gate) || (l.runway && m.gate) || (l.gate && m.runway)) continue; const x = seg(a, b, m.pts[0], m.pts[1]); if (x) cuts.push(x); } cuts.sort((p, q) => p[2] - q[2]); const ns = []; for (const c of cuts) { const q = node(c[0], c[1]); if (ns[ns.length - 1] !== q) ns.push(q); }
    for (let i = 0; i + 1 < ns.length; i++) { const p = ns[i], q = ns[i + 1], ed = { a: p, b: q, id: l.id, len: Math.hypot(p.e - q.e, p.n - q.n), runway: l.runway, gate: l.gate, rwy: l.rwy, exit: l.exit }; edges.push(ed); p.ed.push(ed); q.ed.push(ed); } if (l.gate) l.gate.node = ns[ns.length - 1].e === l.gate.e && ns[ns.length - 1].n === l.gate.n ? ns[ns.length - 1] : node(l.gate.e, l.gate.n); }
  A.graph = { nodes, edges, node }; return A.graph;
}
const near = (A, e, n, f = () => true) => { let b = null, d = 1e9; for (const q of A.graph.nodes) { if (!f(q)) continue; const k = Math.hypot(q.e - e, q.n - n); if (k < d) { d = k; b = q; } } return b; };
/** Shortest taxi path. opts.rwy: id of runway whose surface may be used at the end/start only. opts.from heading avoids U-turns. */
export function findPath(A, start, goal, o = {}) {
  const dist = new Map([[start.i + '|', 0]]), prev = new Map(), open = [[0, start, null, start.i + '|']]; let end = null;
  while (open.length) { let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i; const [d, n, ein, k] = open.splice(bi, 1)[0]; if (d > dist.get(k)) continue; if (n === goal) { end = k; break; }
    for (const ed of n.ed) { if (ed === ein) continue; const m = ed.a === n ? ed.b : ed.a; if (ed.gate && ed.gate.node !== start && ed.gate.node !== goal) continue; if (ed.runway && !o.allowRunway) continue; let c = ed.len * (ed.runway ? 1.15 : 1); if (o.avoid?.has(ed)) c += 4000;
      const dir = [(m.e - n.e) / ed.len, (m.n - n.n) / ed.len]; let pd = null; if (ein) { const p = ein.a === n ? ein.b : ein.a; pd = [(n.e - p.e) / ein.len, (n.n - p.n) / ein.len]; } else if (o.hdg) pd = o.hdg; if (pd) { const dot = pd[0] * dir[0] + pd[1] * dir[1]; if (dot < -.55 && !(ein && ein.gate)) c += ein || o.hard ? 6000 : 900; else if (dot < .3) c += 25; }
      const nd = d + c, nk = m.i + '|' + A.graph.edges.indexOf(ed); if (nd < (dist.get(nk) ?? 1e12)) { dist.set(nk, nd); prev.set(nk, [k, ed, n, m]); open.push([nd, m, ed, nk]); } } }
  if (!end) return null; const out = []; let k = end; while (prev.has(k)) { const [pk, ed, n, m] = prev.get(k); out.unshift({ ed, from: n, to: m }); k = pk; } return out;
}
/** Turn a list of steps into a smooth polyline in world space with names, plus turn cues */
export function pathLine(A, steps, r = 26) {
  if (!steps?.length) return { pts: [], len: 0, cues: [] }; const raw = [[steps[0].from.e, steps[0].from.n], ...steps.map((s) => [s.to.e, s.to.n])], out = [raw[0]], tags = [steps[0].ed.id];
  for (let i = 1; i < raw.length - 1; i++) { const a = raw[i - 1], b = raw[i], c = raw[i + 1], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), u = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1], v = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2]; const cr = u[0] * v[1] - u[1] * v[0], dt = u[0] * v[0] + u[1] * v[1]; if (Math.abs(cr) < .05 && dt > 0) { out.push(b); tags.push(steps[i].ed.id); continue; }
    const k = Math.min(r * Math.tan(Math.acos(clamp(dt, -1, 1)) / 2), l1 * .48, l2 * .48, 46); const p = [b[0] - u[0] * k, b[1] - u[1] * k], q = [b[0] + v[0] * k, b[1] + v[1] * k]; for (let s = 0; s <= 8; s++) { const t = s / 8, w = 1 - t; out.push([w * w * p[0] + 2 * w * t * b[0] + t * t * q[0], w * w * p[1] + 2 * w * t * b[1] + t * t * q[1]]); tags.push(steps[s < 4 ? i - 1 : i].ed.id); } }
  out.push(raw[raw.length - 1]); tags.push(steps[steps.length - 1].ed.id); const pts = [], cues = []; let len = 0; out.forEach((p, i) => { if (i) { const d = Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]); if (d < .01) return; len += d; } const [x, z] = A.toWorld(p[0], p[1]); pts.push({ x, z, s: len, id: tags[i], e: p[0], n: p[1] }); });
  let s = 0; for (let i = 0; i < steps.length - 1; i++) { s += steps[i].ed.len; const a = steps[i], b = steps[i + 1]; if (a.ed.id === b.ed.id) continue; const h1 = Math.atan2(a.to.e - a.from.e, a.to.n - a.from.n), h2 = Math.atan2(b.to.e - b.from.e, b.to.n - b.from.n); cues.push({ s, turn: wrap180((h2 - h1) / DEG), onto: b.ed.gate ? 'Stand ' + b.ed.id : b.ed.runway ? 'Runway' : 'Taxiway ' + b.ed.id }); }
  const sc = len / Math.max(1, s); cues.forEach((c) => (c.s *= sc)); return { pts, len, cues };
}
export function taxiOut(A, gate, rwyId) { // gate -> runway entry, ending just short of / lined up on the runway
  const R = A.rwyEnds[rwyId], lane = near(A, gate.entry[0], gate.entry[1]); const entries = A.taxiways.filter((t) => t.rwy && !t.exit && R.runway.ids.includes(t.rwy)); let best = null;
  const along = (p) => Math.abs((p[0] - R.e) * (R.runway.b[0] - R.runway.a[0]) + (p[1] - R.n) * (R.runway.b[1] - R.runway.a[1])) / R.len; for (const t of entries) { const d = along(t.pts[1]); if (!best || d < best.d) best = { t, d }; }
  const end = near(A, ...best.t.pts[1]), hold = near(A, ...best.t.pts[0]); const steps = findPath(A, lane, end); const o = A.rwyEnds[R.runway.ids.find((i) => i !== R.id)], u = [(o.e - R.e) / R.len, (o.n - R.n) / R.len];
  steps.push({ ed: { id: 'RWY ' + rwyId, len: 105, runway: R.runway }, from: end, to: { e: end.e + u[0] * 105, n: end.n + u[1] * 105 } }); return { steps, entry: best.t, hold, lane, rwy: R };
}
export function taxiIn(A, e, n, hdgVec, gate, rwyId) { const R = A.rwyEnds[rwyId]; let b = null; const u = hdgVec; const onR = runwayAt(A, e, n); const cand = A.graph.nodes.filter((q) => !q.ed.every((x) => x.gate)).map((q) => { const de = q.e - e, dn = q.n - n, d = Math.hypot(de, dn), f = d < 1 ? 1 : (de * u[0] + dn * u[1]) / d; return [d + (f < .2 ? 900 : 0) + (onR && !q.ed.some((x) => x.runway) ? 500 : 0), q]; }).sort((x, y) => x[0] - y[0]).slice(0, 5); for (const [d, q] of cand) { const st = findPath(A, q, gate.node, { allowRunway: true, hdg: u }); if (!st) continue; const L = d + st.reduce((s, x) => s + x.ed.len, 0); if (!b || L < b.L) b = { L, st, q }; } if (!b) return null;
  const last = b.st[b.st.length - 1]; if (last?.ed.gate) { const l = last.ed.len, k = (l + 14.5) / l; b.st[b.st.length - 1] = { ...last, to: { e: last.from.e + (last.to.e - last.from.e) * k, n: last.from.n + (last.to.n - last.from.n) * k } }; } return { steps: b.st, from: b.q }; }   // nose stops 14.5 m past the CG mark
/** Re-plan from wherever the aircraft is: path to any graph node, avoiding runways where possible */
export function taxiFrom(A, e, n, u, goal) { let b = null; const cand = A.graph.nodes.filter((q) => !q.ed.every((x) => x.gate)).map((q) => { const de = q.e - e, dn = q.n - n, d = Math.hypot(de, dn), f = d < 1 ? 1 : (de * u[0] + dn * u[1]) / d; return [d + (f < .2 ? 900 : 0), q]; }).sort((x, y) => x[0] - y[0]).slice(0, 6); for (const [d, q] of cand) { const st = findPath(A, q, goal, { hdg: u }) || findPath(A, q, goal, { hdg: u, allowRunway: true }); if (!st?.length) continue; const L = d + st.reduce((s, x) => s + x.ed.len, 0); if (!b || L < b.L) b = { L, st }; } return b?.st || null; }
export function runwayAt(A, e, n, grow = 0) { for (const r of A.runways) { const L = r.len, ux = (r.b[0] - r.a[0]) / L, un = (r.b[1] - r.a[1]) / L, a = (e - r.a[0]) * ux + (n - r.a[1]) * un, c = Math.abs(-(e - r.a[0]) * un + (n - r.a[1]) * ux); if (a > -60 - grow && a < L + 60 + grow && c < r.w / 2 + 7 + grow) return r; } return null; }
const inPoly = (p, e, n) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > n) !== (p[j][1] > n) && e < (p[j][0] - p[i][0]) * (n - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
/** 'runway' | 'taxi' | 'grass' | null (off the field) */
export function surfaceOn(A, e, n) { const p = A.pad; if (e < p[0] || e > p[1] || n < p[2] || n > p[3]) return null; if (runwayAt(A, e, n)) return 'runway'; for (const q of A.aprons) if (inPoly(q, e, n)) return 'taxi'; for (const ed of A.graph.edges) if (!ed.runway && segDist(e, n, ed.a.e, ed.a.n, ed.b.e, ed.b.n) < (ed.ed ? 14 : 15)) return 'taxi'; for (const q of A.graph.nodes) if (q.ed.length > 1 && Math.hypot(q.e - e, q.n - n) < 30) return 'taxi'; return 'grass'; }

// ---- ILS -----------------------------------------------------------------------
export const TDZ = 320, GS = 3 * DEG;
/** Position relative to a runway end: d = metres before touchdown zone (+ on approach), lat = metres right of centreline, gsAlt = ideal wheel height AMSL */
export function ils(R, x, z) { const dx = x - R.x, dz = z - R.z, a = dx * R.ux + dz * R.uz, lat = -dx * R.uz + dz * R.ux; const d = TDZ - a; return { d, along: a, lat, gsAlt: R.elev + Math.max(0, d) * Math.tan(GS) }; }

// ---- flight plan -----------------------------------------------------------------
const pt = (name, x, z, alt, spd, o = {}) => ({ name, x, z, alt, spd, ...o });
const NAMES = { EIDW: ['ROTEV', 'NEVRI', 'PELIG', 'BOYNE', 'ROKNA'], EGAA: ['MAGEE', 'BELZU', 'MASIK', 'LAGAN', 'DONAG'], EGAC: ['BANGO', 'STRAN', 'ARDS', 'LAGAN', 'COPLA'] };
/** Builds departure -> enroute -> curved intercept -> final. Altitudes in metres AMSL, speeds in knots. */
export function makePlan(depR, arrR, proj) {
  const dA = depR.airport, aA = arrR.airport, N = NAMES, pts = []; const off = (R, along, side) => [R.x + R.ux * along - R.uz * side, R.z + R.uz * along + R.ux * side];
  const north = aA.N > dA.N; let p = off(depR, depR.len + 2300, 0); pts.push(pt('UPWND', p[0], p[1], dA.elev + 640, 190, { fly: 500 }));
  // turn toward destination in a wide arc
  const fin = off(arrR, TDZ - 11500, 0), dx = fin[0] - p[0], dz = fin[1] - p[1]; const brg = Math.atan2(dx, -dz), ch = Math.atan2(depR.ux, -depR.uz); const turn = Math.atan2(Math.sin(brg - ch), Math.cos(brg - ch)), sgn = Math.sign(turn) || 1;
  if (Math.abs(turn) > 1.9) { const a = ch + sgn * 1.45; pts.push(pt(N[dA.icao][0], p[0] + Math.sin(a) * 3600 + depR.ux * 800, p[1] - Math.cos(a) * 3600 + depR.uz * 800, 1300, 230)); }
  const short = ['EGAAEGAC', 'EGACEGAA'].includes(dA.icao + aA.icao), cruise = short ? 1000 : 2450; const way = (lat, lon, name, alt = cruise, spd = 290) => { const [x, NN] = proj(lat, lon); return pt(name, x, -NN, alt, spd); };
  let mid = []; const pair = dA.icao + aA.icao; const south = [way(53.63, -6.12, 'BALBR', 2100, 270), way(53.98, -6.02, 'COOLY'), way(54.21, -5.78, 'MOURN')];
  if (pair === 'EIDWEGAA') mid = arrR.id === '25' ? [south[0], south[1], way(54.27, -5.83, 'MOURN'), way(54.50, -5.90, 'LISBN', 1750, 240)] : [south[0], way(53.98, -6.18, 'COOLY'), way(54.25, -6.42, 'GULLN'), way(54.45, -6.62, 'NEAGH', 1500, 230)];
  else if (pair === 'EIDWEGAC') mid = arrR.id === '22' ? [south[0], south[1], south[2], way(54.50, -5.52, 'STRNG', 1700, 240)] : [south[0], south[1], way(54.27, -5.95, 'MOURN'), way(54.44, -6.05, 'DROMO', 1400, 225)];
  else if (pair === 'EGAAEIDW' || pair === 'EGACEIDW') { const w = [way(54.21, -5.78, 'MOURN'), way(53.95, -5.98, 'COOLY'), way(53.66, -6.02, 'SKERY', 1900, 260)]; if (pair === 'EGAAEIDW') w.unshift(way(54.52, -5.97, 'LAGAN', 1900, 260)); mid = ['28L', '28R'].includes(arrR.id) ? w : [w[0], way(53.9, -6.35, 'DUNDK'), way(53.60, -6.50, 'NAVAN', 1700, 240)]; }
  else if (pair === 'EGAAEGAC') mid = arrR.id === '22' ? [way(54.745, -6.14, 'ANTRM'), way(54.79, -5.84, 'CARRK')] : [way(54.66, -5.99, 'CAVEH'), way(54.57, -6.10, 'COLIN')];
  else mid = arrR.id === '25' ? [way(54.585, -6.07, 'COLIN'), way(54.66, -5.98, 'CAVEH')] : [way(54.73, -5.95, 'CARNM'), way(54.77, -6.25, 'ANTRM'), way(54.70, -6.52, 'NEAGH')];
  // drop leading points that lie behind the turn, then the approach
  pts.push(...mid); const a = off(arrR, TDZ - 15500, 0), last = pts[pts.length - 1]; const prev = [last.x, last.z]; const side = Math.sign((prev[0] - arrR.x) * -arrR.uz + (prev[1] - arrR.z) * arrR.ux) || 1;
  const k = short ? .85 : 1, iaf = off(arrR, TDZ - 13200 * k, side * 3600 * k), cf = off(arrR, TDZ - 11000 * k, 0), ff = off(arrR, TDZ - 8200 * k, 0); const g = (d) => arrR.elev + d * Math.tan(GS);
  pts.push(pt(N[aA.icao][1], iaf[0], iaf[1], g(11000 * k) + 90, 210, { phase: 'app' })); pts.push(pt('CF' + arrR.id, cf[0], cf[1], g(10400 * k), 185, { phase: 'app' })); pts.push(pt('FF' + arrR.id, ff[0], ff[1], g(8200 * k), 165, { phase: 'app' })); pts.push(pt('RW' + arrR.id, arrR.x + arrR.ux * TDZ, arrR.z + arrR.uz * TDZ, arrR.elev, 140, { phase: 'land', rwy: arrR }));
  let s = 0; pts.forEach((q, i) => { if (i) s += Math.hypot(q.x - pts[i - 1].x, q.z - pts[i - 1].z); q.s = s; }); return { dep: depR, arr: arrR, pts, len: s, idx: 0, cruise, vmax: short ? 215 : 290 };
}
/** Advance the active waypoint and return guidance: desired track, cross-track error, target altitude, distance to go */
export function guide(plan, f) {
  const P = plan.pts; const turnR = Math.max(900, f.gs * f.gs / (9.81 * .47)); while (plan.idx < P.length - 1) { const t = P[plan.idx], nx = P[plan.idx + 1], d = Math.hypot(t.x - f.x, t.z - f.z); const pv = plan.idx ? P[plan.idx - 1] : { x: plan.dep.x, z: plan.dep.z }; const l = Math.hypot(t.x - pv.x, t.z - pv.z) || 1, along = ((f.x - pv.x) * (t.x - pv.x) + (f.z - pv.z) * (t.z - pv.z)) / l, rem = l - along; const a = Math.atan2(t.x - pv.x, -(t.z - pv.z)), b = Math.atan2(nx.x - t.x, -(nx.z - t.z)), da = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))); const lead = clamp(turnR * Math.tan(Math.min(da, 2.4) / 2), 150, 3600); if (rem < lead || d < 350) plan.idx++; else break; }
  const i = plan.idx, t = P[i], pv = i ? P[i - 1] : { x: plan.dep.x, z: plan.dep.z, alt: plan.dep.elev, s: 0 }; const dx = t.x - pv.x, dz = t.z - pv.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, along = (f.x - pv.x) * ux + (f.z - pv.z) * uz, xte = -(f.x - pv.x) * uz + (f.z - pv.z) * ux, rem = Math.hypot(t.x - f.x, t.z - f.z); let dtg = rem; for (let k = i + 1; k < P.length; k++) dtg += Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z);
  // vertical: climb as able to cruise, then a continuous descent that meets the glide path
  const gp = plan.arr.elev + Math.max(0, dtg) * Math.tan(GS); let alt = Math.min(plan.cruise, Math.max(plan.arr.elev + 500, t.alt && t.phase ? t.alt : plan.cruise)); const lastLeg = t.phase === 'land'; const desc = plan.arr.elev + 560 + Math.max(0, dtg - 10500) * .052; alt = lastLeg ? gp : Math.min(plan.cruise, desc); if (i === 0) alt = Math.max(alt, 900);
  let spd = dtg > 24000 ? 290 : dtg > 17000 ? 250 : dtg > 11500 ? 210 : dtg > 7000 ? 175 : 150; if (i === 0) spd = Math.min(spd, 220); spd = Math.min(spd, plan.vmax); return { t, i, trk: Math.atan2(dx, -dz), xte, rem, dtg, alt, spd, final: lastLeg, leg: [pv, t] };
}
