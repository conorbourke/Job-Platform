// Airport layouts. Local frame per airport: e = metres along the main runway axis, n = metres to the left of it.
// Layouts follow the real fields' general arrangement (runway headings, lengths, which side the terminal is on),
// simplified so that taxi routes stay readable and short enough to be fun.
import { DEG } from '../core/math.js';

const row = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export const AIRPORTS = {
  EIDW: {
    icao: 'EIDW', iata: 'DUB', name: 'Dublin', full: 'Dublin Airport', lat: 53.4213, lon: -6.27, elev: 74, axis: 95, mag: 3,
    pad: [-1850, 2500, -900, 1620],
    runways: [
      { ids: ['10R', '28L'], a: [-1560, -550], b: [1077, -550], w: 45, ils: true, active: true },
      { ids: ['10L', '28R'], a: [-1300, 1250], b: [1810, 1250], w: 45, ils: true, active: true },
      { ids: ['16', '34'], a: [330, 940], b: [945, -260], w: 45, ils: false, active: false },
    ],
    ops: { west: { dep: '28R', arr: '28L' }, east: { dep: '10L', arr: '10R' } },
    taxiways: [
      { id: 'B', pts: [[-1540, -360], [1060, -360]] },
      { id: 'F', pts: [[1060, -360], [1060, 1060]] },
      { id: 'N', pts: [[-1280, 1060], [1790, 1060]] },
      { id: 'E', pts: [[1060, 900], [1705, 900]] },
      { id: 'L1', pts: [[1225, 300], [1225, 900]] },
      { id: 'L2', pts: [[1465, 360], [1465, 900]] },
      { id: 'H', pts: [[1705, 360], [1705, 1060]] },
      { id: 'K', pts: [[1060, 300], [1225, 300]] },
      { id: 'S', pts: [[1060, -130], [1745, -130]] },
      { id: 'P', pts: [[1060, 85], [1270, 85]] },
      { id: 'W', pts: [[150, -360], [150, -215]] },
      { id: 'B1', pts: [[1055, -360], [1055, -550]], rwy: '28L' },
      { id: 'B2', pts: [[880, -360], [880, -550]], rwy: '28L' },
      { id: 'B7', pts: [[-1540, -360], [-1540, -550]], rwy: '28L' },
      { id: 'B3', pts: [[250, -550], [20, -360]], rwy: '28L', exit: 'w' },
      { id: 'B4', pts: [[-100, -550], [-330, -360]], rwy: '28L', exit: 'w' },
      { id: 'B5', pts: [[-500, -550], [-730, -360]], rwy: '28L', exit: 'w' },
      { id: 'B6', pts: [[-1000, -550], [-1230, -360]], rwy: '28L', exit: 'w' },
      { id: 'B8', pts: [[-260, -550], [-30, -360]], rwy: '28L', exit: 'e' },
      { id: 'B9', pts: [[330, -550], [560, -360]], rwy: '28L', exit: 'e' },
      { id: 'N1', pts: [[1790, 1060], [1790, 1250]], rwy: '28R' },
      { id: 'N2', pts: [[1560, 1060], [1560, 1250]], rwy: '28R' },
      { id: 'N8', pts: [[-1280, 1060], [-1280, 1250]], rwy: '28R' },
      { id: 'N4', pts: [[350, 1250], [120, 1060]], rwy: '28R', exit: 'w' },
      { id: 'N5', pts: [[-150, 1250], [-380, 1060]], rwy: '28R', exit: 'w' },
      { id: 'N6', pts: [[100, 1250], [330, 1060]], rwy: '28R', exit: 'e' },
      { id: 'N3', pts: [[620, 1250], [850, 1060]], rwy: '28R', exit: 'e' },
    ],
    aprons: [
      [[1035, 275], [1770, 275], [1770, 935], [1035, 935]],
      [[1035, -175], [1800, -175], [1800, 8], [1035, 8]],
      [[1035, 8], [1300, 8], [1300, 275], [1035, 275]],
      [[-20, -235], [330, -235], [330, -95], [-20, -95]],
    ],
    gates: [
      ...row(10, (i) => ({ id: String(101 + i * 2), e: 1301.5, n: 372 + i * 42, face: 0, lane: 'L1', door: [1333, 372 + i * 42 + 6], ryr: true })),
      ...row(10, (i) => ({ id: String(102 + i * 2), e: 1388.5, n: 372 + i * 42, face: 180, lane: 'L2', door: [1357, 372 + i * 42 + 6], ryr: true })),
      ...row(6, (i) => ({ id: String(201 + i * 2), e: 1541.5, n: 400 + i * 42, face: 0, lane: 'L2', door: [1573, 406 + i * 42] })),
      ...row(6, (i) => ({ id: String(202 + i * 2), e: 1628.5, n: 400 + i * 42, face: 180, lane: 'H', door: [1597, 406 + i * 42] })),
      ...row(3, (i) => ({ id: String(311 + i), e: 1140 + i * 42, n: 166, face: 90, lane: 'P', door: [1146 + i * 42, 189] })),
      ...row(5, (i) => ({ id: String(401 + i), e: 1450 + i * 64, n: -28, face: 90, lane: 'S', door: [1456 + i * 64, 4], bridge: true, heavy: true })),
    ],
  },

  EGAA: {
    icao: 'EGAA', iata: 'BFS', name: 'Belfast Intl', full: 'Belfast International', lat: 54.6575, lon: -6.2158, elev: 62, axis: 70, mag: 3,
    pad: [-1700, 1750, -950, 1120],
    runways: [
      { ids: ['07', '25'], a: [-1390, 0], b: [1390, 0], w: 45, ils: true, active: true },
      { ids: ['17', '35'], a: [760, 1000], b: [393, -856], w: 45, ils: false, active: false },
    ],
    ops: { west: { dep: '25', arr: '25' }, east: { dep: '07', arr: '07' } },
    taxiways: [
      { id: 'A', pts: [[-1370, 190], [1370, 190]] },
      { id: 'D', pts: [[-470, 335], [330, 335]] },
      { id: 'C', pts: [[-380, 190], [-380, 335]] },
      { id: 'E', pts: [[250, 190], [250, 335]] },
      { id: 'G', pts: [[-800, 190], [-800, 330]] },
      { id: 'M', pts: [[60, 0], [60, -260]], rwy: '25' },
      { id: 'A1', pts: [[1370, 190], [1370, 0]], rwy: '25' },
      { id: 'A2', pts: [[1150, 190], [1150, 0]], rwy: '25' },
      { id: 'A8', pts: [[-1370, 190], [-1370, 0]], rwy: '25' },
      { id: 'A4', pts: [[330, 0], [100, 190]], rwy: '25', exit: 'w' },
      { id: 'A5', pts: [[-60, 0], [-290, 190]], rwy: '25', exit: 'w' },
      { id: 'A6', pts: [[-500, 0], [-730, 190]], rwy: '25', exit: 'w' },
      { id: 'A7', pts: [[-220, 0], [10, 190]], rwy: '25', exit: 'e' },
      { id: 'A3', pts: [[200, 0], [430, 190]], rwy: '25', exit: 'e' },
    ],
    aprons: [
      [[-500, 300], [365, 300], [365, 478], [-500, 478]],
      [[-900, 290], [-620, 290], [-620, 440], [-900, 440]],
      [[-60, -400], [260, -400], [260, -230], [-60, -230]],
    ],
    gates: row(17, (i) => ({ id: String(i + 1), e: -440 + i * 44, n: 426.5, face: 90, lane: 'D', door: [-434 + i * 44, 482], ryr: i >= 9 })),
  },

  EGAC: {
    icao: 'EGAC', iata: 'BHD', name: 'Belfast City', full: 'George Best Belfast City', lat: 54.6181, lon: -5.8725, elev: 5, axis: 41, mag: 3,
    pad: [-1060, 1060, -700, 100],
    runways: [{ ids: ['04', '22'], a: [-915, 0], b: [915, 0], w: 45, ils: true, active: true }],
    ops: { west: { dep: '22', arr: '22' }, east: { dep: '04', arr: '04' } },
    taxiways: [
      { id: 'A', pts: [[-900, -150], [900, -150]] },
      { id: 'D', pts: [[-330, -232], [215, -232]] },
      { id: 'B', pts: [[-250, -150], [-250, -232]] },
      { id: 'C', pts: [[150, -150], [150, -232]] },
      { id: 'A1', pts: [[900, -150], [900, 0]], rwy: '22' },
      { id: 'A7', pts: [[-900, -150], [-900, 0]], rwy: '22' },
      { id: 'A4', pts: [[-130, 0], [-320, -150]], rwy: '22', exit: 'w' },
      { id: 'A6', pts: [[-500, 0], [-690, -150]], rwy: '22', exit: 'w' },
      { id: 'A3', pts: [[130, 0], [320, -150]], rwy: '22', exit: 'e' },
      { id: 'A2', pts: [[500, 0], [690, -150]], rwy: '22', exit: 'e' },
    ],
    aprons: [[[-360, -200], [245, -200], [245, -368], [-360, -368]]],
    gates: row(11, (i) => ({ id: String(i + 1), e: -290 + i * 44, n: -321.5, face: 270, lane: 'D', door: [-284 + i * 44, -374], ryr: i >= 5 && i <= 8 })),
  },
};

