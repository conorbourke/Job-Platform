// Geography of the play area: real coastline, hills, towns, roads and rivers between Dublin and Belfast.
// Latitude is compressed between the two cities (so the sector takes ~8 minutes) while airports stay 1:1.
import { clamp, sat, lerp, smooth, noise2, fbm, ridged, segDist, catmull, rng, hash2 } from '../core/math.js';
import { AIRPORTS, finalizeAirport } from '../airport/data.js';
export { AIRPORTS };

const LAT0 = 53.4213, LON0 = -6.27, M = 111200, LONS = 39000;
const Z1 = 53.56, Z2 = 54.42, S1 = 0.7, S2 = 0.33;
const N1 = (Z1 - LAT0) * M * S1, N2 = N1 + (Z2 - Z1) * M * S2;
export function project(lat, lon) {
  const N = lat < Z1 ? (lat - LAT0) * M * S1 : lat < Z2 ? N1 + (lat - Z1) * M * S2 : N2 + (lat - Z2) * M * S1;
  return [(lon - LON0) * LONS, N];
}
const P = (pts) => pts.map(([a, b]) => project(a, b));

// Raster window (metres, x east / N north)
export const BX = -19200, BN = -27200, CELL = 64, W = 864, H = 1744;
export const WORLD = { x0: BX, x1: BX + W * CELL, n0: BN, n1: BN + H * CELL };

const COAST = [[52.90, -6.03], [53.02, -6.03], [53.145, -6.06], [53.19, -6.075], [53.205, -6.10], [53.255, -6.113], [53.268, -6.098], [53.28, -6.095], [53.295, -6.13], [53.303, -6.175], [53.318, -6.203], [53.334, -6.205],
  [53.3375, -6.185], [53.3390, -6.165], [53.3415, -6.165], [53.3425, -6.20], [53.3462, -6.225], [53.3480, -6.225], [53.3475, -6.195], [53.3530, -6.180], [53.3580, -6.195], [53.3625, -6.195], [53.366, -6.165], [53.383, -6.140], [53.388, -6.115], [53.377, -6.103],
  [53.363, -6.085], [53.360, -6.055], [53.375, -6.045], [53.388, -6.052], [53.390, -6.075], [53.389, -6.10], [53.395, -6.115], [53.41, -6.122], [53.432, -6.122], [53.446, -6.135], [53.453, -6.165], [53.457, -6.16], [53.460, -6.13], [53.482, -6.11], [53.495, -6.095], [53.505, -6.125], [53.512, -6.12], [53.522, -6.083],
  [53.55, -6.08], [53.582, -6.10], [53.60, -6.155], [53.64, -6.205], [53.68, -6.235], [53.718, -6.243], [53.724, -6.27], [53.729, -6.243], [53.795, -6.215], [53.85, -6.27], [53.89, -6.35], [53.97, -6.375], [54.005, -6.37], [54.01, -6.28], [53.975, -6.20], [53.985, -6.115], [54.025, -6.13], [54.045, -6.19], [54.085, -6.25], [54.10, -6.28],
  [54.108, -6.265], [54.098, -6.20], [54.065, -6.135], [54.035, -6.09], [54.015, -6.06], [54.055, -5.99], [54.11, -5.895], [54.16, -5.865], [54.205, -5.885], [54.245, -5.835], [54.235, -5.77], [54.22, -5.66], [54.26, -5.60], [54.32, -5.525], [54.355, -5.55], [54.385, -5.60], [54.43, -5.66], [54.47, -5.69], [54.53, -5.69], [54.578, -5.705],
  [54.575, -5.665], [54.52, -5.60], [54.44, -5.545], [54.39, -5.545], [54.345, -5.525], [54.325, -5.49], [54.38, -5.44], [54.44, -5.42], [54.54, -5.475], [54.645, -5.53], [54.675, -5.575], [54.667, -5.66], [54.676, -5.74], [54.65, -5.815], [54.633, -5.852], [54.618, -5.895], [54.608, -5.915], [54.6095, -5.9195],
  [54.622, -5.909], [54.645, -5.908], [54.665, -5.89], [54.69, -5.86], [54.71, -5.805], [54.752, -5.705], [54.77, -5.685], [54.83, -5.69], [54.86, -5.76], [54.90, -5.85], [55.05, -5.97], [55.3, -6.1]];
