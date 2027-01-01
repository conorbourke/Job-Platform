// Animated pedestrians: one skinned-in-shader body, thousands of looks, and the platform crowd logic that makes them wait, board and alight.
import * as THREE from 'three';
import { M, U, enhance } from './materials.js';
import { Rng, clamp, lerp, damp } from './util.js';
import { PATHS } from './geo.js';
import { PLAT_HALF } from './terrain.js';
import { FLOOR, SEATS } from './train.js';

const PLAT_H = 1.0;
const SKIN = [0xe8bd9e, 0xf0c9ad, 0xdba888, 0xc68a63, 0x8a5a3c, 0x5c3a28, 0xf3d3bb], HAIR = [0x2a1c12, 0x4a2f1b, 0x6d4526, 0x1a1513, 0xa56a33, 0xc99b55, 0x8d8a86, 0x8a4526, 0x3a2a20], TOP = [0x26323f, 0x1c1f24, 0x4b5a3c, 0x7c2b2f, 0x2f5d86, 0xb9b2a4, 0x3e3a52, 0x8f8a80, 0xc98f2c, 0x24584f, 0x94423a, 0xdad6cc, 0x555b61, 0x1e3a5c, 0xd46a3a, 0x6c3f63], BOT = [0x1f2733, 0x2b3038, 0x3b4a63, 0x17181b, 0x6b604f, 0x4d5257, 0x2c3e58, 0x8a7f6a];
const lin = (h) => [16, 8, 0].map((s) => Math.pow(((h >> s) & 255) / 255, 2.2));

