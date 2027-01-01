// Real-world geography of the DART line, authored from latitude / longitude.
// +x = east, -z = north, y = metres above sea level.
import { clamp, clamp01, lerp, smooth, fbm2 } from './util.js';

export const LAT0 = 53.347, LON0 = -6.2;
export const ll = (lat, lon) => [(lon - LON0) * 66526, -(lat - LAT0) * 111250];

// ---------------------------------------------------------------- stations
// kind drives the architecture generated in stations.js
export const H_STATIONS = [
  { id: 'bray', en: 'Bray', ga: 'Bré', ll: [53.2042, -6.1006], kind: 'victorian' },
  { id: 'woodbrook', en: 'Woodbrook', ga: 'Sruthán na Coille', ll: [53.2206, -6.1092], kind: 'modern' },
  { id: 'shankill', en: 'Shankill', ga: 'Seanchill', ll: [53.2364, -6.1169], kind: 'basic' },
  { id: 'killiney', en: 'Killiney', ga: 'Cill Iníon Léinín', ll: [53.2557, -6.1130], kind: 'coast' },
  { id: 'dalkey', en: 'Dalkey', ga: 'Deilginis', ll: [53.2756, -6.1033], kind: 'victorian' },
  { id: 'glenageary', en: 'Glenageary', ga: 'Gleann na gCaorach', ll: [53.2812, -6.1231], kind: 'basic' },
  { id: 'sandycove', en: 'Sandycove & Glasthule', ga: 'Cuas an Ghainimh & Glas Tuathail', ll: [53.2878, -6.1271], kind: 'basic' },
  { id: 'dunlaoghaire', en: 'Dún Laoghaire', ga: 'Dún Laoghaire', ll: [53.2951, -6.1349], kind: 'major' },
  { id: 'salthill', en: 'Salthill & Monkstown', ga: 'Cnoc an tSalainn & Baile na Manach', ll: [53.2954, -6.1521], kind: 'coast' },
  { id: 'seapoint', en: 'Seapoint', ga: 'Rinn na Mara', ll: [53.2991, -6.1651], kind: 'coast' },
  { id: 'blackrock', en: 'Blackrock', ga: 'An Charraig Dhubh', ll: [53.3027, -6.1783], kind: 'victorian' },
  { id: 'booterstown', en: 'Booterstown', ga: 'Baile an Bhóthair', ll: [53.3100, -6.1950], kind: 'coast' },
  { id: 'sydney', en: 'Sydney Parade', ga: 'Paráid Sydney', ll: [53.3206, -6.2112], kind: 'basic' },
  { id: 'sandymount', en: 'Sandymount', ga: 'Dumhach Thrá', ll: [53.3281, -6.2211], kind: 'basic' },
  { id: 'lansdowne', en: 'Lansdowne Road', ga: 'Bóthar Lansdún', ll: [53.3347, -6.2297], kind: 'basic' },
  { id: 'gcd', en: 'Grand Canal Dock', ga: 'Dugaí na Canálach Móire', ll: [53.3397, -6.2377], kind: 'glass' },
  { id: 'pearse', en: 'Pearse', ga: 'Stáisiún na bPiarsach', ll: [53.3433, -6.2483], kind: 'trainshed' },
  { id: 'tara', en: 'Tara Street', ga: 'Sráid na Teamhrach', ll: [53.3470, -6.2542], shift: -50, kind: 'elevated' },
  { id: 'connolly', en: 'Connolly', ga: 'Stáisiún Uí Chonghaile', ll: [53.3531, -6.2459], kind: 'trainshed' },
  { id: 'clontarf', en: 'Clontarf Road', ga: 'Bóthar Chluain Tarbh', ll: [53.3629, -6.2275], kind: 'modern' },
  { id: 'killester', en: 'Killester', ga: 'Cill Easra', ll: [53.3730, -6.2043], kind: 'basic' },
  { id: 'harmonstown', en: 'Harmonstown', ga: 'Baile Hearman', ll: [53.3786, -6.1913], kind: 'basic' },
  { id: 'raheny', en: 'Raheny', ga: 'Ráth Eanaigh', ll: [53.3815, -6.1770], kind: 'victorian' },
  { id: 'kilbarrack', en: 'Kilbarrack', ga: 'Cill Bharróg', ll: [53.3870, -6.1616], kind: 'basic' },
  { id: 'howthjn', en: 'Howth Junction & Donaghmede', ga: 'Gabhal Bhinn Éadair & Domhnach Míde', ll: [53.3910, -6.1564], kind: 'modern' },
  { id: 'bayside', en: 'Bayside', ga: 'Cois Bá', ll: [53.3917, -6.1369], kind: 'basic' },
  { id: 'sutton', en: 'Sutton', ga: 'Cill Fhionntain', ll: [53.3920, -6.1148], kind: 'victorian' },
  { id: 'howth', en: 'Howth', ga: 'Binn Éadair', ll: [53.3893, -6.0760], kind: 'victorian' },
];
export const A_STATIONS = [
  { id: 'clongriffin', en: 'Clongriffin', ga: 'Cluain Ghrífín', ll: [53.4032, -6.1484], kind: 'modern' },
  { id: 'airport', en: 'Dublin Airport', ga: 'Aerfort Bhaile Átha Cliath', ll: [53.4262, -6.2400], kind: 'airport' },
];
const JN = 24; // index of Howth Junction