const ISLANDS = [
  [[53.370, -6.155], [53.380, -6.125], [53.386, -6.112], [53.3875, -6.118], [53.380, -6.138], [53.3715, -6.160]],   // Bull Island
  [[53.485, -6.025], [53.497, -6.03], [53.499, -6.01], [53.492, -5.998], [53.485, -6.005]],                          // Lambay
  [[53.403, -6.069], [53.408, -6.066], [53.406, -6.058], [53.402, -6.061]],                                          // Ireland's Eye
  [[53.585, -6.072], [53.589, -6.07], [53.588, -6.063], [53.585, -6.065]],
  [[54.49, -5.63], [54.505, -5.635], [54.50, -5.615]], [[54.45, -5.60], [54.465, -5.61], [54.46, -5.59]], [[54.53, -5.66], [54.54, -5.665], [54.537, -5.65]],
  [[54.682, -5.535], [54.695, -5.53], [54.69, -5.515]],
];
const LAKES = [[[54.745, -6.50], [54.748, -6.40], [54.725, -6.29], [54.70, -6.262], [54.665, -6.272], [54.62, -6.275], [54.57, -6.30], [54.52, -6.33], [54.495, -6.42], [54.50, -6.55], [54.56, -6.60], [54.63, -6.56], [54.70, -6.54]],
  [[53.165, -6.50], [53.19, -6.53], [53.15, -6.56], [53.10, -6.55], [53.12, -6.52]]];

export const RIVERS = [
  { name: 'Liffey', w: 46, pts: [[53.3468, -6.215], [53.3474, -6.24], [53.3472, -6.262], [53.3460, -6.28], [53.3468, -6.305], [53.352, -6.34], [53.358, -6.38], [53.355, -6.44], [53.35, -6.50], [53.31, -6.58], [53.25, -6.66], [53.2, -6.75]] },
  { name: 'Boyne', w: 60, pts: [[53.722, -6.25], [53.718, -6.32], [53.715, -6.36], [53.700, -6.43], [53.688, -6.475], [53.700, -6.54], [53.665, -6.62], [53.64, -6.75]] },
  { name: 'Lagan', w: 52, pts: [[54.6105, -5.9165], [54.602, -5.917], [54.593, -5.917], [54.582, -5.928], [54.566, -5.938], [54.548, -5.965], [54.53, -6.00], [54.512, -6.05], [54.48, -6.10], [54.46, -6.18], [54.43, -6.26]] },
  { name: 'Newry', w: 40, pts: [[54.103, -6.275], [54.14, -6.32], [54.178, -6.338], [54.24, -6.36], [54.33, -6.39], [54.41, -6.44], [54.50, -6.47]] },
  { name: 'Bann', w: 30, pts: [[54.20, -6.06], [54.27, -6.15], [54.34, -6.28], [54.41, -6.44]] },
  { name: 'Dodder', w: 14, pts: [[53.3435, -6.215], [53.325, -6.232], [53.305, -6.25], [53.29, -6.29], [53.27, -6.33], [53.23, -6.36]] },
  { name: 'Broadmeadow', w: 24, pts: [[53.455, -6.17], [53.465, -6.215], [53.478, -6.24], [53.49, -6.32]] },
];
export const ROADS = [
  { name: 'M1', w: 26, major: true, pts: [[53.362, -6.208], [53.385, -6.222], [53.397, -6.212], [53.421, -6.2035], [53.445, -6.2045], [53.475, -6.198], [53.53, -6.20], [53.60, -6.215], [53.66, -6.27], [53.700, -6.385], [53.718, -6.398], [53.76, -6.41], [53.85, -6.41], [53.95, -6.42], [54.02, -6.415], [54.09, -6.375], [54.155, -6.365], [54.20, -6.345], [54.28, -6.29], [54.345, -6.255], [54.41, -6.13], [54.455, -6.08], [54.495, -6.085], [54.535, -6.03], [54.565, -5.985], [54.589, -5.952], [54.5995, -5.945]] },
  { name: 'M50', w: 28, major: true, pts: [[53.397, -6.212], [53.4005, -6.25], [53.4025, -6.29], [53.394, -6.335], [53.377, -6.372], [53.35, -6.386], [53.318, -6.368], [53.288, -6.338], [53.272, -6.27], [53.262, -6.205], [53.24, -6.15], [53.20, -6.13], [53.14, -6.11], [53.0, -6.1]] },
  { name: 'M2', w: 24, major: true, pts: [[54.604, -5.935], [54.617, -5.925], [54.64, -5.921], [54.66, -5.925], [54.675, -5.96], [54.69, -6.05], [54.71, -6.17], [54.735, -6.23], [54.80, -6.30]] },
  { name: 'A2', w: 20, major: true, pts: [[54.599, -5.912], [54.605, -5.890], [54.6145, -5.858], [54.632, -5.832], [54.645, -5.80], [54.66, -5.74], [54.655, -5.67]] },
  { name: 'M3', w: 24, major: true, pts: [[53.394, -6.335], [53.43, -6.42], [53.50, -6.55], [53.56, -6.62]] },
  { name: 'N4', w: 24, major: true, pts: [[53.3475, -6.30], [53.352, -6.36], [53.357, -6.42], [53.37, -6.52], [53.38, -6.70]] },
  { name: 'N7', w: 24, major: true, pts: [[53.335, -6.31], [53.318, -6.368], [53.29, -6.43], [53.25, -6.55], [53.22, -6.70]] },
  { name: 'N11', w: 18, pts: [[53.335, -6.25], [53.31, -6.215], [53.28, -6.18], [53.24, -6.15]] },
  { name: 'R132', w: 12, pts: [[53.352, -6.26], [53.37, -6.255], [53.392, -6.245], [53.397, -6.212]] },
  { name: 'Airport Rd', w: 14, pts: [[53.421, -6.2035], [53.4225, -6.2135]] },
  { name: 'Swords Rd', w: 11, pts: [[53.445, -6.2045], [53.458, -6.218], [53.475, -6.22]] },
  { name: 'Malahide Rd', w: 11, pts: [[53.36, -6.235], [53.39, -6.19], [53.43, -6.165], [53.448, -6.155]] },
  { name: 'Howth Rd', w: 10, pts: [[53.362, -6.205], [53.378, -6.155], [53.387, -6.115], [53.387, -6.07]] },
  { name: 'Coast Rd', w: 10, pts: [[53.387, -6.118], [53.42, -6.128], [53.446, -6.15]] },
  { name: 'A26', w: 11, pts: [[54.71, -6.215], [54.672, -6.20], [54.62, -6.17], [54.56, -6.14], [54.515, -6.06]] },
  { name: 'A57', w: 11, pts: [[54.672, -6.20], [54.69, -6.12], [54.69, -6.05]] },
  { name: 'A24', w: 11, pts: [[54.595, -5.925], [54.55, -5.90], [54.48, -5.86], [54.38, -5.86], [54.28, -5.85], [54.21, -5.90]] },
  { name: 'A20', w: 11, pts: [[54.599, -5.912], [54.594, -5.85], [54.595, -5.75], [54.59, -5.695], [54.50, -5.56], [54.40, -5.54]] },
  { name: 'A2 Mourne', w: 9, pts: [[54.17, -6.34], [54.112, -6.25], [54.06, -6.11], [54.06, -6.00], [54.12, -5.91], [54.21, -5.895]] },
  { name: 'N52', w: 9, pts: [[53.72, -6.35], [53.80, -6.36], [53.90, -6.38], [54.0, -6.40], [54.03, -6.20]] },
  { name: 'N2', w: 11, pts: [[53.39, -6.305], [53.47, -6.38], [53.58, -6.47], [53.71, -6.54], [53.85, -6.54]] },
];

