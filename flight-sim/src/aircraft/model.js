// Procedural airliners: a detailed, animated 737-800 for the player and lighter merged versions for traffic.
import * as THREE from 'three';
import { bindAtmo } from '../world/atmosphere.js';
import { GB, section, wingPiece } from './geom.js';
import { AIRLINES, paintFuselage, paintFin } from './livery.js';
import { clamp, lerp, rng, damp } from '../core/math.js';

const CG = 18.5, LEN = 39.47;
// kx = length scale, kr = fuselage radius scale, sp = span scale
export const TYPES = {
  B738: { name: 'Boeing 737-800', len: 39.5, span: 35.8, kx: 1, kr: 1, sp: 1, gear: 3.35, er: 1, tip: 2.4, dorsal: true },
  A320: { name: 'Airbus A320', len: 37.6, span: 35.8, kx: .953, kr: 1.05, sp: 1, gear: 3.75, er: 1.1, tip: 2.3, dorsal: false },
  A333: { name: 'Airbus A330-300', len: 63.7, span: 60.3, kx: 1.614, kr: 1.5, sp: 1.69, gear: 5.5, er: 1.62, tip: 1.6, dorsal: false },
  AT72: { name: 'ATR 72-600', len: 27.2, span: 27, kx: .69, kr: .76, sp: .76, gear: 2.55, er: .5, tip: 0, prop: true },
};

const wing = (T) => (x0) => { const x = Math.abs(x0) / T.sp, q = T.kx; if (T.prop) { const t = clamp((x - 5.5) / 11.5, 0, 1); return { le: (17.1 - CG) * q + t * .5, chord: lerp(2.75, 1.55, t), y: 1.42 * T.kr + .25, t: .16, tw: .03 }; }
  const k = 5.6, s = x < k ? lerp(13.7, 16.0, (x - 1.8) / 3.8) : lerp(16.0, 22.2, (x - k) / 11.4), te = x < k ? lerp(21.15, 21.0, (x - 1.8) / 3.8) : lerp(21.0, 23.75, (x - k) / 11.4); return { le: (s - CG) * q, chord: (te - s) * q, y: (-1.22 + (x - 1.8) * .105) * T.kr, t: lerp(.145, .105, clamp(x / 17, 0, 1)), tw: lerp(.03, -.02, clamp(x / 17, 0, 1)) }; };
const stab = (T) => (x0) => { const x = Math.abs(x0) / T.sp, q = T.kx, t = clamp(x / 7.17, 0, 1); if (T.prop) return { le: (38.2 - CG) * q + t * .5, chord: lerp(1.9, 1.1, t), y: 5.35, t: .1 }; return { le: (lerp(33.3, 37.35, t) - CG) * q, chord: lerp(4.2, 1.35, t) * q, y: (.95 + x * .12) * T.kr, t: .095 }; };
const fin = (T) => (h) => { const t = clamp((h - 1.7) / 7.4, 0, 1), q = T.kx, H = T.prop ? .55 : T.sp > 1.2 ? 1.32 : 1; return { le: (lerp(30.9, 37.15, t) - CG) * q, chord: lerp(6.75, 2.15, t) * q, y: h * H + (T.kr - 1) * 2, t: .10 }; };

function fuselage(T, rings, segs) {
  const g = new GB(), rows = [], ss = []; for (let i = 0; i <= rings; i++) { const t = i / rings; let s = t < .34 ? 6.5 * (t / .34) ** 1.9 : t < .5 ? lerp(6.5, 25.5, (t - .34) / .16) : lerp(25.5, LEN, (t - .5) / .5); ss.push(s); }
  const ring = (s) => { const [w, cy, hh] = section(s); return Array.from({ length: segs + 1 }, (_, j) => { const a = -Math.PI / 2 - (j / segs) * Math.PI * 2; return [Math.cos(a) * w * T.kr, (cy + Math.sin(a) * hh) * T.kr, (s - CG) * T.kx]; }); };
  ss.forEach((s) => rows.push(ring(s))); g.grid(rows, false, false, (i, j) => [ss[i] / LEN, j / segs]); g.fan(rows[rows.length - 1], true); return g.build();
}
function finGeo(T, hi) { const g = new GB(), f = fin(T), z0 = (29.8 - CG) * T.kx, z1 = (39.8 - CG) * T.kx, top = f(9.15).y; const uv = (p) => [(p[2] + (T._o?.[2] || 0) - z0) / (z1 - z0), (p[1] + (T._o?.[1] || 0) - 1.4) / (top - 1.4)]; wingPiece(g, f, 1.5, 9.12, 0, hi ? .70 : 1, { vertical: true, span: 8, chord: hi ? 10 : 6, uv, camber: 0, open: hi ? 'aft' : null }); if (T.dorsal) { const a = []; const th = .11; const pts = [[26.9, 1.95], [29.2, 2.25], [31.1, 2.95], [33.0, 4.15]]; for (let i = 0; i < pts.length; i++) { const [s, y] = pts[i]; a.push([[-th * (1 - i * .1), 1.6, s - CG], [0, y, s - CG + .02], [th * (1 - i * .1), 1.6, s - CG]]); } a.push([[-th, 1.6, 34.5 - CG], [0, 4.15, 34.5 - CG], [th, 1.6, 34.5 - CG]]); g.grid(a, false, false, (i, j) => uv(a[i][j])); } return g; }