const H_WAY = [
  [53.1945, -6.0935], [53.1985, -6.0962], [53.2042, -6.1006], [53.2076, -6.1026], [53.2130, -6.1054], [53.2206, -6.1092],
  [53.2290, -6.1132], [53.2364, -6.1169], [53.2440, -6.1172], [53.2500, -6.1150], [53.2557, -6.1130], [53.2610, -6.1096],
  [53.2655, -6.1040], [53.2692, -6.1005], [53.2725, -6.1003], [53.2756, -6.1033], [53.2783, -6.1108], [53.2812, -6.1231],
  [53.2843, -6.1262], [53.2878, -6.1271], [53.2918, -6.1298], [53.2951, -6.1349], [53.2963, -6.1420], [53.2954, -6.1521],
  [53.2966, -6.1595], [53.2991, -6.1651], [53.3009, -6.1716], [53.3027, -6.1783], [53.3058, -6.1870], [53.3100, -6.1950],
  [53.3160, -6.2047], [53.3206, -6.2112], [53.3281, -6.2211], [53.3347, -6.2297], [53.3397, -6.2377], [53.3417, -6.2432],
  [53.3433, -6.2483], [53.3450, -6.2524], [53.3470, -6.2545], [53.3492, -6.2541], [53.3513, -6.2502], [53.3531, -6.2459],
  [53.3562, -6.2402], [53.3594, -6.2340], [53.3629, -6.2275], [53.3680, -6.2160], [53.3730, -6.2043], [53.3765, -6.1966],
  [53.3786, -6.1913], [53.3803, -6.1845], [53.3815, -6.1770], [53.3842, -6.1685], [53.3870, -6.1616], [53.3910, -6.1564],
  [53.3924, -6.1490], [53.3919, -6.1369], [53.3918, -6.1250], [53.3920, -6.1148], [53.3918, -6.1030], [53.3905, -6.0885],
  [53.3893, -6.0760], [53.3889, -6.0722],
];
const A_TAIL = [
  [53.3935, -6.1535], [53.3980, -6.1505], [53.4032, -6.1484], [53.4085, -6.1478], [53.4132, -6.1530], [53.4160, -6.1640],
  [53.4185, -6.1830], [53.4215, -6.2060], [53.4243, -6.2250], [53.4262, -6.2400], [53.4268, -6.2450],
];