// Peaks: lat, lon, height m, radius m (game scale)
const PEAKS = [[53.178, -6.332, 757, 2600], [53.19, -6.39, 700, 2300], [53.235, -6.24, 520, 1500], [53.245, -6.265, 440, 1500], [53.135, -6.235, 715, 2300], [53.153, -6.15, 490, 900], [53.245, -6.33, 385, 1300], [53.10, -6.33, 800, 3200], [53.13, -6.42, 690, 2600], [53.374, -6.068, 165, 1050], [53.192, -6.085, 235, 650], [53.264, -6.112, 145, 520],
  [54.047, -6.225, 580, 1500], [54.08, -6.325, 500, 1700], [54.12, -6.44, 570, 1500], [54.09, -6.45, 300, 2200],
  [54.178, -5.925, 850, 1500], [54.192, -5.955, 760, 1100], [54.145, -5.965, 740, 1150], [54.18, -6.00, 735, 1200], [54.13, -6.075, 635, 1500], [54.157, -6.045, 670, 1200], [54.20, -6.03, 690, 1000], [54.34, -5.98, 525, 1900], [54.30, -6.06, 300, 1800],
  [54.612, -6.022, 470, 1500], [54.595, -6.02, 385, 1300], [54.650, -5.957, 360, 950], [54.635, -5.985, 330, 1200], [54.573, -6.06, 320, 1400], [54.555, -5.865, 175, 1800], [54.60, -5.775, 185, 1900], [54.676, -5.935, 225, 750], [54.74, -5.90, 290, 2800], [54.82, -5.95, 440, 3600], [54.88, -6.09, 430, 1500],
  [53.815, -6.47, 235, 2600], [53.58, -6.29, 165, 2600], [53.72, -6.545, 150, 900], [53.49, -6.016, 120, 420]];