function nacelle(g, T, side, hi, col) {
  const r = T.er, x0 = side * (T.prop ? 4.05 : 4.83 * (T.sp > 1.2 ? 1.94 : 1.03)), W = wing(T)(Math.abs(x0)), y0 = T.prop ? W.y - .35 : W.y - (T.sp > 1.2 ? 2.05 : 1.14) * (r > 1 ? 1 : 1) - (r - 1) * .1, z0 = W.le - (T.prop ? 2.4 : 2.95 * r), seg = hi ? 36 : 16;
  const ring = (z, rad, flat = 1) => Array.from({ length: seg }, (_, i) => { const a = i / seg * Math.PI * 2, s = Math.sin(a); return [x0 + Math.cos(a) * rad, y0 + s * rad * (s < 0 && !T.prop && r <= 1 ? flat : 1), z]; });
  if (T.prop) { g.color(...col); g.grid([ring(z0, .28), ring(z0 + .5, .48), ring(z0 + 1.6, .55), ring(z0 + 3.6, .5), ring(z0 + 5.2, .2)], true, false); return { x: x0, y: y0, z: z0 - .05, r: 1.95 }; }
  const L0 = 4.05 * r; g.color(...ALU); g.grid([ring(z0 + .55 * r, .76 * r), ring(z0 + .18 * r, .745 * r), ring(z0 + .02, .80 * r, .95), ring(z0, .84 * r, .94), ring(z0 + .05, .885 * r, .94), ring(z0 + .2 * r, .935 * r, .94)], true, false);
  g.color(...col); g.grid([[.2, .935], [.7, .99], [1.5, 1.01], [2.6, .96], [3.5, .84], [4.05, .745]].map(([z, q]) => ring(z0 + z * r, q * r, z > 3 ? .97 : .93)), true, false);
  g.color(.10, .10, .11); g.grid([ring(z0 + L0, .745 * r), ring(z0 + L0 - .5 * r, .70 * r), ring(z0 + L0 - .9 * r, .56 * r)], true, false); g.fan(ring(z0 + .58 * r, .76 * r), false);
  g.color(.48, .46, .44); g.grid([ring(z0 + 3.1 * r, .58 * r), ring(z0 + 4.3 * r, .50 * r), ring(z0 + 5.0 * r, .37 * r)], true, false); g.color(.25, .22, .2); g.grid([ring(z0 + 4.8 * r, .25 * r), ring(z0 + 5.3 * r, .17 * r), ring(z0 + 5.75 * r, .02)], true, false); g.fan(ring(z0 + 4.95 * r, .36 * r), false);
  // pylon
  g.color(.80, .82, .85); const yt = W.y - .02, zl = z0 + 1.2 * r, zt = W.le + W.chord * .62, yb = y0 + .80 * r; const a = (z, y, w) => [[x0 - w, yb - .1, z], [x0 - w, y, z], [x0 + w, y, z], [x0 + w, yb - .1, z]]; g.grid([a(zl, yb + .02, .05), a(zl + .9 * r, yb + .30 * r, .17), a(W.le + .1, yt + .12, .2), a(W.le + W.chord * .35, yt - .1, .2), a(zt, yt - .12, .04)], true, true);
  if (hi && col[2] > .3) { g.color(...col); g.box(x0 - side * 1.02, y0 + .42, z0 + 1.5, .03, .5, .9, 0, 0, side * .5); }
  return { x: x0, y: y0, z: z0 + .52 * r, r: .75 * r };
}
const wheel = (g, x, y, z, r, w) => { g.color(.055, .055, .06); g.cyl([x - w / 2, y, z], [x + w / 2, y, z], r, r, 20, false); const ring = (px, rr) => Array.from({ length: 20 }, (_, i) => [px, y + Math.cos(i * .31416) * rr, z + Math.sin(i * .31416) * rr]); for (const s of [-1, 1]) { const p = x + s * w / 2; g.color(.055, .055, .06); g.grid([ring(p, r), ring(p + s * .03, r * .78), ring(p + s * .01, r * .56)], true, s < 0); g.color(.72, .73, .75); g.fan(ring(p + s * .012, r * .56), s > 0); g.color(.25, .25, .27); g.fan(ring(p + s * .03, r * .18), s > 0); } };
function mainGear(g, T, side, ox, oy, oz) { const k = T.gear / 3.35, r = .565 * k, x = side * 2.86 * T.kr - ox, y = -T.gear + r - oy, z = 1.1 * T.kx - oz; for (const d of [-.43, .43]) wheel(g, x + d * k, y, z, r, .38 * k); g.color(.78, .79, .81); g.cyl([x, y, z], [x, y + 1.5 * k, z], .085 * k, .11 * k, 10); g.cyl([x, y + .7 * k, z], [x, y + 1.7 * k, z], .14 * k, .15 * k, 10); g.cyl([x - .5 * k, y, z], [x + .5 * k, y, z], .08 * k, .08 * k, 8); g.color(.6, .61, .63); g.cyl([x, y + .95 * k, z], [x - side * 1.05 * k, y + 1.75 * k, z], .06 * k, .06 * k, 6); g.box(x, y + .42 * k, z + .2 * k, .12 * k, .6 * k, .06 * k, -.4); g.color(.9, .91, .92); g.box(x + side * .2 * k, y + 1.1 * k, z, .04, 1.0 * k, .9 * k); }
function noseGear(g, T, ox, oy, oz) { const k = T.gear / 3.35, r = .345 * k, y = -T.gear + r - oy, z = (4.0 - CG) * T.kx - oz; for (const d of [-.2, .2]) wheel(g, d * k - ox, y, z, r, .2 * k); g.color(.78, .79, .81); g.cyl([-ox, y, z], [-ox, y + 1.6 * k, z + .1], .065 * k, .085 * k, 10); g.cyl([-.25 * k - ox, y, z], [.25 * k - ox, y, z], .05 * k, .05 * k, 8); g.color(.6, .61, .63); g.cyl([-ox, y + .7 * k, z], [-ox, y + 1.5 * k, z + .9 * k], .045 * k, .045 * k, 6); }