function bodyGeometry(seg) {
  const P = [], N = [], A = [], I = [];
  const tube = (part, slot, opt, rings, { cap = true, shade = 1 } = {}) => { // ring: [cx,cy,cz,rx,rz]
    const b0 = P.length / 3; rings.forEach((r, k) => { const p = rings[Math.max(0, k - 1)], q = rings[Math.min(rings.length - 1, k + 1)], dy = q[1] - p[1] || 1e-3, sl = -((q[3] + q[4]) - (p[3] + p[4])) / 2 / dy; for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.28318, c = Math.cos(a), s = Math.sin(a); P.push(r[0] + c * r[3], r[1], r[2] + s * r[4]); const nx = c / r[3], nz = s / r[4], l = Math.hypot(nx, nz), ny = sl * Math.sign(dy) * (dy > 0 ? 1 : -1), l2 = Math.hypot(1, ny); N.push(nx / l / l2, ny / l2, nz / l / l2); A.push(part, slot, opt, (r[5] ?? 1) * shade); } });
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) { const a = b0 + k * (seg + 1) + i, b = a + seg + 1; const up = rings[k + 1][1] >= rings[k][1]; if (up) I.push(a, b, a + 1, a + 1, b, b + 1); else I.push(a, a + 1, b, a + 1, b + 1, b); }
    if (cap) for (const [k, ny] of [[0, -1], [rings.length - 1, 1]]) { const r = rings[k], flip = rings[rings.length - 1][1] >= rings[0][1] ? 1 : -1, c0 = P.length / 3; P.push(r[0], r[1], r[2]); N.push(0, ny * flip, 0); A.push(part, slot, opt, (r[5] ?? 1) * shade); for (let i = 0; i < seg; i++) { const a = b0 + k * (seg + 1) + i; (ny * flip > 0) ? I.push(c0, a + 1, a) : I.push(c0, a, a + 1); } }
  };
  const box = (part, slot, opt, x0, y0, z0, x1, y1, z1, sh = 1) => { const F = [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]]]; for (const f of F) { const b = P.length / 3; for (let i = 0; i < 4; i++) { P.push(...f[i]); N.push(...f[4]); A.push(part, slot, opt, sh); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); } };
  // 0 torso, 1 head, 2/4 thighs, 3/5 shins, 6/8 upper arms, 7/9 forearms. slots: 0 skin 1 top 2 bottom 3 hair 4 shoe 5 accent
  tube(0, 1, 0, [[0, 0.86, 0, 0.1, 0.15, 0.75], [0, 0.93, 0, 0.122, 0.178, 0.85], [0.004, 1.05, 0, 0.115, 0.165], [0.008, 1.2, 0, 0.126, 0.18], [0.004, 1.34, 0, 0.13, 0.198], [-0.004, 1.42, 0, 0.112, 0.19], [-0.01, 1.475, 0, 0.082, 0.13], [-0.008, 1.5, 0, 0.06, 0.07]]);
  tube(0, 5, 0, [[-0.006, 1.475, 0, 0.07, 0.075], [0, 1.53, 0, 0.066, 0.07]], { shade: 0.9 }); // collar / scarf
  tube(0, 1, 3, [[-0.006, 0.52, 0, 0.16, 0.2, 0.7], [0, 0.72, 0, 0.145, 0.195, 0.85], [0.002, 0.95, 0, 0.13, 0.185]], { cap: false }); // long coat skirt
  tube(1, 0, 0, [[0.0, 1.49, 0, 0.048, 0.05, 0.8], [0.008, 1.55, 0, 0.05, 0.052, 0.8], [0.02, 1.575, 0, 0.07, 0.058, 0.92], [0.018, 1.62, 0, 0.088, 0.07], [0.012, 1.67, 0, 0.095, 0.076], [0.008, 1.72, 0, 0.092, 0.075], [0, 1.765, 0, 0.07, 0.06], [-0.004, 1.785, 0, 0.03, 0.03]]);
  tube(1, 0, 0, [[0.108, 1.625, 0, 0.012, 0.014], [0.114, 1.645, 0, 0.012, 0.011], [0.1, 1.675, 0, 0.008, 0.008]], { cap: true });
  tube(1, 3, 0, [[-0.026, 1.63, 0, 0.078, 0.079, 0.7], [-0.022, 1.68, 0, 0.094, 0.086, 0.9], [-0.014, 1.73, 0, 0.102, 0.088], [-0.01, 1.775, 0, 0.088, 0.075, 1.1], [-0.008, 1.805, 0, 0.045, 0.04, 1.15]]);
  tube(1, 3, 1, [[-0.075, 1.4, 0, 0.035, 0.075, 0.7], [-0.065, 1.52, 0, 0.05, 0.088, 0.85], [-0.045, 1.64, 0, 0.075, 0.092], [-0.02, 1.74, 0, 0.098, 0.094, 1.05]]); // long hair
  tube(1, 5, 6, [[-0.006, 1.69, 0, 0.108, 0.092], [-0.008, 1.75, 0, 0.108, 0.092], [-0.01, 1.805, 0, 0.08, 0.07], [-0.012, 1.83, 0, 0.03, 0.03]]); // beanie
  for (const [k, z] of [[2, -0.09], [4, 0.09]]) { tube(k, 2, 0, [[0.0, 0.47, z, 0.056, 0.056], [0.004, 0.62, z, 0.07, 0.068], [0.002, 0.8, z * 0.95, 0.086, 0.082], [0, 0.94, z * 0.9, 0.092, 0.084, 0.85]]); tube(k + 1, 2, 0, [[-0.004, 0.08, z, 0.045, 0.045, 0.8], [-0.012, 0.28, z, 0.055, 0.053], [0, 0.49, z, 0.057, 0.056]]); tube(k + 1, 4, 0, [[0.035, 0.0, z, 0.125, 0.045], [0.035, 0.035, z, 0.122, 0.046], [0.012, 0.075, z, 0.085, 0.043], [-0.01, 0.12, z, 0.05, 0.045]]); }
  for (const [k, z] of [[6, -0.215], [8, 0.215]]) { tube(k, 1, 0, [[0, 1.12, z * 1.06, 0.043, 0.042], [0, 1.28, z * 1.03, 0.052, 0.048], [0, 1.4, z * 0.97, 0.062, 0.056], [0, 1.45, z * 0.86, 0.045, 0.045]]); tube(k + 1, 1, 0, [[0.0, 0.9, z * 1.08, 0.034, 0.033], [0, 1.02, z * 1.07, 0.04, 0.038], [0, 1.14, z * 1.06, 0.044, 0.042]]); tube(k + 1, 0, 0, [[0.006, 0.8, z * 1.08, 0.022, 0.014], [0.008, 0.85, z * 1.08, 0.038, 0.02], [0, 0.91, z * 1.08, 0.028, 0.026]]); }
  box(0, 5, 2, -0.3, 1.0, -0.15, -0.11, 1.42, 0.15); box(0, 5, 2, -0.33, 1.02, -0.11, -0.3, 1.24, 0.11, 0.8); for (const z of [-0.11, 0.11]) box(0, 5, 2, -0.1, 1.38, z - 0.02, 0.1, 1.46, z + 0.02, 0.8);
  box(9, 5, 5, -0.13, 0.46, 0.2, 0.13, 0.76, 0.28); box(9, 5, 5, -0.05, 0.75, 0.235, 0.05, 0.83, 0.245, 0.7); // shopper / handbag
  box(9, 4, 4, 0.02, 0.77, 0.2, 0.1, 0.8, 0.265, 2.2); // phone
  tube(9, 4, 7, [[0.0, 0.8, 0.232, 0.008, 0.008], [0.0, 0.84, 0.232, 0.008, 0.008]], { cap: false });
  // umbrella (upright, attached to the torso frame so that it stays level)
  box(0, 4, 7, 0.2, 1.2, 0.2, 0.212, 2.16, 0.212); tube(0, 5, 7, [[0.16, 1.93, 0.14, 0.58, 0.58, 0.75], [0.16, 2.02, 0.14, 0.47, 0.47, 0.9], [0.16, 2.12, 0.14, 0.26, 0.26], [0.16, 2.17, 0.14, 0.02, 0.02, 1.1]], { cap: false });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aP', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I); return g;
}
const SKIN_GLSL = /* glsl */ `
attribute vec4 aP; attribute vec4 iPos; attribute vec4 iAnim; attribute vec4 iTop; attribute vec4 iBot; attribute vec4 iSk; attribute vec4 iAcc; varying vec3 vPC; varying vec4 vHd; uniform float uTime;
vec3 rz( vec3 p, vec3 o, float a ){ float c = cos( a ), s = sin( a ); p -= o; return vec3( p.x * c - p.y * s, p.x * s + p.y * c, p.z ) + o; }
vec3 rx( vec3 p, vec3 o, float a ){ float c = cos( a ), s = sin( a ); p -= o; return vec3( p.x, p.y * c - p.z * s, p.y * s + p.z * c ) + o; }
void person( inout vec3 p, inout vec3 n ){
  vHd = vec4( position.zy, position.x, aP.x > .5 && aP.x < 1.5 && aP.y < .5 ? 1. : 0. ); float pt = aP.x, W = iAnim.x, ph = iAnim.y, sit = iAnim.z, opt = iTop.w; vec3 Z = vec3( 0. );
  if ( aP.z > .5 && mod( floor( opt / exp2( aP.z ) ), 2. ) < .5 ) p = vec3( 0., .9, 0. );
  float id = uTime * .7 + ph * 9.; float phone = mod( floor( opt / 16. ), 2. ), umb = mod( floor( opt / 128. ), 2. );
  if ( pt > 1.5 && pt < 5.5 ) { float sd = pt < 3.5 ? 1. : -1.; float s = sin( ph ) * sd, c = cos( ph ) * sd; float th = mix( s * .48 * W, 1.45, sit ); float kn = mix( -( .12 + .85 * max( 0., c ) ) * W, -1.5, sit ); vec3 hp = vec3( 0., .9, -.09 * sd ), kp = vec3( 0., .49, -.09 * sd );
    if ( mod( pt, 2. ) > .5 ) { p = rz( p, kp, kn ); n = rz( n, Z, kn ); } p = rz( p, hp, th ); n = rz( n, Z, th ); }
  if ( pt > 5.5 ) { float sd = pt < 7.5 ? 1. : -1.; float s = -sin( ph ) * sd; float right = step( 7.5, pt ); float a = mix( s * .42 * W + sin( id ) * .03, .45, sit ), e = mix( .25 + .25 * W, 1., sit ); a = mix( a, .5, phone * right ); e = mix( e, 1.75, phone * right ); a = mix( a, .35, umb * right ); e = mix( e, 1.5, umb * right ); vec3 sp = vec3( 0., 1.42, -.2 * sd ), ep = vec3( 0., 1.13, -.225 * sd );
    if ( mod( pt, 2. ) > .5 ) { p = rz( p, ep, e ); n = rz( n, Z, e ); } p = rx( p, sp, .07 * sd ); p = rz( p, sp, a ); n = rz( n, Z, a ); }
  if ( pt > .5 && pt < 1.5 ) { vec3 nk = vec3( 0., 1.5, 0. ); float ya = iAnim.w; p -= nk; float c = cos( ya ), s = sin( ya ); p = vec3( p.x * c + p.z * s, p.y, -p.x * s + p.z * c ); n = vec3( n.x * c + n.z * s, n.y, -n.x * s + n.z * c ); p += nk; p = rz( p, nk, -.32 * phone ); n = rz( n, Z, -.32 * phone ); }
  if ( pt < 1.5 || pt > 5.5 ) { float lean = -.05 * W + .012 * sin( id ); p = rz( p, vec3( 0., .9, 0. ), lean ); }
  p.y += abs( cos( ph ) ) * .03 * W - .43 * sit; p.z += sin( id * .6 ) * .012 * ( 1. - W ); p *= iBot.w; float c = cos( iPos.w ), s = sin( iPos.w ); p = vec3( p.x * c - p.z * s, p.y, p.x * s + p.z * c ) + iPos.xyz; n = vec3( n.x * c - n.z * s, n.y, n.x * s + n.z * c );
  vPC = ( aP.y < .5 ? iSk.rgb : aP.y < 1.5 ? iTop.rgb : aP.y < 2.5 ? iBot.rgb : aP.y < 3.5 ? vec3( iSk.w, iAcc.w, .85 * iAcc.w * iAcc.w / max( iSk.w, .001 ) ) : aP.y < 4.5 ? vec3( .014, .013, .013 ) : iAcc.rgb ) * aP.w;
}`;
const CAP = 520;
export class People {
  constructor(scene) {
    const patch = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SKIN_GLSL).replace('#include <beginnormal_vertex>', 'vec3 pp = position; vec3 objectNormal = normal; person( pp, objectNormal );').replace('#include <begin_vertex>', 'vec3 transformed = pp;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPC; varying vec4 vHd;').replace('#include <map_fragment>', `diffuseColor.rgb = vPC; if ( vHd.w > .9 && vHd.z > .04 ) { vec2 h = vec2( abs( vHd.x ), vHd.y ); float eye = smoothstep( 1.1, .8, length( ( h - vec2( .03, 1.681 ) ) / vec2( .0135, .0068 ) ) ); float pup = smoothstep( .0062, .0048, length( h - vec2( .029, 1.681 ) ) ); float brow = smoothstep( .0042, .0026, abs( h.y - 1.699 + ( h.x - .03 ) * ( h.x - .03 ) * 9. ) ) * step( .014, h.x ) * step( h.x, .047 ); float lip = smoothstep( .0052, .0032, abs( h.y - 1.603 ) ) * smoothstep( .026, .02, h.x ); float cheek = smoothstep( .05, .0, length( h - vec2( .045, 1.635 ) ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .72 ), eye ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .02, .014, .01 ), max( pup, brow * .75 ) ); diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( .75, .42, .4 ), lip * .8 ); diffuseColor.rgb *= mix( vec3( 1. ), vec3( 1.06, .86, .82 ), cheek * .6 ); }`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uLampCol * uNight * .16;'); };
    const mat = enhance(new THREE.MeshStandardMaterial({ roughness: 0.86 }), (sh) => { patch(sh); }, 'people');
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.onBeforeCompile = (sh) => { sh.uniforms.uTime = U.uTime; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SKIN_GLSL).replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 dn = vec3( 0., 1., 0. ); person( transformed, dn );'); }; dm.customProgramCacheKey = () => 'peopledepth';
    this.root = new THREE.Group(); scene.add(this.root);
    this.lod = [bodyGeometry(14), bodyGeometry(6)].map((g) => { const at = {}; for (const k of ['iPos', 'iAnim', 'iTop', 'iBot', 'iSk', 'iAcc']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); at[k] = a; } g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.customDepthMaterial = dm; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.root.add(m); return { g, at, m, n: 0 }; });
  }
  static look(R) {
    const fem = R.chance(0.5), top = lin(R.pick(TOP)), h = lin(R.pick(HAIR)), acc = lin(R.pick(TOP)); let opt = 0; if (fem && R.chance(0.72)) opt |= 2; if (R.chance(0.26)) opt |= 4; if (R.chance(0.26)) opt |= 8; if (R.chance(0.2)) opt |= 16; else if (R.chance(0.24)) opt |= 32; if (R.chance(0.13)) opt |= 64;
    return { top, bot: lin(R.pick(BOT)), skin: lin(R.pick(SKIN)), hair: h, acc, opt, sc: (fem ? 0.945 : 1.01) * R.range(0.95, 1.06) * (R.chance(0.07) ? 0.72 : 1), umb: R.chance(0.6) };
  }
  begin(cam) { this.cam = cam; this.o = [Math.round(cam.x), Math.round(cam.y), Math.round(cam.z)]; this.root.position.set(...this.o); for (const l of this.lod) l.n = 0; }
  draw(x, y, z, yaw, L, walk = 0, phase = 0, sit = 0, head = 0, outdoors = false) {
    const c = this.cam, d2 = (x - c.x) ** 2 + (z - c.z) ** 2; if (d2 > 90000) return; const l = this.lod[d2 < 1600 ? 0 : 1]; if (l.n >= CAP) return; const i = l.n++ * 4, { iPos, iAnim, iTop, iBot, iSk, iAcc } = l.at, o = this.o; let opt = L.opt; if (outdoors && L.umb && U.uRain.value > 0.15) opt = (opt & ~(4 | 16 | 32)) | 128;
    iPos.array[i] = x - o[0]; iPos.array[i + 1] = y - o[1]; iPos.array[i + 2] = z - o[2]; iPos.array[i + 3] = yaw; iAnim.array[i] = walk; iAnim.array[i + 1] = phase; iAnim.array[i + 2] = sit; iAnim.array[i + 3] = head;
    iTop.array.set(L.top, i); iTop.array[i + 3] = opt; iBot.array.set(L.bot, i); iBot.array[i + 3] = L.sc; iSk.array.set(L.skin, i); iSk.array[i + 3] = L.hair[0]; iAcc.array.set(L.acc, i); iAcc.array[i + 3] = L.hair[1];
  }
  end() { for (const l of this.lod) { l.g.instanceCount = l.n; l.m.visible = l.n > 0; if (l.n) for (const k in l.at) { const a = l.at[k]; a.clearUpdateRanges(); a.addUpdateRange(0, l.n * 4); a.needsUpdate = true; } } this.root.updateMatrixWorld(); }
}