export const TOWNS = [['Dublin', 53.338, -6.262, 6100, 5600, 1], ['Dun Laoghaire', 53.287, -6.145, 1900, 1700, .62], ['Tallaght', 53.288, -6.36, 2100, 1700, .6], ['Blanchardstown', 53.387, -6.385, 1700, 1300, .6], ['Swords', 53.462, -6.222, 1150, 1050, .62], ['Malahide', 53.447, -6.155, 950, 560, .55], ['Portmarnock', 53.423, -6.137, 560, 700, .5], ['Howth', 53.386, -6.072, 620, 360, .5], ['Sutton', 53.390, -6.125, 900, 420, .55], ['Donabate', 53.488, -6.145, 600, 420, .5], ['Rush', 53.523, -6.10, 650, 480, .5], ['Skerries', 53.578, -6.115, 620, 420, .52], ['Balbriggan', 53.61, -6.185, 800, 520, .6], ['Bray', 53.20, -6.115, 1000, 900, .6], ['Ashbourne', 53.512, -6.398, 700, 620, .5],
  ['Drogheda', 53.716, -6.355, 1400, 950, .74], ['Navan', 53.653, -6.685, 1000, 700, .6], ['Ardee', 53.858, -6.54, 420, 320, .5], ['Dundalk', 54.003, -6.405, 1350, 850, .7], ['Carlingford', 54.042, -6.19, 260, 200, .5], ['Newry', 54.176, -6.338, 1150, 850, .72], ['Warrenpoint', 54.103, -6.252, 480, 280, .55], ['Kilkeel', 54.063, -6.00, 480, 330, .52], ['Newcastle', 54.212, -5.893, 500, 420, .52], ['Downpatrick', 54.328, -5.715, 620, 440, .55], ['Banbridge', 54.348, -6.27, 800, 560, .6], ['Portadown', 54.425, -6.445, 1200, 800, .65], ['Lurgan', 54.462, -6.335, 1050, 800, .62], ['Ballynahinch', 54.402, -5.897, 430, 320, .5],
  ['Lisburn', 54.513, -6.045, 1500, 1200, .68], ['Belfast', 54.594, -5.932, 3300, 4000, 1], ['Newtownabbey', 54.668, -5.915, 1300, 1500, .6], ['Dundonald', 54.592, -5.80, 1100, 700, .55], ['Holywood', 54.638, -5.826, 560, 480, .55], ['Bangor', 54.655, -5.672, 1350, 800, .64], ['Newtownards', 54.592, -5.695, 850, 700, .62], ['Comber', 54.55, -5.745, 430, 360, .5], ['Carrickfergus', 54.717, -5.808, 1000, 620, .62], ['Antrim', 54.72, -6.205, 900, 820, .62], ['Crumlin', 54.622, -6.215, 380, 320, .5], ['Larne', 54.852, -5.82, 700, 650, .6], ['Ballymena', 54.863, -6.28, 1100, 900, .62], ['Saintfield', 54.46, -5.83, 330, 280, .45]]
  .map(([name, lat, lon, rx, rn, d]) => { const [x, N] = project(lat, lon); return { name, x, N, rx, rn, d }; });

for (const k in AIRPORTS) finalizeAirport(AIRPORTS[k], project);

export const DUB_C = project(53.3472, -6.2593);     // O'Connell Bridge
export const BEL_C = project(54.5965, -5.9301);     // Belfast City Hall

// Ground texture layer ids
export const L = { FIELD0: 0, FIELD1: 1, FIELD2: 2, FIELD3: 3, FOREST: 4, MOOR: 5, SUB0: 6, SUB1: 7, SUB2: 8, CITY0: 9, CITY1: 10, INDUSTRY: 11, PARK: 12, AIRFIELD: 13 };
export const LAYERS = 14;
export const TILE = 1024;

// ---- rasters ----------------------------------------------------------------
export const coast = new Float32Array(W * H);    // signed distance to shore, + inland
export const macro = new Float32Array(W * H);    // smoothed land height
export const cls = new Uint8Array(W * H);        // ground layer
export const urban = new Float32Array(W * H);