const WG = [.80, .815, .835];
function wings(g, T, o) { const st = wing(T), hi = o.hi, col = WG;
  for (const s of [-1, 1]) { g.color(...col); const S = T.sp, tip = 17.0 * S;
    if (T.prop) { wingPiece(g, st, 0, 17 * S, 0, 1, { side: s, span: 5, chord: 6 }); continue; }
    if (!hi) { wingPiece(g, st, 1.2 * S, tip, 0, 1, { side: s, span: 8, chord: 6 }); }
    else { wingPiece(g, st, 1.2, 5.6, .0, .70, { side: s, span: 4, chord: 12 }); wingPiece(g, st, 5.6, 15.7, .0, .72, { side: s, span: 10, chord: 12 }); wingPiece(g, st, 15.7, 17, 0, 1, { side: s, span: 2, chord: 12 }); wingPiece(g, st, 5.45, 5.95, .69, 1, { side: s, span: 1, chord: 6 }); }
    // blended winglet
    const W = st(tip), q = T.kx, ht = T.tip, rows = []; const n = 7, tc = AIRLINES[o.code].tip; for (let i = 0; i <= n; i++) { const t = i / n, a = Math.min(1, t * 1.9) * 1.36, x = tip + (Math.sin(Math.min(a, 1.36)) * .55 + Math.max(0, t - .5) * .28) * S * .75, y = W.y + (1 - Math.cos(Math.min(a, 1.36))) * .5 + Math.max(0, t - .3) / .7 * (ht - .4), c = lerp(W.chord, .62 * q, t ** .8), le = W.le + t * 1.65 * q, th = .05 * (1 - t * .6); const nx = Math.sin(a), ny = -Math.cos(a) * 1; const r = []; for (const [u, v] of [[0, 0], [.25, 1], [.6, .8], [1, 0], [.6, -.8], [.25, -1]]) r.push([s * (x - nx * v * th), y - ny * v * th, le + u * c]); rows.push(r); } g.color(...tc); g.grid(rows, true, s > 0); g.fan(rows[n], s < 0);
  } }