/** One platform face. side = -1 (northbound, left of the line) or +1. */
export class Platform {
  constructor(st, side) { this.st = st; this.P = st.path; this.side = side; this.folk = []; this.R = new Rng(st.index * 91 + side * 7 + 500); this.train = null; this.exits = st.exits || [-14, 30]; this.benches = []; for (let b = -52; b <= 52; b += 26) this.benches.push(b + 6); this.seeded = false; }
  spot() { const R = this.R, e = R.pick(this.exits); return [clamp(e + (R.next() + R.next() - 1) * 48, -PLAT_HALF + 9, PLAT_HALF - 9), R.range(4.75, 6.5)]; }
  add(mode, ds, d, o = {}) { const p = { L: People.look(this.R), mode, ds, d, yaw: this.R.range(0, 6.28), ph: this.R.range(0, 6.28), w: 0, path: [], sp: this.R.range(1.15, 1.6), head: 0, ht: this.R.range(0, 4), ...o }; this.folk.push(p); return p; }
  waiting() { let n = 0; for (const p of this.folk) if (p.mode === 'wait' || p.mode === 'arrive') n++; return n; }
  seed(n) { if (this.seeded) return; this.seeded = true; for (let i = 0; i < n; i++) this.newWaiter(true); }
  newWaiter(now) { const R = this.R; let [ds, d] = this.spot(), sit = false; if (R.chance(0.16)) { const b = R.pick(this.benches) + R.pick([-0.6, 0, 0.6]); if (!this.folk.some((p) => p.sit && Math.abs(p.gs - b) < 0.3)) { ds = b; d = 7.28; sit = true; } } if (now) { const p = this.add('wait', ds, d, { sit, gs: ds }); p.face = sit ? -1 : R.chance(0.7) ? -1 : 0; } else { const e = R.pick(this.exits); this.add('arrive', e, 8.1, { path: [[e, 7.0], [ds, d]], sit, gs: ds, face: -1 }); } }
  /** train stops with doors open: doors = list of door positions relative to the station; A alight, B board */
  serve(job) { this.job = job; job.off = 0; job.on = 0; job.t = 0; job.q = job.doors.map(() => 0); job.nq = job.doors.map(() => 0); job.spawn = 0; const nd = job.doors.length; this.seed(0);
    while (this.waiting() < job.B) this.newWaiter(true); const w = this.folk.filter((p) => p.mode === 'wait' || p.mode === 'arrive').slice(0, job.B); w.forEach((p) => { let bi = 0, bd = 1e9; job.doors.forEach((s, i) => { const q = Math.abs(s - p.ds) + job.nq[i] * 1.6; if (q < bd) { bd = q; bi = i; } }); p.door = bi; p.qn = job.nq[bi]++; p.mode = 'queue'; const sd = p.qn % 2 ? 1 : -1; p.path = [[job.doors[bi] + sd * (1.15 + 0.22 * (p.qn >> 1)), 4.35 + 0.42 * (p.qn >> 1)]]; p.sit = false; p.hurry = 1.5; });
    job.B = w.length; job.perDoor = job.doors.map((_, i) => 0); for (let i = 0; i < job.A; i++) job.perDoor[Math.floor(((i + 0.5) * 7919) % nd)]++; job.A0 = job.A; job.left = job.perDoor.slice(); }
  update(dt, people, active) {
    const { P, st, side, R, job } = this, folk = this.folk;
    if (job) {
      job.t += dt; const lag = 0.42; if (job.open) {
        job.tm ||= job.doors.map(() => R.range(0, 0.25)); for (let i = 0; i < job.doors.length; i++) { job.tm[i] -= dt; if (job.tm[i] > 0) continue;
          if (job.left[i] > 0) { job.left[i]--; job.tm[i] = lag * R.range(0.8, 1.25); job.off++; const ds = job.doors[i] + R.range(-0.25, 0.25), e = this.exits.reduce((a, b) => (Math.abs(b - ds) < Math.abs(a - ds) ? b : a)); this.add('leave', ds, 2.7, { path: [[ds, 4.0], [ds + Math.sign(e - ds) * R.range(1, 3), R.range(4.7, 6.2)], [e + R.range(-2, 2) * 2, R.range(5.2, 6.9)], [e, 8.15]], hurry: R.range(1.15, 1.45), inside: true }); }
          else { const n = folk.find((p) => p.mode === 'queue' && p.door === i && (p.qn === Math.min(...folk.filter((k) => k.mode === 'queue' && k.door === i).map((k) => k.qn)))); if (n && !n.path.length) { n.mode = 'board'; n.path = [[job.doors[i], 3.9], [job.doors[i], 2.4]]; n.hurry = 1.45; job.tm[i] = lag * R.range(0.85, 1.2); } else job.tm[i] = 0.05; } }
      }
    }
    for (let k = folk.length - 1; k >= 0; k--) {
      const p = folk[k]; let mv = 0; if (p.path.length) { const g = p.path[0], dx = g[0] - p.ds, dz = g[1] - p.d, l = Math.hypot(dx, dz), v = p.sp * (p.hurry || 1); mv = v; if (l < v * dt + 0.05) { p.ds = g[0]; p.d = g[1]; p.path.shift(); if (!p.path.length) { if (p.mode === 'arrive') p.mode = 'wait'; else if (p.mode === 'board') { if (job) job.on++; folk.splice(k, 1); continue; } else if (p.mode === 'leave') { folk.splice(k, 1); continue; } } } else { p.ds += (dx / l) * v * dt; p.d += (dz / l) * v * dt; } p.ty = Math.atan2(dz, dx); }
      if (!active) continue;
      p.w = damp(p.w, mv ? clamp(mv / 1.4, 0.6, 1.3) : 0, 8, dt); p.ph += mv * dt * 4.1; const f = P.at(st.s + p.ds, side * p.d, this._o ||= {}), base = Math.atan2(f.tz, f.tx); let yaw; if (p.path.length || p.ty != null && mv) yaw = base + Math.atan2(side * Math.sin(p.ty), Math.cos(p.ty)); else if (p.mode === 'queue' || p.face === -1) yaw = base - side * Math.PI / 2; else yaw = base + p.yaw;
      let dy = yaw - p.yw; p.yw = p.yw == null ? yaw : p.yw + Math.atan2(Math.sin(dy), Math.cos(dy)) * Math.min(1, dt * 7); p.ht -= dt; if (p.ht < 0) { p.ht = R.range(1.5, 6); p.hg = p.sit || R.chance(0.5) ? 0 : R.range(-0.9, 0.9); } p.head = damp(p.head, p.hg || 0, 3, dt); p.sv = damp(p.sv ?? (p.sit ? 1 : 0), p.sit && p.mode === 'wait' ? 1 : 0, 5, dt);
      const y = f.y + lerp(FLOOR, PLAT_H, clamp((p.d - 2.9) / 0.9, 0, 1)); people.draw(f.x, y, f.z, p.yw, p.L, p.w, p.ph, p.sv, p.head, p.d > 3.6);
    }
    if (job && job.open && job.off >= job.A0 && job.on >= job.B) job.done = true;
  }
}