const NT = 256;
export const noiseTex = new Uint8Array(NT * NT * 4);
function bakeNoise() {
  const per = (x, y, f, s) => { // tileable value fbm
    let v = 0, a = 0.5, t = 0;
    for (let o = 0; o < 5; o++) { const fx = x * f / NT, fy = y * f / NT, xi = Math.floor(fx), yi = Math.floor(fy), u = fx - xi, w = fy - yi, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
      const h = (i, j) => hash2(((i % f) + f) % f, ((j % f) + f) % f, s + o);
      v += a * lerp(lerp(h(xi, yi), h(xi + 1, yi), su), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), su), sw); t += a; a *= 0.5; f *= 2; }
    return v / t; };
  for (let y = 0; y < NT; y++) for (let x = 0; x < NT; x++) { const i = (y * NT + x) * 4;
    noiseTex[i] = sat((per(x, y, 6, 1) - 0.5) * 1.9 + 0.5) * 255; noiseTex[i + 1] = sat((per(x, y, 6, 50) - 0.5) * 1.9 + 0.5) * 255;
    noiseTex[i + 2] = hash2(x, y, 99) * 255; noiseTex[i + 3] = sat((per(x, y, 24, 90) - 0.5) * 1.9 + 0.5) * 255; }
}
function sampleNoise(u, v, ch) { // bilinear, repeat — mirrors the GPU lookup
  u = (u - Math.floor(u)) * NT - 0.5; v = (v - Math.floor(v)) * NT - 0.5;
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, a = x0 & 255, b = (x0 + 1) & 255, c = y0 & 255, d = (y0 + 1) & 255;
  return lerp(lerp(noiseTex[(c * NT + a) * 4 + ch], noiseTex[(c * NT + b) * 4 + ch], fx), lerp(noiseTex[(d * NT + a) * 4 + ch], noiseTex[(d * NT + b) * 4 + ch], fx), fy) / 255;
}
export const WARP_SCALE = 1900, WARP_AMP = 190;
/** Ground layer at a world point, using the same warped lookup as the terrain shader. */
export function classAt(x, N) {
  const u = x / WARP_SCALE, v = N / WARP_SCALE;
  const wx = x + (sampleNoise(u, v, 0) - 0.5) * WARP_AMP, wN = N + (sampleNoise(u, v, 1) - 0.5) * WARP_AMP;
  const i = clamp(Math.floor((wx - BX) / CELL), 0, W - 1), j = clamp(Math.floor((wN - BN) / CELL), 0, H - 1);
  return cls[j * W + i];
}

function fillPoly(mask, poly, val) {
  let n0 = Infinity, n1 = -Infinity; for (const p of poly) { n0 = Math.min(n0, p[1]); n1 = Math.max(n1, p[1]); }
  for (let j = Math.max(0, Math.floor((n0 - BN) / CELL)); j <= Math.min(H - 1, Math.ceil((n1 - BN) / CELL)); j++) {
    const N = BN + (j + 0.5) * CELL, xs = [];
    for (let k = 0, l = poly.length - 1; k < poly.length; l = k++) { const a = poly[k], b = poly[l]; if ((a[1] > N) !== (b[1] > N)) xs.push(a[0] + (N - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - BX) / CELL - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - BX) / CELL - 0.5)); i++) mask[j * W + i] = val;
  }
}
function rough(poly, amp, seed) { // add natural wiggle to a polyline
  const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], k = fbm(a[0] / 700 + seed, a[1] / 700, 3) * amp, m = fbm(a[0] / 700 + 40 + seed, a[1] / 700, 3) * amp; out.push([a[0] + k, a[1] + m]); } return out;
}
const padW = (A, x, N, grow = 0) => { const [e, n] = A.toLocal(x, -N), p = A.pad; return Math.max(p[0] - grow - e, e - p[1] - grow, p[2] - grow - n, n - p[3] - grow); }; // <0 inside

let riverSegs = [], roadSegs = [];
export const coastLines = [];
export const riverLines = [], roadLines = [];