// ---------------------------------------------------------------- zones
// [position, {e: rail elevation, v: speed limit km/h, L:[type, ground offset, landuse], R:[...]}]
// position is in "station units": 3.4 = 40% of the way from station 3 to station 4. L = west / inland when heading north.
export const H_ZONES = [
  [-0.6, { e: 9, v: 60, L: ['cut', 3, 'suburb'], R: ['grade', -0.6, 'prom'] }],
  [-0.15, { e: 6, v: 60, L: ['grade', -0.6, 'town'], R: ['grade', -0.6, 'prom'] }],
  [0.12, { e: 6, v: 60, L: ['emb', -3, 'town'], R: ['emb', -3, 'prom'] }],
  [0.222, { e: 7, v: 80, L: ['bridge', -8, 'none'], R: ['bridge', -8, 'none'] }],
  [0.262, { e: 7.5, v: 100, L: ['grade', -0.8, 'fields'], R: ['grade', -0.8, 'fields'] }],
  [0.7, { e: 13, v: 100, L: ['grade', -0.6, 'golf'], R: ['grade', -0.6, 'golf'] }],
  [0.85, { e: 16, v: 100, L: ['grade', -0.6, 'modern'], R: ['grade', -0.6, 'golf'] }],
  [1.25, { e: 19, v: 100, L: ['cut', 2.5, 'fields'], R: ['emb', -1.5, 'fields'] }],
  [1.7, { e: 24, v: 100, L: ['cut', 3, 'suburb'], R: ['cut', 2.5, 'suburb'] }],
  [2.3, { e: 23, v: 100, L: ['cut', 2.5, 'suburb'], R: ['grade', -0.6, 'suburb'] }],
  [2.55, { e: 17, v: 100, L: ['cut', 4, 'villas'], R: ['emb', -3, 'fields'] }],
  [2.78, { e: 12, v: 80, L: ['cut', 6, 'villas'], R: ['seaemb', -8, 'sea'] }],
  [3.3, { e: 14, v: 80, L: ['cut', 9, 'villas'], R: ['seaemb', -10, 'sea'] }],
  [3.55, { e: 19, v: 60, L: ['rock', 14, 'wood'], R: ['seaemb', -16, 'sea'] }],
  [3.73, { e: 23, v: 60, L: ['rock', 15, 'wood'], R: ['rock', 9, 'wood'] }],
  [3.765, { e: 23.5, v: 60, L: ['tunnel', 14, 'wood'], R: ['tunnel', 14, 'wood'] }],
  [3.835, { e: 24, v: 60, L: ['rock', 10, 'villas'], R: ['rock', 9, 'villas'] }],
  [3.9, { e: 24, v: 60, L: ['wall', 4, 'victorian'], R: ['wall', 4, 'victorian'] }],
  [4.3, { e: 24, v: 80, L: ['wall', 5.3, 'victorian'], R: ['wall', 5.3, 'victorian'] }],
  [5.3, { e: 20, v: 80, L: ['wall', 5.6, 'victorian'], R: ['wall', 5.6, 'victorian'] }],
  [6.3, { e: 11, v: 80, L: ['wall', 6.2, 'victorian'], R: ['wall', 6.2, 'victorian'] }],
  [6.75, { e: 5, v: 60, L: ['wall', 6.5, 'town'], R: ['wall', 5.6, 'town'] }],
  [6.93, { e: 4.5, v: 60, L: ['wall', 6.5, 'town'], R: ['grade', -0.6, 'harbour'] }],
  [7.35, { e: 4.5, v: 80, L: ['wall', 5.5, 'victorian'], R: ['grade', -0.6, 'harbour'] }],
  [7.95, { e: 4.5, v: 80, L: ['wall', 4, 'victorian'], R: ['sea', -4, 'sea'] }],
  [9.4, { e: 4.5, v: 80, L: ['wall', 4, 'villas'], R: ['sea', -4, 'sea'] }],
  [9.8, { e: 4.6, v: 80, L: ['wall', 3.4, 'town'], R: ['sea', -4, 'sea'] }],
  [10.25, { e: 4.4, v: 100, L: ['grade', -0.9, 'park'], R: ['sea', -4, 'sea'] }],
  [10.75, { e: 4.2, v: 100, L: ['emb', -3, 'marsh'], R: ['sea', -4, 'sea'] }],
  [11.45, { e: 4.2, v: 100, L: ['grade', -0.6, 'victorian'], R: ['sea', -4, 'sea'] }],
  [11.68, { e: 4, v: 100, L: ['grade', -0.35, 'victorian'], R: ['grade', -0.35, 'suburb'] }],
  [12.6, { e: 4, v: 100, L: ['grade', -0.35, 'victorian'], R: ['grade', -0.35, 'victorian'] }],
  [13.7, { e: 4, v: 80, L: ['grade', -0.35, 'victorian'], R: ['grade', -0.35, 'stadium'] }],
  [14.25, { e: 4.5, v: 80, L: ['grade', -0.6, 'terrace'], R: ['grade', -0.6, 'terrace'] }],
  [14.55, { e: 7.4, v: 60, L: ['via', -5.6, 'terrace'], R: ['via', -5.6, 'docks'] }],
  [14.85, { e: 8.5, v: 50, L: ['via', -6, 'docks'], R: ['via', -6, 'docks'] }],
  [15.35, { e: 9, v: 50, L: ['via', -6.2, 'city'], R: ['via', -6.2, 'docks'] }],
  [15.7, { e: 9, v: 50, L: ['via', -6.2, 'city'], R: ['via', -6.2, 'city'] }],
  [17.075, { e: 9.3, v: 50, L: ['bridge', -10, 'none'], R: ['bridge', -10, 'none'] }],
  [17.2, { e: 9.3, v: 50, L: ['via', -6.2, 'city'], R: ['via', -6.2, 'city'] }],
  [17.85, { e: 9.3, v: 50, L: ['via', -6, 'city'], R: ['via', -6, 'city'] }],
  [18.2, { e: 9.3, v: 60, L: ['emb', -4, 'city'], R: ['emb', -4, 'industrial'] }],
  [18.55, { e: 9, v: 80, L: ['emb', -4, 'terrace'], R: ['emb', -4, 'industrial'] }],
  [18.87, { e: 9, v: 80, L: ['emb', -4.5, 'suburb'], R: ['emb', -4.5, 'park'] }],
  [19.2, { e: 9.5, v: 100, L: ['emb', -2.5, 'suburb'], R: ['emb', -2.5, 'suburb'] }],
  [19.55, { e: 13, v: 100, L: ['cut', 2, 'suburb'], R: ['cut', 2, 'suburb'] }],
  [19.85, { e: 15, v: 100, L: ['cut', 4.5, 'suburb'], R: ['cut', 4.5, 'suburb'] }],
  [20.9, { e: 17, v: 100, L: ['cut', 4.5, 'suburb'], R: ['cut', 4.5, 'suburb'] }],
  [21.3, { e: 17, v: 100, L: ['cut', 2, 'suburb'], R: ['grade', -0.6, 'park'] }],
  [21.75, { e: 16, v: 100, L: ['emb', -4, 'suburb'], R: ['emb', -4, 'suburb'] }],
  [22.3, { e: 15, v: 100, L: ['grade', -0.6, 'suburb'], R: ['grade', -0.6, 'suburb'] }],
  [22.75, { e: 14, v: 100, L: ['emb', -4, 'suburb'], R: ['emb', -4, 'suburb'] }],
  [23.4, { e: 13, v: 80, L: ['emb', -2, 'industrial'], R: ['emb', -2, 'suburb'] }],
  [24.3, { e: 11, v: 60, L: ['grade', -0.6, 'park'], R: ['grade', -0.6, 'suburb'] }],
  [24.7, { e: 7, v: 80, L: ['grade', -0.6, 'suburb'], R: ['grade', -0.6, 'suburb'] }],
  [25.5, { e: 5, v: 80, L: ['grade', -0.35, 'suburb'], R: ['grade', -0.35, 'suburb'] }],
  [26.3, { e: 4, v: 80, L: ['seaemb', -2.5, 'sea'], R: ['grade', -0.35, 'suburb'] }],
  [26.72, { e: 4, v: 60, L: ['seaemb', -2.5, 'sea'], R: ['cut', 2, 'wood'] }],
  [26.9, { e: 4, v: 40, L: ['grade', -0.6, 'harbour'], R: ['grade', -0.5, 'town'] }],
  [27.3, { e: 4, v: 30, L: ['grade', -0.6, 'harbour'], R: ['grade', -0.5, 'town'] }],
];
// Airport branch: units 0 = Howth Junction, 1 = Clongriffin, 2 = Airport
export const A_ZONES = [
  [0, { e: 12, v: 60, L: ['grade', -0.6, 'industrial'], R: ['grade', -0.6, 'park'] }],
  [0.35, { e: 12, v: 80, L: ['grade', -0.6, 'suburb'], R: ['grade', -0.6, 'suburb'] }],
  [0.75, { e: 13, v: 100, L: ['grade', -0.6, 'modern'], R: ['grade', -0.6, 'modern'] }],
  [1.1, { e: 15, v: 100, L: ['emb', -2, 'fields'], R: ['emb', -2, 'fields'] }],
  [1.35, { e: 27, v: 120, L: ['cut', 2, 'fields'], R: ['cut', 2, 'fields'] }],
  [1.6, { e: 42, v: 120, L: ['grade', -0.6, 'fields'], R: ['grade', -0.6, 'fields'] }],
  [1.84, { e: 56, v: 100, L: ['emb', -4, 'industrial'], R: ['emb', -4, 'airport'] }],
  [1.93, { e: 61, v: 60, L: ['via', -6, 'airport'], R: ['via', -6, 'airport'] }],
  [2.2, { e: 62, v: 30, L: ['via', -6, 'airport'], R: ['via', -6, 'airport'] }],
];