const cache = new Map();
const cached = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const ALU = [.82, .84, .87], lin = (v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), ALU_GL = `vec3(${ALU.map((v) => lin(v).toFixed(5)).join(',')})`;
let sharedMat, wingMat; export const metalMat = () => sharedMat || (sharedMat = weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .12, side: THREE.DoubleSide })));
/** the player's main airframe also gets a painted wing box, walkway lines and panel gaps */
const wingedMat = () => wingMat || (wingMat = weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .12, side: THREE.DoubleSide }), true));
/** polished metal where the paint code says so, faint skin joints, streaks and grime, all in aircraft space */
function weather(m, wings = false) {
  m.defines = { ...(m.defines || {}), ...(wings ? { WINGS: 1 } : {}) };
  m.onBeforeCompile = (s) => {
    bindAtmo(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAP; varying vec3 vAN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAP=position; vAN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAP; varying vec3 vAN; float aMet=0.,aRgh=0.;').replace('#include <color_fragment>', `#include <color_fragment>
  { aMet=step(distance(vColor.rgb,${ALU_GL}),.006); float up=step(.7,abs(normalize(vAN).y)); float n=texture2D(uNoise,vAP.xz/vec2(1.9,7.)).a, n2=texture2D(uNoise,vAP.zx/vec2(3.1,.55)+.4).g;
    vec2 g=vec2(vAP.x/1.9,(vAP.z-abs(vAP.x)*.42)/1.45); vec2 w=fwidth(g); vec2 f=abs(fract(g)-.5); vec2 l=smoothstep(.5-.003-w,vec2(.5),f); float far=1.-smoothstep(.02,.12,max(w.x,w.y)); diffuseColor.rgb*=1.-.13*max(l.x,l.y)*up*far*(1.-aMet); diffuseColor.rgb*=mix(1.,.95+.07*n,up); diffuseColor.rgb*=1.-.07*smoothstep(.45,.85,n2); aRgh=(n-.5)*.05+.06*smoothstep(.5,.9,n2);
    #ifdef WINGS
    float x=abs(vAP.x); if(x>1.9&&x<17.&&abs(vAP.y+1.22-(x-1.8)*.105)<.55&&up>.5){ float in1=step(x,5.6); float le=mix(mix(16.,22.2,(x-5.6)/11.4),mix(13.7,16.,(x-1.8)/3.8),in1)-18.5, te=mix(mix(21.,23.75,(x-5.6)/11.4),mix(21.15,21.,(x-1.8)/3.8),in1)-18.5; float c=(vAP.z-le)/(te-le), e=fwidth(c)+.002;
      float bx=smoothstep(.125-e,.125+e,c)*(1.-smoothstep(.565-e,.565+e,c)); if(vAP.y+1.22-(x-1.8)*.105>.02) diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.66,.665,.68),bx*smoothstep(2.3,2.5,x)*(1.-smoothstep(15.9,16.1,x))); aRgh+=bx*.16;
      float ln=(1.-smoothstep(0.,e*1.2+.002,abs(c-.125)))+(1.-smoothstep(0.,e*1.2+.002,abs(c-.565)))*.8; float lw=clamp(.006/e,0.,1.); diffuseColor.rgb*=1.-.35*min(1.,ln)*lw;
      float st=smoothstep(.5,1.,texture2D(uNoise,vec2(x*.9,c*.35)).a)*smoothstep(.5,.72,c); diffuseColor.rgb*=1.-.10*st; }
    #endif
  }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(clamp(roughness+aRgh,.05,1.),.20+aRgh*.6,aMet);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(metalness,.96,aMet);');
  }; return m;
}