export function buildGeo() {
  bakeNoise();
  const main = rough(catmull(P(COAST), 7), 90, 3);
  const poly = [...main, [-90000, main[main.length - 1][1]], [-90000, main[0][1]]];
  const mask = new Uint8Array(W * H); fillPoly(mask, poly, 1);
  const rings = [main];
  for (const isl of ISLANDS) { const r = rough(catmull(P(isl), 6, true), 50, 9); r.push(r[0]); fillPoly(mask, r, 1); rings.push(r); }
  for (const lk of LAKES) { const r = rough(catmull(P(lk), 8, true), 160, 5); r.push(r[0]); fillPoly(mask, r, 0); rings.push(r); }
  coastLines.push(...rings);
  coast.fill(1e6);
  for (const r of rings) for (let k = 0; k + 1 < r.length; k++) { const [ax, ay] = r[k], [bx, by] = r[k + 1], R = 260;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - BX) / CELL)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + R - BX) / CELL)), j0 = Math.max(0, Math.floor((Math.min(ay, by) - R - BN) / CELL)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + R - BN) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = segDist(BX + (i + .5) * CELL, BN + (j + .5) * CELL, ax, ay, bx, by); if (d < coast[j * W + i]) coast[j * W + i] = d; } }
  // chamfer sweeps for the far field
  const D1 = CELL, D2 = CELL * Math.SQRT2;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const q = j * W + i; let d = coast[q]; if (i) d = Math.min(d, coast[q - 1] + D1); if (j) { d = Math.min(d, coast[q - W] + D1); if (i) d = Math.min(d, coast[q - W - 1] + D2); if (i < W - 1) d = Math.min(d, coast[q - W + 1] + D2); } coast[q] = d; }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const q = j * W + i; let d = coast[q]; if (i < W - 1) d = Math.min(d, coast[q + 1] + D1); if (j < H - 1) { d = Math.min(d, coast[q + W] + D1); if (i) d = Math.min(d, coast[q + W - 1] + D2); if (i < W - 1) d = Math.min(d, coast[q + W + 1] + D2); } coast[q] = d; }
  const AP = Object.values(AIRPORTS);
  const peaks = PEAKS.map(([a, b, h, r]) => { const [x, N] = project(a, b); return [x, N, h, r]; });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i, x = BX + (i + .5) * CELL, N = BN + (j + .5) * CELL; let d = mask[q] ? coast[q] : -coast[q];
    for (const A of AP) { if (Math.abs(x - A.x) < 3200 && Math.abs(N - A.N) < 3200) { const w = padW(A, x, N, 40); if (-w > d) d = -w; } }   // airports are always on land
    coast[q] = d;
    if (d < -600) { macro[q] = 0; continue; }
    const far = sat(d / 5000);
    let base = 9 + 46 * (1 - Math.exp(-Math.max(d, 0) / 2600)) + 26 * (fbm(x / 5200, N / 5200, 3) + 0.25) * far + 14 * fbm(x / 1300 + 7, N / 1300, 2) * sat(d / 900);
    let mt = 0; const wx = x + fbm(x / 2300 + 3, N / 2300, 4) * 1900, wN = N + fbm(x / 2300, N / 2300 + 9, 4) * 1900;
    for (let k = 0; k < peaks.length; k++) { const p = peaks[k], dx = wx - p[0], dN = wN - p[1], r2 = (dx * dx + dN * dN) / (p[3] * p[3]); if (r2 < 9) { const g = Math.exp(-r2 * 1.35) * 0.72 + Math.exp(-r2 * 7) * 0.28; mt += (p[2] * g) ** 2; } }
    mt = Math.sqrt(mt);
    if (mt > 25) { const rg = ridged(x / 1500, N / 1500, 4); mt *= 0.74 + 0.46 * rg * (0.72 + 0.28 * ridged(x / 640 + 5, N / 640, 3)); }
    macro[q] = base + mt;
  }
  // urban density
  for (const t of TOWNS) { const R = 1.35;
    const i0 = Math.max(0, Math.floor((t.x - t.rx * R - BX) / CELL)), i1 = Math.min(W - 1, Math.ceil((t.x + t.rx * R - BX) / CELL)), j0 = Math.max(0, Math.floor((t.N - t.rn * R - BN) / CELL)), j1 = Math.min(H - 1, Math.ceil((t.N + t.rn * R - BN) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = BX + (i + .5) * CELL, N = BN + (j + .5) * CELL, r = Math.hypot((x - t.x) / t.rx, (N - t.N) / t.rn); const u = t.d * (1.08 - r) + fbm(x / 900, N / 900, 3) * 0.28 * (r > 0.25 ? 1 : r * 4); const q = j * W + i; if (u > urban[q]) urban[q] = u; } }
  // polylines
  const mk = (r, sub) => catmull(P(r.pts), sub);
  for (const r of RIVERS) { const l = mk(r, 8); riverLines.push({ ...r, line: l }); }
  for (const r of ROADS) { const l = mk(r, 10); roadLines.push({ ...r, line: l }); }
  const segs = (lines) => lines.flatMap((r) => r.line.slice(1).map((b, i) => [r.line[i][0], r.line[i][1], b[0], b[1], r.w / 2, r]));
  riverSegs = gridIndex(segs(riverLines), 400); roadSegs = gridIndex(segs(roadLines), 400);
  // classes
  const portD = project(53.3505, -6.198), portB = project(54.617, -5.912), park = project(53.3585, -6.33), stPk = project(53.3382, -6.2591), h1 = project(54.603, -5.902);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i, x = BX + (i + .5) * CELL, N = BN + (j + .5) * CELL, h = macro[q], u = urban[q], near = (p, r) => Math.hypot(x - p[0], N - p[1]) < r;
    let c; const a = fbm(x / 2300 + 31, N / 2300, 3), f = fbm(x / 1500 - 12, N / 1500 + 5, 3);
    if (h > 235 + f * 110) c = f > 0.12 && h < 420 ? L.FOREST : L.MOOR;
    else if (u > 0.80 || (u > 0.60 && Math.hypot(x - DUB_C[0], N - DUB_C[1]) < 1900) || (u > 0.60 && Math.hypot(x - BEL_C[0], N - BEL_C[1]) < 1200)) c = hash2(Math.floor(x / 1024), Math.floor(N / 1024), 4) > 0.5 ? L.CITY0 : L.CITY1;
    else if (u > 0.16) c = f > 0.34 ? L.PARK : a > 0.38 && u < 0.5 ? L.INDUSTRY : [L.SUB0, L.SUB1, L.SUB2][Math.floor(hash2(Math.floor((x + a * 900) / 1400), Math.floor((N + f * 900) / 1400), 7) * 3)];
    else if (f > 0.44) c = L.FOREST;
    else c = Math.floor(hash2(Math.floor((x + a * 1500) / 1700), Math.floor((N + f * 1500) / 1700), 3) * 4);
    if (near(portD, 950) || near(portB, 900) || near(h1, 420)) c = L.INDUSTRY;
    if (Math.hypot((x - park[0]) / 1250, (N - park[1]) / 800) < 1) c = L.PARK;
    if (near(stPk, 150)) c = L.PARK;
    for (const A of AP) if (Math.abs(x - A.x) < 3200 && Math.abs(N - A.N) < 3200 && padW(A, x, N, 60) < 0) c = L.AIRFIELD;
    cls[q] = c;
  }
}
function gridIndex(segs, cell) { const g = new Map(), R = 140; for (const s of segs) { const i0 = Math.floor((Math.min(s[0], s[2]) - R) / cell), i1 = Math.floor((Math.max(s[0], s[2]) + R) / cell), j0 = Math.floor((Math.min(s[1], s[3]) - R) / cell), j1 = Math.floor((Math.max(s[1], s[3]) + R) / cell); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * 100003 + j; let a = g.get(k); if (!a) g.set(k, a = []); a.push(s); } } return { g, cell }; }
function edgeDist(ix, x, N) { const a = ix.g.get(Math.floor(x / ix.cell) * 100003 + Math.floor(N / ix.cell)); if (!a) return 999; let d = 999; for (const s of a) { const v = segDist(x, N, s[0], s[1], s[2], s[3]) - s[4]; if (v < d) d = v; } return d; }
export const riverDist = (x, N) => edgeDist(riverSegs, x, N);   // distance to bank (<0 in water)
export const roadDist = (x, N) => edgeDist(roadSegs, x, N);     // distance to kerb