// Level crossings, road over-bridges and under-bridges (positions in station units)
export const H_LEVEL = [11.7, 12.13, 13.14, 13.42, 14.14, 25.45, 26.12, 26.55];
export const H_OVER = [-0.35, 1.78, 2.22, 4.14, 4.42, 4.72, 5.17, 5.5, 5.8, 6.2, 6.5, 6.8, 19.88, 20.14, 20.5, 20.88, 21.14];
export const H_FOOT = [2.6, 7.5, 9.3, 10.5, 12.5, 18.7, 22.4, 24.6, 25.2];

// ---------------------------------------------------------------- rail path
const DS = 5;

function catmull(pts, step = 4) {
  const out = [];
  const P = (i) => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const d = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1])));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = lerp(t1, t2, k / n);
      const r = [0, 1].map((c) => {
        const A1 = i === 0 ? p1[c] : ((t1 - t) * p0[c] + (t - t0) * p1[c]) / (t1 - t0);
        const A2 = ((t2 - t) * p1[c] + (t - t1) * p2[c]) / (t2 - t1);
        const A3 = i === pts.length - 2 ? p2[c] : ((t3 - t) * p2[c] + (t - t2) * p3[c]) / (t3 - t2);
        const B1 = ((t2 - t) * A1 + (t - t0) * A2) / (t2 - t0);
        const B2 = ((t3 - t) * A2 + (t - t1) * A3) / (t3 - t1);
        return ((t2 - t) * B1 + (t - t1) * B2) / (t2 - t1);
      });
      out.push(r);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

function resample(pts, ds) {
  const out = [pts[0].slice()];
  let acc = 0, prev = pts[0];
  for (let i = 1; i < pts.length; i++) {
    let cur = pts[i];
    let d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    while (acc + d >= ds) {
      const t = (ds - acc) / d;
      const p = [lerp(prev[0], cur[0], t), lerp(prev[1], cur[1], t)];
      out.push(p); prev = p;
      d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      acc = 0;
    }
    acc += d; prev = cur;
  }
  return out;
}

function smoothLine(pts, iters, pin = 1) {
  let a = pts.map((p) => p.slice());
  for (let k = 0; k < iters; k++) {
    const b = a.map((p) => p.slice());
    for (let i = pin; i < a.length - 1; i++) {
      b[i][0] = a[i][0] * 0.5 + (a[i - 1][0] + a[i + 1][0]) * 0.25;
      b[i][1] = a[i][1] * 0.5 + (a[i - 1][1] + a[i + 1][1]) * 0.25;
    }
    a = b;
  }
  return a;
}