/** Traffic aircraft: 4 draw calls */
export function buildTraffic(type, code, reg) {
  const T = TYPES[type], o = new THREE.Group(); const body = cached(`f${type}`, () => fuselage(T, 34, 22));
  const L = cached(`l${code}`, () => { const p = paintFuselage(code, false, reg || 'EI-' + code); const m = new THREE.MeshStandardMaterial({ map: p.map, emissiveMap: p.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: p.rough, roughness: 1, metalness: .05 }); return { body: m, fin: new THREE.MeshStandardMaterial({ map: paintFin(code, false), roughness: .32, side: THREE.DoubleSide }) }; });
  const fs = new THREE.Mesh(body, L.body); const f = new THREE.Mesh(cached(`t${type}`, () => finGeo(T, false).build()), L.fin);
  const rest = new THREE.Mesh(cached(`w${type}${code}`, () => { const g = new GB(); wings(g, T, { hi: false, code }); g.color(.86, .87, .88); for (const s of [-1, 1]) { wingPiece(g, stab(T), 0, 7.17 * T.sp, 0, 1, { side: s, span: 3, chord: 5, camber: 0 }); const n = nacelle(g, T, s, false, AIRLINES[code].eng); if (T.prop) { g.color(.15, .15, .16); } else { g.color(.2, .2, .22); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; g.box(n.x + Math.cos(a) * n.r * .5, n.y + Math.sin(a) * n.r * .5, n.z, n.r * .95, .02, .18, .7, 0, a); } } } g.color(.93, .94, .95); if (!T.prop) { const rows = []; for (let i = 0; i <= 8; i++) { const t = i / 8, z = lerp(-6.8, 4.6, t) * T.kx, w = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** .5; rows.push([-1, -.5, 0, .5, 1].map((u) => [u * 1.95 * T.kr * (.5 + .5 * w), (-1.35 - w * .85 * (1 - Math.abs(u) ** 3)) * T.kr, z])); } g.color(...(AIRLINES[code].line ? [.04, .18, .5] : [.9, .91, .92])); g.grid(rows, false, true); } return g.build(); }), metalMat());
  const gear = new THREE.Mesh(cached(`g${type}`, () => { const g = new GB(); mainGear(g, T, 1, 0, 0, 0); mainGear(g, T, -1, 0, 0, 0); noseGear(g, T, 0, 0, 0); return g.build(); }), metalMat());
  o.add(fs, f, rest, gear); if (T.prop) { const pm = cached('prop', () => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 6, 64, 64, 64); g.addColorStop(0, 'rgba(40,40,44,.55)'); g.addColorStop(.9, 'rgba(60,60,66,.16)'); g.addColorStop(.97, 'rgba(230,200,60,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, side: THREE.DoubleSide, depthWrite: false }); }); for (const s of [-1, 1]) { const d = new THREE.Mesh(cached('propg', () => new THREE.PlaneGeometry(3.9, 3.9)), pm); d.position.set(s * 4.05, wing(T)(4).y - .35, wing(T)(4).le - 2.45); o.add(d); } }
  o.traverse((m) => { if (m.isMesh && !m.material.transparent) { m.castShadow = true; m.receiveShadow = true; } }); o.userData = { type, code, T, gear, mat: L.body, lights: lightSpots(T) }; return o;
}
export function lightSpots(T) { const W = wing(T)(17 * T.sp), x = 17.45 * T.sp, y = W.y + .2; return { left: [-x, y, W.le + .3], right: [x, y, W.le + .3], tail: [0, 1.2 * T.kr, (39.5 - CG) * T.kx], top: [0, 2.15 * T.kr, -2 * T.kx], bot: [0, -2.2 * T.kr, 0], land: [[-2.1 * T.kr, -1.15 * T.kr, (13.9 - CG) * T.kx], [2.1 * T.kr, -1.15 * T.kr, (13.9 - CG) * T.kx]], taxi: [0, -2.2 * T.kr, (3.9 - CG) * T.kx] }; }

/** Player 737 with moving parts. */
export class PlayerJet {
  constructor() {
    const T = (this.T = TYPES.B738), code = 'RYR', g0 = (this.group = new THREE.Group()); this.body = new THREE.Group(); g0.add(this.body); const B = this.body;
    const p = paintFuselage(code, true, 'EI-EMK'); this.fusMat = new THREE.MeshPhysicalMaterial({ bumpMap: p.bump, bumpScale: .22, map: p.map, emissiveMap: p.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: p.rough, roughness: 1, metalness: .04, clearcoat: .8, clearcoatRoughness: .12 }); const finTex = paintFin(code, true), finMat = this.finMat = new THREE.MeshPhysicalMaterial({ map: finTex, emissiveMap: finTex, emissive: 0xfff2dd, emissiveIntensity: 0, roughness: .3, clearcoat: .7, clearcoatRoughness: .15, side: THREE.DoubleSide }); const M = metalMat(), MW = wingedMat();
    const add = (geo, mat, parent = B) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    add(fuselage(T, 96, 56), this.fusMat); add(finGeo(T, true).build(), finMat);
    const g = new GB(); wings(g, T, { hi: true, code }); const nac = [];
    // belly fairing
    { const rows = []; for (let i = 0; i <= 18; i++) { const t = i / 18, z = lerp(-7.2, 5.2, t), w = Math.sin(Math.PI * t) ** .55; rows.push(Array.from({ length: 13 }, (_, j) => { const u = j / 6 - 1; return [u * 2.02 * (.72 + .28 * w), -1.18 - w * 1.02 * Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 3.2)) + (1 - w) * .1, z]; })); } g.color(.04, .18, .5); g.grid(rows, false, true); }
    for (const s of [-1, 1]) { g.color(.86, .87, .89); wingPiece(g, stab(T), 0, 7.17, 0, .70, { side: s, span: 4, chord: 10, camber: 0 }); nac.push(nacelle(g, T, s, true, AIRLINES[code].eng)); // flap track fairings
      g.color(.78, .80, .82); for (const x of [3.9, 7.6, 10.3]) { const W = wing(T)(x), fl = W.chord * .62, z = W.le + W.chord * .50, rows = []; for (let i = 0; i <= 7; i++) { const t = i / 7, r = .17 * Math.sin(Math.PI * Math.min(1, t * 1.05 + .02)) ** .6; rows.push(Array.from({ length: 8 }, (_, j) => [s * x + Math.cos(j * .785) * r * .7, W.y - W.t * W.chord * .30 + .02 + Math.sin(j * .785) * r * 1.15 - t * .05, z + t * fl])); } g.grid(rows, true, false); } }
    // antennas, wipers, APU exhaust, pitots
    g.color(.9, .9, .92); for (const [y, z, h] of [[1.99, -6, .34], [1.99, 3.5, .34], [-1.97, -8.5, -.28]]) { const q = (yy, z0, z1, w) => [[-w, yy, z0], [-w, yy, z1], [w, yy, z1], [w, yy, z0]]; g.grid([q(y, z, z + .46, .03), q(y + h, z + .26, z + .46, .012)], true, h < 0); g.fan(q(y + h, z + .26, z + .46, .012), h > 0); } { const rows = []; for (let i = 0; i <= 6; i++) { const t = i / 6; rows.push(Array.from({ length: 7 }, (_, j) => { const a = j / 6 * Math.PI, k = Math.sin(Math.PI * t) ** .5; return [Math.cos(a) * .42 * k, 1.97 + Math.sin(a) * .22 * k, 5.6 + t * 1.9]; })); } g.grid(rows, false, true); } g.color(.12, .12, .13); g.cyl([0, 1.16, 20.7], [0, 1.15, 21.02], .16, .15, 12); for (const s of [-1, 1]) { g.color(.7, .7, .72); g.cyl([s * 1.5, .25, -16.4], [s * 1.62, .2, -16.75], .025, .02, 6); g.color(.05, .05, .05); g.box(s * .36, .93, -16.06, .03, .04, .62, .9, s * .2, 0); }
    add(g.build(), MW);
    // control surfaces -----------------------------------------------------------
    this.surf = {}; const mk = (name, st, x0, x1, c0, c1, side, colr, opt = {}) => { const a = st(x0), b = st(x1), V = (S, x) => new THREE.Vector3(opt.vertical ? 0 : side * x, S.y, S.le + S.chord * c0), pa = V(a, x0), pb = V(b, x1), q = new GB(); q.color(...colr); wingPiece(q, st, x0, x1, c0, c1, { side, span: opt.span || 4, chord: 6, org: [pa.x, pa.y, pa.z], vertical: opt.vertical, camber: opt.camber ?? 1, uv: opt.uv, open: opt.open }); const piv = new THREE.Group(); piv.position.copy(pa); add(q.build(), opt.mat || M, piv); B.add(piv); this.surf[name] = { o: piv, axis: pb.clone().sub(pa).normalize().multiplyScalar(opt.vertical ? 1 : side), base: pa.clone() }; };
    const wc = WG, w = wing(T), h = stab(T);
    for (const [n, s] of [['L', -1], ['R', 1]]) { mk('flapI' + n, w, 2.0, 5.42, .70, 1, s, wc); mk('flapO' + n, w, 5.97, 11.7, .72, 1, s, wc, { span: 6 }); mk('ail' + n, w, 11.8, 15.6, .72, 1, s, wc); mk('elev' + n, h, .9, 7.1, .70, 1, s, [.86, .87, .89], { camber: 0 });
      // spoilers: thin plates on the upper surface
      for (const [i, [a, b]] of [[2.4, 5.2], [6.3, 8.6], [8.8, 11.1]].entries()) { const A = w(a), C = w(b), c0 = .58, top = (S) => S.y + .018 * S.chord * Math.sin(Math.PI * c0) + S.t * S.chord * .40 + .012, pa = new THREE.Vector3(s * a, top(A), A.le + A.chord * c0), pb = new THREE.Vector3(s * b, top(C), C.le + C.chord * c0), q = new GB(); q.color(.74, .76, .78); const le = pb.clone().sub(pa), d = .62, dr = -.07; const P = (x, z, y) => [le.x * x, le.y * x + y, le.z * x + z]; const t = .012; const a1 = q.v(P(0, 0, t)), b1 = q.v(P(1, 0, t)), c1 = q.v(P(1, d, t + dr)), d1 = q.v(P(0, d, t + dr)); if (s > 0) q.quad(a1, d1, c1, b1); else q.quad(a1, b1, c1, d1); const piv = new THREE.Group(); piv.position.copy(pa); add(q.build(), M, piv); B.add(piv); this.surf[`sp${i}${n}`] = { o: piv, axis: le.clone().normalize().multiplyScalar(s), base: pa }; }
      // leading-edge slats
      const q = new GB(); q.color(...ALU); wingPiece(q, (x) => { const k = w(x); return { ...k, le: k.le - .022, y: k.y, t: k.t * 1.07 }; }, 6.1, 15.9, 0, .118, { side: s, span: 8, chord: 6 }); const sl = new THREE.Group(); add(q.build(), M, sl); B.add(sl); this.surf['slat' + n] = { o: sl, axis: new THREE.Vector3(1, 0, 0), base: new THREE.Vector3() }; }
    { const z0 = 29.8 - CG, z1 = 39.8 - CG, f = fin(T), a = f(1.72), org = [0, a.y, a.le + a.chord * .7], top = f(9.15).y; mk('rudder', (x) => { const k = f(x); return { ...k, t: k.t * .999 }; }, 1.72, 9.09, .688, 1, 1, [1, 1, 1], { vertical: true, span: 8, mat: finMat, camber: 0, open: 'fore', uv: (p) => [(p[2] + org[2] - z0) / (z1 - z0), (p[1] + org[1] - 1.4) / (top - 1.4)] }); }
    // fans ----------------------------------------------------------------------
    this.fans = nac.map((n) => { const q = new GB(); q.color(.30, .31, .34); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.2832, c = Math.cos(a), s = Math.sin(a), R = (r, w, z) => [c * r - s * w, s * r + c * w, z]; const r0 = .22, r1 = n.r * .99; const k = [R(r0, -.06, -.1), R(r1, -.11, -.02), R(r1, .09, .16), R(r0, .05, .12)].map((v) => q.v(v)); q.quad(...k); } q.color(.16, .16, .18); const cone = (z) => Array.from({ length: 20 }, (_, i) => { const r = .24 * Math.sqrt(z); return [Math.cos(i * .31416) * r, Math.sin(i * .31416) * r, -.55 + z * .5]; }); q.grid([cone(.001), cone(.2), cone(.5), cone(1)], true, false); q.color(.95, .95, .95); for (let i = 0; i < 16; i++) { const t = i / 16, a = t * 7.2, r = .24 * Math.sqrt(.06 + t * .9); q.box(Math.cos(a) * r, Math.sin(a) * r, -.57 + (.06 + t * .9) * .5, .05, .05, .02, 0, 0, a); } const o = new THREE.Group(); o.position.set(n.x, n.y, n.z); add(q.build(true), M, o); B.add(o); return o; });
    const bc = document.createElement('canvas'); bc.width = bc.height = 128; const bx = bc.getContext('2d'); const gr = bx.createRadialGradient(64, 64, 8, 64, 64, 63); gr.addColorStop(0, 'rgba(70,72,80,.95)'); gr.addColorStop(1, 'rgba(34,36,42,.9)'); bx.fillStyle = gr; bx.beginPath(); bx.arc(64, 64, 63, 0, 7); bx.fill(); for (let i = 0; i < 60; i++) { bx.strokeStyle = `rgba(190,195,205,${.05 + (i % 3) * .03})`; bx.beginPath(); bx.arc(64, 64, 10 + i * .9, i, i + 2.2); bx.stroke(); }
    this.blur = nac.map((n) => { const m = new THREE.Mesh(new THREE.CircleGeometry(n.r * .985, 32), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(bc), transparent: true, opacity: 0, roughness: .4, metalness: .5, side: THREE.DoubleSide, depthWrite: false })); m.position.set(n.x, n.y, n.z - .12); m.rotation.y = Math.PI; B.add(m); return m; });
    // landing gear -----------------------------------------------------------------
    this.gearL = new THREE.Group(); this.gearR = new THREE.Group(); this.gearN = new THREE.Group(); for (const [o, s] of [[this.gearL, -1], [this.gearR, 1]]) { o.position.set(s * 2.86, -1.35, 1.1); const q = new GB(); mainGear(q, T, s, s * 2.86, -1.35, 1.1); add(q.build(), M, o); B.add(o); } this.gearN.position.set(0, -1.35, 4 - CG); { const q = new GB(); noseGear(q, T, 0, -1.35, 4 - CG); this.steer = new THREE.Group(); add(q.build(), M, this.steer); this.gearN.add(this.steer); B.add(this.gearN); }
    this.doorsN = [-1, 1].map((s) => { const q = new GB(); q.color(.05, .2, .52); q.box(-s * .2, 0, 0, .40, .03, 1.9); const o = new THREE.Group(); o.position.set(s * .42, -1.86, 3.9 - CG + .15); add(q.build(), M, o); B.add(o); return o; });
    // wheel wells
    { const q = new GB(); q.color(.05, .05, .055); q.box(0, -1.80, 3.9 - CG + .15, .78, .06, 1.85); for (const s of [-1, 1]) q.box(s * 1.05, -2.14, 1.15, 1.2, .05, 1.25); this.well = add(q.build(), M); }
    // cabin doors: L1, L2, R1, R2 and two cargo doors
    this.doors = {}; const dr = (n, s, side, y0, y1, wd, up) => { const q = new GB(), R = 1.89, rows = []; for (let j = 0; j <= 6; j++) { const y = lerp(y0, y1, j / 6), x = side * (Math.sqrt(Math.max(0, 1 - (y / 2.01) ** 2)) * R + .012); rows.push([[x, y, 0], [x, y, wd]]); } q.color(.95, .96, .97); q.grid(rows, false, side < 0); const inner = new GB(); inner.color(.03, .03, .035); inner.grid(rows.map((r) => r.map((v) => [v[0] - side * .004, v[1], v[2]])), false, side < 0); const z = s - CG; const hole = add(inner.build(), M); hole.position.z = z; hole.visible = false; const o = new THREE.Group(); o.position.z = z; if (up) { o.position.y = y1; q.p.forEach((v, i) => { if (i % 3 === 1) q.p[i] -= y1; }); } const m = add(q.build(), M, o); m.visible = false; B.add(o); this.doors[n] = { o, m, hole, side, up, t: 0, z }; };
    dr('L1', 4.75, -1, -.72, 1.12, .86); dr('R1', 4.75, 1, -.72, 1.12, .8); dr('L2', 31.0, -1, -.5, 1.15, .76); dr('R2', 31.0, 1, -.5, 1.15, .76); dr('CF', 9.0, 1, -1.6, -.72, 1.3, true); dr('CA', 25.2, 1, -1.55, -.68, 1.3, true);
    this.lights = lightSpots(T); this.a = { flap: 0, slat: 0, spoil: 0, ail: 0, elev: 0, rud: 0, gear: 1, fan: 0, flex: 0 }; this.spin = [0, 0];
  }
  setDoor(n, open) { this.doors[n].target = open ? 1 : 0; }
  /** s: simulation state */
  animate(s, dt) {
    const a = this.a, S = this.surf, D = Math.PI / 180; a.flap = damp(a.flap, s.flapPos, 3, dt); a.spoil = damp(a.spoil, s.spoilerPos, 6, dt); a.ail = damp(a.ail, s.inRoll, 8, dt); a.elev = damp(a.elev, s.inPitch, 8, dt); a.rud = damp(a.rud, s.inYaw, 8, dt);
    const rot = (n, ang, dz = 0, dy = 0) => { const q = S[n]; q.o.quaternion.setFromAxisAngle(q.axis, ang); q.o.position.set(q.base.x, q.base.y + dy, q.base.z + dz); };
    const f = a.flap / 40, ext = Math.min(1, f * 2.2); for (const n of ['L', 'R']) { const sg = n === 'L' ? -1 : 1; rot('flapI' + n, a.flap * D, ext * .75, -ext * .16 - f * .12); rot('flapO' + n, a.flap * D, ext * .62, -ext * .12 - f * .10); rot('ail' + n, -sg * a.ail * 20 * D + f * 2 * D); rot('elev' + n, -a.elev * 18 * D); const sl = S['slat' + n]; sl.o.position.set(0, -ext * .16, -ext * .28); const rs = Math.max(0, sg * a.ail) * .28 * (s.onGround ? 0 : 1); for (let i = 0; i < 3; i++) rot(`sp${i}${n}`, -Math.max(a.spoil, rs * (i ? 1 : 0)) * 52 * D); }
    rot('rudder', a.rud * 18 * D);
    const g = s.gearPos, e = g * g * (3 - 2 * g); this.gearL.rotation.z = -(1 - e) * 1.52; this.gearR.rotation.z = (1 - e) * 1.52; this.gearL.position.y = this.gearR.position.y = -1.35 - (1 - e) * .42; this.gearN.rotation.x = -(1 - e) * 1.75; this.gearN.visible = g > .02; this.steer.rotation.y = s.steer || 0; const dn = Math.min(1, g * 6); this.doorsN[0].rotation.z = dn * 1.6; this.doorsN[1].rotation.z = -dn * 1.6; this.well.visible = g > .02;
    for (let i = 0; i < 2; i++) { const n1 = s.n1[i]; this.spin[i] += n1 * dt * 62; this.fans[i].rotation.z = -this.spin[i]; const b = clamp((n1 - .12) * 5, 0, 1); this.blur[i].material.opacity = b * .94; this.fans[i].visible = b < .98; if (!this.fans[i].visible) this.blur[i].rotation.z = this.spin[i] * .07; }
    for (const k in this.doors) { const d = this.doors[k], t = d.target || 0; d.t += clamp(t - d.t, -dt * .5, dt * .5); const o = d.t; d.hole.visible = d.m.visible = o > .001; if (d.up) { d.o.rotation.z = d.side * o * 2.0; d.o.position.x = d.side * 0; } else { const out = Math.min(1, o * 2), sl = Math.max(0, o * 2 - 1); d.o.position.x = d.side * out * .22; d.o.position.z = d.z - sl * 1.0; } }
  }
}