/** RGBA field for the terrain shader. R: signed motorway centreline distance, A: unsigned, G: river edge, B: minor road edge. */
export function bakeLinesTexture(res = 24) {
  const w = Math.ceil(W * CELL / res), h = Math.ceil(H * CELL / res), data = new Uint8Array(w * h * 4).fill(255), R = 90;
  const stamp = (lines, ch, enc) => { for (const r of lines) for (let k = 0; k + 1 < r.line.length; k++) { const [ax, ay] = r.line[k], [bx, by] = r.line[k + 1];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - BX) / res)), i1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx) + R - BX) / res)), j0 = Math.max(0, Math.floor((Math.min(ay, by) - R - BN) / res)), j1 = Math.min(h - 1, Math.ceil((Math.max(ay, by) + R - BN) / res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const v = enc(segDist(BX + (i + .5) * res, BN + (j + .5) * res, ax, ay, bx, by), r), q = (j * w + i) * 4 + ch; if (v < data[q]) data[q] = v; } } };
  // r: signed distance to a motorway, b: signed distance to any other road (signed, so a thin centre line survives interpolation), a: unsigned distance to the nearest road of either kind
  const any = new Float32Array(w * h).fill(1e9); for (const major of [true, false]) { const ch = major ? 0 : 2, best = new Float32Array(w * h).fill(1e9); for (const r of roadLines) { if (!!r.major !== major) continue; for (let k = 0; k + 1 < r.line.length; k++) { const [ax, ay] = r.line[k], [bx, by] = r.line[k + 1], i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - BX) / res)), i1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx) + R - BX) / res)), j0 = Math.max(0, Math.floor((Math.min(ay, by) - R - BN) / res)), j1 = Math.min(h - 1, Math.ceil((Math.max(ay, by) + R - BN) / res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = BX + (i + .5) * res, y = BN + (j + .5) * res, d = segDist(x, y, ax, ay, bx, by), o = j * w + i; if (d >= best[o]) continue; best[o] = d; const s = (bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0 ? -1 : 1; data[o * 4 + ch] = clamp(Math.round(128 + s * d * 3), 0, 255); if (d < any[o]) { any[o] = d; data[o * 4 + 3] = clamp(Math.round(d * 3), 0, 255); } } } } }
  stamp(riverLines, 1, (d, r) => clamp((d - r.w / 2) * 2 + 80, 0, 255));
  return { data, w, h };
}