// ---- frame helpers ---------------------------------------------------------
// World: x = east, z = -north. face: local heading measured anticlockwise from +e (0 = facing +e, 90 = facing +n).
export function finalizeAirport(A, project) {
  const [cx, cN] = project(A.lat, A.lon);
  A.x = cx; A.N = cN;
  const h = A.axis * DEG, se = Math.sin(h), ce = Math.cos(h);
  A.toWorld = (e, n) => [cx + e * se - n * ce, -(cN + e * ce + n * se)];           // -> [x, z]
  A.toLocal = (x, z) => { const dx = x - cx, dN = -z - cN; return [dx * se + dN * ce, -dx * ce + dN * se]; };
  A.rotY = Math.PI / 2 - h;                                                          // Object3D.rotation.y for local (x=e, z=-n)
  A.faceToHeading = (face) => (((A.axis - face) % 360) + 360) % 360;
  for (const g of A.gates) { g.airport = A; [g.x, g.z] = A.toWorld(g.e, g.n); g.hdg = A.faceToHeading(g.face); }
  A.rwyEnds = {};
  for (const r of A.runways) {
    const len = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); r.len = len;
    [[r.ids[0], r.a, r.b], [r.ids[1], r.b, r.a]].forEach(([id, from, to]) => {
      const [x, z] = A.toWorld(...from), [x2, z2] = A.toWorld(...to);
      const hdg = (Math.atan2(x2 - x, -(z2 - z)) / DEG + 360) % 360;
      A.rwyEnds[id] = { id, airport: A, runway: r, e: from[0], n: from[1], x, z, x2, z2, hdg, len, elev: A.elev, ux: (x2 - x) / len, uz: (z2 - z) / len, w: r.w };
    });
  }
  return A;
}
