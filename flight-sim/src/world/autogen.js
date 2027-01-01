// Streams houses and trees around the camera, matched to the painted ground tiles.
import * as THREE from 'three';
import { classAt, heightAt, roadDist, riverDist, coastDist, TILE, L, WORLD } from './geo.js';
import { hash2 } from '../core/math.js';
import { BuildingBatch, treeMesh } from './buildings.js';
import { atmoUniforms } from './atmosphere.js';

const C = 512;
export const EXCLUDE = []; // {x,z,r} circles kept clear for landmarks
const excluded = (x, z) => { for (const e of EXCLUDE) { const dx = x - e.x, dz = z - e.z; if (dx * dx + dz * dz < e.r * e.r) return true; } return false; };

export class Autogen {
  constructor(scene, layers, q) {
    this.scene = scene; this.q = q; this.cells = new Map(); this.group = new THREE.Group(); scene.add(this.group); this.cand = null;
    this.bk = layers.map((l) => { const b = [0, 1, 2, 3].map(() => ({ t: [], b: [] })); const k = (x, y) => (y >= C ? 2 : 0) + (x >= C ? 1 : 0); for (const t of l.trees) b[k(t[0], t[1])].t.push(t); for (const h of l.blds) b[k(h[0], h[1])].b.push(h); return b; });
  }
  make(ci, cj, kind) { // ci,cj: cell indices in x / N
    const ox = ci * C, oN = cj * C; if (ox < WORLD.x0 || oN < WORLD.n0 || ox + C > WORLD.x1 || oN + C > WORLD.n1) return null; const tx = Math.floor(ox / TILE) * TILE, tN = Math.floor(oN / TILE) * TILE, qd = (oN - tN >= C ? 2 : 0) + (ox - tx >= C ? 1 : 0); const seen = new Set();
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= 6; i++) seen.add(classAt(ox + i * C / 6, oN + j * C / 6));
    const cx = ox + C / 2, cz = -(oN + C / 2);
    if (kind === 'b') { const bb = new BuildingBatch(); for (const l of seen) for (const h of this.bk[l][qd].b) { const x = tx + h[0], N = tN + h[1]; if (classAt(x, N) !== l || roadDist(x, N) < h[3] * .6 + 3 || riverDist(x, N) < h[3] * .6 + 4 || coastDist(x, N) < 30 || excluded(x, -N)) continue; const y = heightAt(x, -N); if (y < 1.2) continue; bb.add(x, y - .8, -N, h[2], h[4] + .8, h[3], h[5], h[6], h[7], h[8], h[6] < 2 ? h[3] * .36 : h[6] === 3 ? h[3] * .09 : 0); } return bb.count ? bb.mesh(cx, cz, true, true) : null; }
    const a = []; const dens = this.q.treeDensity; let n = 0; for (const l of seen) for (const t of this.bk[l][qd].t) { n++; if (hash2(n, l, 3) > dens) continue; const x = tx + t[0], N = tN + t[1]; if (classAt(x, N) !== l || roadDist(x, N) < 3 || riverDist(x, N) < 3 || coastDist(x, N) < 20 || excluded(x, -N)) continue; const y = heightAt(x, -N); if (y < 1.5 || y > 420) continue; a.push(x, y, -N, t[2], t[3], hash2(n, ci, cj)); } return a.length ? treeMesh(a, cx, cz, true) : null;
  }
  /** budgetMs 0 = make at most one cell, so flying never stalls on scenery */
  update(cam, budgetMs) {
    const t0 = performance.now(), ci = Math.floor(cam.x / C), cj = Math.floor(-cam.z / C), alt = Math.max(0, cam.y); const key = `${ci},${cj}`;
    const rB = this.q.buildingDist, rT = this.q.treeDist; atmoUniforms.uFade.value.set(cam.x, cam.z, rB - C * .8, rT - C * .8);
    if (key !== this.key) { this.key = key; this.cand = []; const R = Math.ceil(rB / C); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j) * C; if (d < rB) this.cand.push([d, ci + i, cj + j, 'b']); if (d < rT) this.cand.push([d * .8, ci + i, cj + j, 't']); } this.cand.sort((a, b) => a[0] - b[0]); this.pos = 0;
      for (const [k, m] of this.cells) { const [a, b, kd] = k.split('|'); if (Math.hypot(a - ci, b - cj) * C > (kd === 'b' ? rB : rT) + 1400) { if (m) { this.group.remove(m); m.geometry.dispose(); } this.cells.delete(k); } } }
    let made = 0; while (this.pos < this.cand.length && (budgetMs ? performance.now() - t0 < budgetMs : !made)) { const [, a, b, kd] = this.cand[this.pos++], k = `${a}|${b}|${kd}`; if (this.cells.has(k)) continue; const m = this.make(a, b, kd); this.cells.set(k, m); if (m) { this.group.add(m); made++; } }
    return this.cand.length - this.pos;
  }
}