const bw = (t) => { const s = 1 - t; return [s * s * s / 6, (4 - 6 * t * t + 3 * t * t * t) / 6, (4 - 6 * s * s + 3 * s * s * s) / 6, t * t * t / 6]; };
function cubic(arr, x, N) {
  const u = clamp((x - BX) / CELL - 0.5, 1, W - 3.001), v = clamp((N - BN) / CELL - 0.5, 1, H - 3.001), i = Math.floor(u), j = Math.floor(v), a = bw(u - i), b = bw(v - j); let s = 0;
  for (let n = 0; n < 4; n++) { const o = (j + n - 1) * W + i - 1; s += b[n] * (a[0] * arr[o] + a[1] * arr[o + 1] + a[2] * arr[o + 2] + a[3] * arr[o + 3]); } return s;
}
function bilin(arr, x, N) { const u = clamp((x - BX) / CELL - 0.5, 0, W - 1.001), v = clamp((N - BN) / CELL - 0.5, 0, H - 1.001), i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, o = j * W + i; return lerp(lerp(arr[o], arr[o + 1], fx), lerp(arr[o + W], arr[o + W + 1], fx), fy); }
export const coastDist = (x, N) => bilin(coast, x, N);
export const urbanAt = (x, N) => bilin(urban, x, N);

/** Terrain height (m) at world x, z. Negative = sea bed. */
export function heightAt(x, z) {
  const N = -z; let d = bilin(coast, x, N);
  if (d < -700) return -14;
  d += noise2(x / 130, N / 130) * 16 * sat(Math.abs(d) / 30);
  let w = 0, elev = 0;
  for (const k in AIRPORTS) { const A = AIRPORTS[k]; if (Math.abs(x - A.x) < 4200 && Math.abs(N - A.N) < 4200) { const p = padW(A, x, N); const reach = A.elev < 20 ? 60 : 700; if (p < reach) { w = 1 - smooth(0, reach, p); elev = A.elev; } } }
  if (w >= 1) return elev;
  let h;
  if (d <= 0) h = Math.max(-14, d * 0.045 - 0.25);
  else {
    const m = cubic(macro, x, N), amp = 1.2 + Math.max(0, m - 60) * 0.075;
    let land = m + fbm(x / 420, N / 420, 4) * amp * 1.6 + (m > 180 ? (ridged(x / 410, N / 410, 3) - 0.5) * amp * 0.62 : 0);
    const steep = smooth(70, 260, m), reach = lerp(620, 170, steep);
    h = 0.15 + Math.min(d, 46) * 0.045 + land * smooth(18, reach, d);
  }
  if (h > 0.5) { const r = riverDist(x, N); if (r < 60) h -= 2.2 * (1 - smooth(-4, 60, r)); if (h < 0.4) h = 0.4; }
  return w > 0 ? lerp(h, elev, w) : h;
}
export const groundAt = (x, z) => Math.max(0, heightAt(x, z));