export class Path {
  constructor(name, pts, stations, zones, startUnit) {
    this.name = name;
    this.ds = DS;
    const n = (this.n = pts.length);
    this.len = (n - 1) * DS;
    this.X = new Float64Array(n); this.Z = new Float64Array(n);
    this.TX = new Float64Array(n); this.TZ = new Float64Array(n);
    this.K = new Float64Array(n); this.E = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.X[i] = pts[i][0]; this.Z[i] = pts[i][1]; }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = this.X[b] - this.X[a], dz = this.Z[b] - this.Z[a], l = Math.hypot(dx, dz);
      this.TX[i] = dx / l; this.TZ[i] = dz / l;
    }
    for (let i = 1; i < n - 1; i++) {
      // signed curvature; positive = turning right when travelling in +s
      const c = this.TX[i - 1] * this.TZ[i + 1] - this.TZ[i - 1] * this.TX[i + 1];
      this.K[i] = Math.asin(clamp(c, -1, 1)) / (2 * DS);
    }
    for (let k = 0; k < 6; k++) for (let i = 1; i < n - 1; i++) this.K[i] = (this.K[i - 1] + 2 * this.K[i] + this.K[i + 1]) / 4;

    this.startUnit = startUnit;
    this.stations = stations.map((st, i) => {
      const [x, z] = ll(...st.ll);
      let best = 1e18, bi = 0;
      for (let j = 0; j < n; j++) {
        const d = (this.X[j] - x) ** 2 + (this.Z[j] - z) ** 2;
        if (d < best) { best = d; bi = j; }
      }
      return { ...st, index: i, unit: startUnit + i, s: bi * DS + (st.shift || 0), path: this };
    });
    this.zones = zones.map(([p, z]) => ({ p, s: this.unitToS(p), ...z }));
    // rail elevation: piecewise-linear knots then heavily smoothed
    const E = this.E;
    for (let i = 0; i < n; i++) {
      const s = i * DS;
      let k = 0;
      while (k < this.zones.length - 1 && this.zones[k + 1].s <= s) k++;
      const a = this.zones[k], b = this.zones[Math.min(k + 1, this.zones.length - 1)];
      E[i] = a === b ? a.e : lerp(a.e, b.e, clamp01((s - a.s) / (b.s - a.s)));
    }
    const W = 26, src = E.slice();
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        let sum = 0, c = 0;
        for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) { sum += src[j]; c++; }
        E[i] = sum / c;
      }
      src.set(E);
    }
    // ground levels left & right (absolute), softened across zone changes
    this.GL = new Float64Array(n); this.GR = new Float64Array(n);
    this.ZI = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * DS;
      let k = 0;
      while (k < this.zones.length - 1 && this.zones[k + 1].s <= s) k++;
      this.ZI[i] = k;
      this.GL[i] = this.zones[k].L[1]; this.GR[i] = this.zones[k].R[1];
    }
    for (const G of [this.GL, this.GR]) {
      const g = G.slice();
      for (let i = 0; i < n; i++) {
        let sum = 0, c = 0;
        for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) { sum += g[j]; c++; }
        G[i] = sum / c + E[i];
      }
    }
  }

  unitToS(u) {
    const st = this.stations, k = u - this.startUnit;
    if (k <= 0) return clamp(st[0].s + k * 1900, 0, this.len);
    const last = st.length - 1;
    if (k >= last) return clamp(st[last].s + (k - last) * 1000, 0, this.len);
    const i = Math.floor(k);
    return lerp(st[i].s, st[i + 1].s, k - i);
  }

  zoneAt(s) { return this.zones[this.ZI[clamp(Math.round(s / DS), 0, this.n - 1)]]; }
  limitAt(s) { return this.zoneAt(s).v; }
  curvature(s) { return this.K[clamp(Math.round(s / DS), 0, this.n - 1)]; }
  elev(s) { const f = clamp(s / DS, 0, this.n - 1.001), i = f | 0, t = f - i; return this.E[i] * (1 - t) + this.E[i + 1] * t; }
  groundL(s) { const f = clamp(s / DS, 0, this.n - 1.001), i = f | 0, t = f - i; return this.GL[i] * (1 - t) + this.GL[i + 1] * t; }
  groundR(s) { const f = clamp(s / DS, 0, this.n - 1.001), i = f | 0, t = f - i; return this.GR[i] * (1 - t) + this.GR[i + 1] * t; }

  /** Centre-line frame at s: position + unit tangent. Extrapolates beyond the ends. */
  frame(s, o = {}) {
    let f = s / DS, ext = 0;
    if (f < 0) { ext = s; f = 0; }
    if (f > this.n - 1.001) { ext = s - (this.n - 1.001) * DS; f = this.n - 1.001; }
    const i = f | 0, t = f - i;
    let tx = this.TX[i] * (1 - t) + this.TX[i + 1] * t, tz = this.TZ[i] * (1 - t) + this.TZ[i + 1] * t;
    const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    o.x = this.X[i] * (1 - t) + this.X[i + 1] * t + tx * ext;
    o.z = this.Z[i] * (1 - t) + this.Z[i + 1] * t + tz * ext;
    o.y = this.E[i] * (1 - t) + this.E[i + 1] * t;
    o.tx = tx; o.tz = tz;
    return o;
  }
  /** World position at (s, d); d positive = right of +s direction. */
  at(s, d, o = {}) {
    this.frame(s, o);
    o.x += -o.tz * d; o.z += o.tx * d;
    return o;
  }
}