/** Seated / standing passengers inside a train. */
export class Riders {
  constructor(seed, cars) { const R = new Rng(seed); this.slots = []; for (let c = 0; c < cars; c++) { for (const s of SEATS) { if ((c === 0 || c === cars - 1) && s[0] > 6.9) continue; this.slots.push([c, s[0], s[1], s[2] > 0 ? 0 : Math.PI, 1, People.look(R), R.next()]); } for (let k = 0; k < 14; k++) { const dx = R.pick([5.1, -5.1]) + R.range(-1, 1); this.slots.push([c, dx, R.range(-0.7, 0.7), R.range(0, 6.28), 0, People.look(R), R.next() + 0.9]); } } this.slots.sort((a, b) => a[6] - b[6]); this.t = R.range(0, 9); }
  draw(people, t, n, cam, maxD = 130) { const m = Math.min(this.slots.length, n); for (let i = 0; i < m; i++) { const s = this.slots[i], c = t.cars[s[0]]; if (!c || (t.hideLead && s[0] === 0)) continue; const last = s[0] === t.cars.length - 1, fl = last ? -1 : 1, dx = c.x - cam.x, dz = c.z - cam.z; if (dx * dx + dz * dz > maxD * maxD) continue; const lx = s[1] * fl, lz = s[2] * fl; people.draw(c.x + lx * c.rx - lz * c.rz, c.y + FLOOR + lx * c.sl, c.z + lx * c.rz + lz * c.rx, Math.atan2(c.rz, c.rx) + s[3] + (last ? Math.PI : 0), s[5], 0, s[6] * 20, s[4], Math.sin(s[6] * 50 + this.t) * 0.5); } }
}