function buildPaths() {
  const H = smoothLine(resample(catmull(H_WAY.map((p) => ll(...p))), DS), 260);
  const hp = resample(H, DS);
  const pathH = new Path('H', hp, H_STATIONS, H_ZONES, 0);
  const sj = pathH.stations[JN].s + 110;
  const ij = Math.round(sj / DS);
  // steer a virtual train from the junction onto the airport alignment so the turnout stays gentle
  const target = smoothLine(resample(catmull([hp[ij], ...A_TAIL.map((p) => ll(...p))]), DS), 300);
  const tail = [hp[ij].slice()];
  let hx = hp[ij][0], hz = hp[ij][1], ang = Math.atan2(pathH.TZ[ij], pathH.TX[ij]), curv = pathH.K[ij];
  for (let k = 0, ti = 0; ti < target.length - 2 && k < 4000; k++) {
    let near = ti, nd = 1e9;
    for (let q = Math.max(0, ti - 40); q < Math.min(target.length, ti + 40); q++) {
      const dd = Math.hypot(target[q][0] - hx, target[q][1] - hz);
      if (dd < nd) { nd = dd; near = q; }
    }
    ti = Math.min(target.length - 1, near + 18);
    let da = Math.atan2(target[ti][1] - hz, target[ti][0] - hx) - ang;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const want = clamp((2 * Math.sin(da)) / 90, -1 / 330, 1 / 330);
    curv += clamp(want - curv, -0.00016, 0.00016);
    ang += curv * DS; hx += Math.cos(ang) * DS; hz += Math.sin(ang) * DS;
    tail.push([hx, hz]);
  }
  const ap = resample([...hp.slice(0, ij), ...tail], DS);
  // full airport route = shared trunk + tail
  const trunkZones = H_ZONES.filter(([p]) => p < JN);
  const stations = [...H_STATIONS.slice(0, JN + 1), ...A_STATIONS];
  const aZones = A_ZONES.filter(([p]) => p > 0.1).map(([p, z]) => [p + JN, z]);
  const pathA = new Path('A', ap, stations, [...trunkZones, ...aZones], 0);
  // keep trunk geometry strictly identical (elevation smoothing differs slightly near the junction)
  for (let i = 0; i < ij; i++) {
    for (const k of ['X', 'Z', 'TX', 'TZ', 'K', 'E', 'GL', 'GR']) pathA[k][i] = pathH[k][i];
  }
  for (let i = ij; i < ij + 80; i++) {
    const t = smooth(0, 80, i - ij), dE = pathH.E[ij - 1] - pathA.E[ij + 1];
    for (const k of ['E', 'GL', 'GR']) pathA[k][i] += dE * (1 - t);
  }
  pathA.jn = pathH.jn = ij * DS;
  return { H: pathH, A: pathA };
}
export const PATHS = buildPaths();
export const JN_S = PATHS.H.jn;

// ---------------------------------------------------------------- coast line
const T = (p0, p1, d, n = 30) => {
  const P = PATHS.H, a = P.unitToS(p0), b = P.unitToS(p1), out = [];
  for (let i = 0; i <= n; i++) { const o = P.at(lerp(a, b, i / n), d); out.push([o.x, o.z]); }
  return out;
};
const C = (...pts) => pts.map((p) => ll(...p));

export const LAND = [
  ...C([53.10, -6.040], [53.144, -6.060], [53.165, -6.062], [53.180, -6.0665], [53.190, -6.0735], [53.1935, -6.0845], [53.1985, -6.0925], [53.2030, -6.0960],
    [53.2070, -6.0972], [53.2078, -6.1000], [53.20785, -6.1110], [53.2083, -6.1110], [53.20835, -6.1000], [53.2088, -6.0985], [53.2130, -6.1012], [53.2200, -6.1045], [53.2300, -6.1078], [53.2390, -6.1102], [53.2460, -6.1120]),
  ...T(2.8, 3.5, 62), ...T(3.52, 3.68, 40),
  ...C([53.2712, -6.0950], [53.2735, -6.0905], [53.2760, -6.0912], [53.2790, -6.0935], [53.2830, -6.1000], [53.2858, -6.1050], [53.2878, -6.1100],
    [53.2892, -6.1132], [53.2888, -6.1165], [53.2898, -6.1210], [53.2912, -6.1252], [53.2938, -6.1278], [53.2952, -6.1312]),
  ...T(7.06, 7.9, 95, 12), ...T(8.0, 11.64, 15, 120),
  ...C([53.3178, -6.2030], [53.3215, -6.2050], [53.3260, -6.2085], [53.3310, -6.2110], [53.3343, -6.2110], [53.3352, -6.1950], [53.3380, -6.1880], [53.3402, -6.1850], [53.3420, -6.1900],
    [53.3436, -6.2050], [53.3448, -6.2200], [53.3454, -6.2285], [53.3460, -6.2400], [53.3470, -6.2500], [53.34735, -6.2560], [53.3470, -6.2610], [53.3463, -6.2700], [53.3460, -6.3000], [53.3466, -6.3000],
    [53.3471, -6.2700], [53.3479, -6.2610], [53.34825, -6.2560], [53.3478, -6.2500], [53.3470, -6.2400], [53.3466, -6.2285], [53.3466, -6.2200], [53.3460, -6.2050], [53.3458, -6.1940],
    [53.3478, -6.1890], [53.3520, -6.1900], [53.3545, -6.2100], [53.3570, -6.2190], [53.3598, -6.2262], [53.3618, -6.2235], [53.3622, -6.2160], [53.3610, -6.2040], [53.3602, -6.1950],
    [53.3622, -6.1800], [53.3672, -6.1712], [53.3740, -6.1560], [53.3810, -6.1440], [53.3872, -6.1340], [53.3885, -6.1230], [53.3885, -6.1130], [53.3800, -6.1135], [53.3732, -6.1092],
    [53.3652, -6.1000], [53.3612, -6.0750], [53.3608, -6.0530], [53.3700, -6.0498], [53.3780, -6.0515], [53.3868, -6.0500], [53.3885, -6.0600], [53.3890, -6.0660]),
  ...C([53.3902, -6.0700]), ...T(27.0, 26.9, -60, 4), ...T(26.85, 26.3, -34, 20),
  ...C([53.3935, -6.1050], [53.3975, -6.1105], [53.4020, -6.1150], [53.4010, -6.1185], [53.3960, -6.1235], [53.3990, -6.1285], [53.4080, -6.1330], [53.4150, -6.1400], [53.4200, -6.1395],
    [53.4215, -6.1240], [53.4300, -6.1190], [53.4450, -6.1080], [53.4700, -6.1000]),
  ...C([53.4900, -6.45], [53.05, -6.45]),
];
export const ISLANDS = [
  C([53.3655, -6.1725], [53.3700, -6.1600], [53.3770, -6.1420], [53.3830, -6.1265], [53.3822, -6.1220], [53.3760, -6.1340], [53.3690, -6.1480], [53.3640, -6.1640]), // Bull Island
  C([53.2735, -6.0868], [53.2722, -6.0828], [53.2700, -6.0830], [53.2702, -6.0862]), // Dalkey Island
  C([53.4068, -6.0700], [53.4075, -6.0620], [53.4042, -6.0580], [53.4030, -6.0650]), // Ireland's Eye
];

// inland water: Grand Canal Dock basin, drawn as holes in the land
export const PONDS = [
  (() => { const P = PATHS.H, out = []; for (const [u, d] of [[15.18, 22], [15.36, 22], [15.4, 95], [15.16, 110]]) { const o = P.at(P.unitToS(u), d); out.push([o.x, o.z]); } return out; })(),
  C([53.3433, -6.2352], [53.3440, -6.2325], [53.3408, -6.2318], [53.3402, -6.2340]),
];

// ---------------------------------------------------------------- signed distance raster
export const WB = { x0: -10800, x1: 11600, z0: -12800, z1: 24200 };
const CELL = 25;
const SW = Math.ceil((WB.x1 - WB.x0) / CELL) + 1, SH = Math.ceil((WB.z1 - WB.z0) / CELL) + 1;
export const SDF = new Float32Array(SW * SH);
export const SDFW = SW, SDFH = SH, SDFC = CELL;

function polySdf(poly, x, z) {
  let d = 1e18, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
    const ex = bx - ax, ez = bz - az, wx = x - ax, wz = z - az;
    const t = clamp01((wx * ex + wz * ez) / (ex * ex + ez * ez + 1e-9));
    const dx = wx - ex * t, dz = wz - ez * t, q = dx * dx + dz * dz;
    if (q < d) d = q;
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? Math.sqrt(d) : -Math.sqrt(d);
}
function sdfExact(x, z) {
  let d = polySdf(LAND, x, z);
  if (d < 0 || d < 300) for (const isl of ISLANDS) d = Math.max(d, polySdf(isl, x, z));
  if (d > 0) for (const p of PONDS) d = Math.min(d, -polySdf(p, x, z));
  return d;
}
(function buildSdf() {
  const K = 8, cw = Math.ceil(SW / K) + 2, ch = Math.ceil(SH / K) + 2;
  const coarse = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) coarse[j * cw + i] = sdfExact(WB.x0 + i * K * CELL, WB.z0 + j * K * CELL);
  for (let j = 0; j < SH; j++) {
    const cj = j / K, j0 = cj | 0, fj = cj - j0;
    for (let i = 0; i < SW; i++) {
      const ci = i / K, i0 = ci | 0, fi = ci - i0;
      const o = j0 * cw + i0;
      const v = lerp(lerp(coarse[o], coarse[o + 1], fi), lerp(coarse[o + cw], coarse[o + cw + 1], fi), fj);
      const m = Math.min(Math.abs(coarse[o]), Math.abs(coarse[o + 1]), Math.abs(coarse[o + cw]), Math.abs(coarse[o + cw + 1]));
      SDF[j * SW + i] = m < 300 ? sdfExact(WB.x0 + i * CELL, WB.z0 + j * CELL) : v;
    }
  }
})();
export function sdf(x, z) {
  const fx = clamp((x - WB.x0) / CELL, 0, SW - 1.001), fz = clamp((z - WB.z0) / CELL, 0, SH - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * SW + i;
  return (SDF[o] * (1 - u) + SDF[o + 1] * u) * (1 - v) + (SDF[o + SW] * (1 - u) + SDF[o + SW + 1] * u) * v;
}

// ---------------------------------------------------------------- natural terrain
const HILLS = [
  [53.2645, -6.1135, 150, 480], [53.2688, -6.1065, 128, 330], // Killiney & Dalkey hills
  [53.1872, -6.0830, 240, 760], [53.1800, -6.0900, 200, 800], // Bray Head
  [53.3735, -6.0690, 168, 1050], [53.3800, -6.0880, 110, 420], // Howth Head
  [53.2460, -6.2330, 444, 1900], [53.2330, -6.2420, 530, 2100], [53.2210, -6.1560, 272, 620],
  [53.1760, -6.1170, 340, 720], [53.1543, -6.1495, 495, 820], [53.1650, -6.1700, 220, 1500], [53.1370, -6.2330, 720, 2500],
  [53.1790, -6.3300, 750, 3800], [53.2020, -6.2400, 540, 2300], [53.2330, -6.2950, 560, 2600],
  [53.4262, -6.2400, 52, 3900], [53.4100, -6.3000, 40, 4000],
  [53.3350, -6.3000, 18, 3000], [53.4055, -6.0640, 69, 260], [53.2712, -6.0845, 20, 130],
].map(([a, o, h, r]) => { const [x, z] = ll(a, o); return [x, z, h, r]; });

const [BSX, BSZ] = ll(53.325, -6.185), [BIX, BIZ] = ll(53.376, -6.150);
/** 0..1 how much of a drying tidal flat the sea bed is here (Sandymount strand, Bull Island). */
export function tidalFlat(x, z) {
  const a = Math.exp(-((x - BSX) ** 2 + (z - BSZ) ** 2) / (1700 * 1700));
  const b = Math.exp(-((x - BIX) ** 2 + (z - BIZ) ** 2) / (1500 * 1500));
  return clamp01((a + b) * 1.5);
}
export function baseHeight(x, z) {
  const d = sdf(x, z);
  if (d < 0) {
    const flat = tidalFlat(x, z);
    const deep = Math.max(-16, d * 0.07 - 0.15);
    const tidal = Math.max(-2.2, d * 0.0006 - 0.1 + (fbm2(x / 70, z / 130, 3) - 0.52) * 0.9);
    return lerp(deep, tidal, flat * smooth(0, 14, -d));
  }
  const land = smooth(0, 140, d);
  let h = 2.6 * smooth(0, 14, d) + Math.min(d * 0.006, 12) * land;
  h += (fbm2(x / 420, z / 420, 3) - 0.45) * 9 * land;
  let hill = 0;
  for (let i = 0; i < HILLS.length; i++) {
    const H = HILLS[i], dx = x - H[0], dz = z - H[1], r2 = (dx * dx + dz * dz) / (H[3] * H[3]);
    if (r2 < 6) hill = Math.max(hill, H[2] * Math.exp(-r2)) + Math.min(hill, H[2] * Math.exp(-r2)) * 0.25;
  }
  if (hill > 3) hill += (fbm2(x / 160, z / 160, 4) - 0.5) * Math.min(hill, 130) * 0.42;
  return h + Math.max(0, hill) * smooth(-5, 190, d);
}

// ---------------------------------------------------------------- nearest-track lookup
const NC = 50, NW = Math.ceil((WB.x1 - WB.x0) / NC), NH = Math.ceil((WB.z1 - WB.z0) / NC);
const NEAR = { H: new Int32Array(NW * NH).fill(-1), A: new Int32Array(NW * NH).fill(-1) };
(function buildNear() {
  for (const key of ['H', 'A']) {
    const P = PATHS[key], G = NEAR[key], D = new Float32Array(NW * NH).fill(1e9);
    const R = 20;
    for (let i = key === 'A' ? Math.floor(JN_S / DS) : 0; i < P.n; i += 6) {
      const cx = Math.floor((P.X[i] - WB.x0) / NC), cz = Math.floor((P.Z[i] - WB.z0) / NC);
      for (let b = Math.max(0, cz - R); b <= Math.min(NH - 1, cz + R); b++) {
        for (let a = Math.max(0, cx - R); a <= Math.min(NW - 1, cx + R); a++) {
          const dx = WB.x0 + (a + 0.5) * NC - P.X[i], dz = WB.z0 + (b + 0.5) * NC - P.Z[i], q = dx * dx + dz * dz, o = b * NW + a;
          if (q < D[o]) { D[o] = q; G[o] = i; }
        }
      }
    }
  }
})();
const _n = {};
function nearOn(P, G, x, z) {
  const a = Math.floor((x - WB.x0) / NC), b = Math.floor((z - WB.z0) / NC);
  if (a < 0 || b < 0 || a >= NW || b >= NH) return null;
  const i = G[b * NW + a];
  if (i < 0) return null;
  let s = i * DS;
  for (let k = 0; k < 4; k++) {
    P.frame(s, _n);
    s += (x - _n.x) * _n.tx + (z - _n.z) * _n.tz;
  }
  P.frame(s, _n);
  const d = (x - _n.x) * -_n.tz + (z - _n.z) * _n.tx;
  const along = (x - _n.x) * _n.tx + (z - _n.z) * _n.tz;
  return { path: P, s, d, dist: Math.hypot(d, along) };
}
/** Nearest railway location to a world point, or null if none within ~1 km. */
export function nearest(x, z) {
  const h = nearOn(PATHS.H, NEAR.H, x, z), a = nearOn(PATHS.A, NEAR.A, x, z);
  if (!h) return a && a.s >= JN_S ? a : null;
  if (!a || a.s < JN_S) return h;
  return a.dist < h.dist ? a : h;
}
export const DSTEP = DS;
