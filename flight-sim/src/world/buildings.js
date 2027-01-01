// Instanced buildings and trees. One shader paints walls, windows, shopfronts, glass towers, sheds and roofs procedurally.
import * as THREE from 'three';
import { bindAtmo } from './atmosphere.js';
import { rng } from '../core/math.js';

// unit building: x,z in [-.5,.5], y in [0,1]; aRidge marks gable-ridge vertices
const BASE = (() => {
  const p = [], n = [], rd = [], ix = []; const quad = (a, b, c, d, nn, r = [0, 0, 0, 0]) => { const o = p.length / 3; for (const v of [a, b, c, d]) p.push(...v); for (let i = 0; i < 4; i++) n.push(...nn), rd.push(r[i]); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const h = .5; quad([-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h], [0, 0, 1]); quad([h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h], [0, 0, -1]);
  // gable ends include the triangle up to the ridge
  const end = (s) => { const o = p.length / 3; const v = s > 0 ? [[h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, 0], [h, 1, h]] : [[-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, 0], [-h, 1, -h]]; v.forEach((q, i) => { p.push(...q); n.push(s, 0, 0); rd.push(i === 3 ? 1 : 0); }); ix.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 3, o + 4); }; end(1); end(-1);
  quad([-h, 1, h], [h, 1, h], [h, 1, 0], [-h, 1, 0], [0, 1, 1], [0, 0, 1, 1]); quad([h, 1, -h], [-h, 1, -h], [-h, 1, 0], [h, 1, 0], [0, 1, -1], [0, 0, 1, 1]);
  return { p: new THREE.Float32BufferAttribute(p, 3), n: new THREE.Float32BufferAttribute(n, 3), r: new THREE.Float32BufferAttribute(rd, 1), i: ix };
})();

const V_PARS = /* glsl */`attribute float aRidge; attribute vec4 iPos; attribute vec4 iDim; attribute vec2 iKind; attribute vec3 iCol; attribute vec3 iRoof;`;
const V_MAIN = /* glsl */`float bc=cos(iPos.w), bs=sin(iPos.w); vec3 bl=position*vec3(iDim.x,iDim.y,iDim.z); bl.y+=aRidge*iDim.w; vec3 bw=vec3(bl.x*bc+bl.z*bs,bl.y,-bl.x*bs+bl.z*bc)+iPos.xyz;`;
let bMat, bDepth;
export function buildingMaterial() {
  if (bMat) return bMat;
  bMat = new THREE.MeshStandardMaterial({ roughness: .85 });
  bMat.onBeforeCompile = (s) => { bindAtmo(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${V_PARS} varying vec3 vL,vNl,vDim,vC,vR; varying vec2 vK;`)
      .replace('#include <beginnormal_vertex>', `vec3 nl=normal; if(nl.y>.5){ nl=normalize(vec3(0.,iDim.z*.5,sign(nl.z)*max(iDim.w,.0001))); } float nbc=cos(iPos.w), nbs=sin(iPos.w); vec3 objectNormal=vec3(nl.x*nbc+nl.z*nbs,nl.y,-nl.x*nbs+nl.z*nbc);`)
      .replace('#include <begin_vertex>', `${V_MAIN} vec3 transformed=bw; vL=bl; vNl=nl; vDim=iDim.xyz; vC=iCol; vR=iRoof; vK=iKind;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vL,vNl,vDim,vC,vR; varying vec2 vK; float bRough,bMetal; vec3 bEmi; float bh(vec3 p){ p=fract(p*vec3(.1031,.1130,.1377)); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }`)
      .replace('#include <map_fragment>', /* glsl */`
      { float k=floor(vK.x+.5), seed=vK.y; vec3 c; bRough=.88; bMetal=0.; bEmi=vec3(0.); float g=texture2D(uNoise,(vL.xy+vL.zz)/9.+seed).a;
        if(vNl.y>.3){ c=vR*mix(.82,1.12,g); if(k<1.5){ float tl=fract(vL.z*3.2); c*=.9+.16*smoothstep(.0,.2,tl); } if(k>1.5&&k<2.5||k>3.5){ vec2 e=vDim.xz*.5-abs(vL.xz); float pa=1.-smoothstep(.35,.5,min(e.x,e.y)); c=mix(c,vC*.8,pa); float ac=step(.62,bh(vec3(floor(vL.xz/5.),seed)))*step(.25,fract(vL.x/5.))*step(.3,fract(vL.z/5.)); c=mix(c,vec3(.42),ac*.6*(1.-pa)); } if(k>2.5&&k<3.5) c*=.88+.14*step(.5,fract(vL.x*.9)); }
        else { float sx=step(.5,abs(vNl.x)); float w=mix(vDim.x,vDim.z,sx); float u=mix(vL.x,vL.z,sx)+w*.5; float v=vL.y; c=vC*mix(.86,1.08,g); float fh=k<1.5?2.75:3.45, bw0=k<.5?3.1:k<1.5?2.35:k<3.5?2.9:1.55; float nb=max(1.,floor(w/bw0)); float bay=w/nb; float cu=u/bay, cv=v/fh; vec2 id=vec2(floor(cu),floor(cv)); vec2 f=vec2(fract(cu),fract(cv));
          float fl=floor(vDim.y/fh+.25); k=floor(vK.x+.5); vec2 fw=fwidth(vec2(u,v))/vec2(bay,fh); float det=1.-smoothstep(.25,.75,max(fw.x,fw.y)); float mw,mh0,mh1; if(k<1.5){ mw=k<.5?.24:.27; mh0=.32; mh1=.80; } else if(k<3.5){ mw=.17; mh0=.24; mh1=.84; } else { mw=.03; mh0=.05; mh1=.965; }
          float ea=fw.x*.7+.004, eb=fw.y*.7+.004; float win=smoothstep(mw-ea,mw+ea,f.x)*smoothstep(mw-ea,mw+ea,1.-f.x)*smoothstep(mh0-eb,mh0+eb,f.y)*(1.-smoothstep(mh1-eb,mh1+eb,f.y))*step(id.y,fl-.5)*step(v,vDim.y); float avg=(1.-2.*mw)*(mh1-mh0);
          if(k>2.5&&k<3.5){ win=0.; avg=0.; c*=.92+.10*smoothstep(.3,.6,abs(fract(u*1.1)-.5)*2.)*det; float dr=step(.25,fract(u/14.))*step(fract(u/14.),.55)*step(v,4.6); c=mix(c,vec3(.30,.32,.35),dr*.8); float st=step(vDim.y-1.2,v); c=mix(c,vR,st*.8); }
          if(k>.5&&k<1.5&&id.y<.5){ float dr=step(.5,fract(id.x*.5+seed))*step(.3,f.x)*step(f.x,.7)*step(f.y,.78); win*=1.-dr; c=mix(c,bh(vec3(id.x,seed,3.))<.5?vec3(.25,.05,.05):vec3(.04,.09,.18),dr*det); }
          if(k<.5&&id.y<.5&&sx<.5){ float dr=step(nb*.5-.5,id.x)*step(id.x,nb*.5+.5)*step(.33,f.x)*step(f.x,.62)*step(f.y,.76); win*=1.-dr; c=mix(c,bh(vec3(seed,2.,3.))<.5?vec3(.35,.06,.05):vec3(.06,.13,.2),dr*det); }
          float shop=0.; if(k>1.5&&k<2.5&&v<4.1){ shop=step(v,3.2)*step(.06,f.x)*step(.25,v); win=shop; avg=.85; float sg=step(3.2,v); c=mix(c,vec3(bh(vec3(id.x,seed,1.)),bh(vec3(id.x,seed,2.)),bh(vec3(id.x,seed,4.)))*.5,sg*.75); }
          float frame=0.; if(k<3.5) { float fx=abs(f.x-.5), fy=(f.y-mh0)/(mh1-mh0); frame=max(1.-smoothstep(.01,.03,fx*bay*.35),1.-smoothstep(.02,.05,abs(fy-.5)))*det*win*(1.-shop); }
          win=mix(avg,win,det); float r1=bh(vec3(id,seed*17.+sx*5.)); float lit=step(r1,k>1.5?.34:.42)*step(.08,uNight); vec3 wc=mix(vec3(1.,.72,.40),vec3(.92,.95,1.),step(.62,bh(vec3(seed,id.yx)))*step(1.5,k)); 
          vec3 glass=k>3.5?vec3(.035,.05,.06):vec3(.028,.032,.038); glass+=.05*step(.75,r1)*step(k,3.5); c=mix(c,glass,win); c=mix(c,vec3(.55),frame*.7); bRough=mix(.88,k>3.5?.05:.10,win*(1.-frame)); bMetal=k>3.5?win*.55:0.; if(k>3.5) c=mix(c,vC*.6,win*.35); bEmi=wc*win*mix(.38*.34,lit,det)*uNight*(.16+.30*fract(r1*7.))*(1.-frame*.8); if(shop>.5) bEmi=vec3(1.,.85,.62)*win*uNight*.3;
          if(k>4.5){ float lo=step(v,3.7), top=step(vDim.y-1.3,v); float md=1.-smoothstep(.015,.05,abs(fract(u/1.8)-.5)*-1.+.5); float tr=1.-smoothstep(.03,.07,abs(fract((v-3.7)/2.6)-.5)*-1.+.5); float gl=(1.-lo)*(1.-top); float fr=max(md,tr)*det; c=mix(vC*(.94+.06*step(.5,fract(u/3.6))),mix(vec3(.022,.034,.042),vec3(.5),fr*.75),gl); c=mix(c,vR,top); float dr=lo*step(.72,fract(u/9.))*step(v,2.6)*step(.3,v); c=mix(c,vec3(.03,.04,.05),dr); win=gl; bRough=mix(.55,.06,gl*(1.-fr)); bMetal=gl*(1.-fr)*.35; bEmi=vec3(1.,.86,.66)*uNight*(gl*(1.-fr*.7)*(.20+.14*bh(vec3(floor(u/5.4),floor(v/4.),seed)))+dr*.2); }
          c*=mix(.62,1.,smoothstep(0.,2.5,v)); if(k<3.5) c*=1.-.28*smoothstep(vDim.y-.5,vDim.y,v)*step(k,1.5); }
        diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=bMetal;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=bEmi;'); };
  bDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); bDepth.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${V_PARS}`).replace('#include <begin_vertex>', `${V_MAIN} vec3 transformed=bw;`); };
  return bMat;
}
const lin = (v) => { v /= 255; return v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };

/** Collects buildings relative to an origin, then builds a single draw call. */
export class BuildingBatch {
  constructor() { this.a = []; }
  /** kind: 0 house, 1 terrace, 2 masonry block, 3 shed, 4 glass tower. colours are sRGB 0-255 arrays */
  add(x, y, z, w, h, d, rot, kind, col, roof, ridge = 0) { this.a.push(x, y, z, rot, w, h, d, ridge, kind, (Math.abs(x * 13.7 + z * 7.3) % 97) / 97, col[0], col[1], col[2], roof[0], roof[1], roof[2]); return this; }
  get count() { return this.a.length / 16; }
  mesh(ox, oz, shadow = true) {
    const n = this.count, a = this.a, P = new Float32Array(n * 4), D = new Float32Array(n * 4), K = new Float32Array(n * 2), C = new Float32Array(n * 3), R = new Float32Array(n * 3); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const o = i * 16, x = a[o] - ox, z = a[o + 2] - oz; P.set([x, a[o + 1], z, a[o + 3]], i * 4); D.set([a[o + 4], a[o + 5], a[o + 6], a[o + 7]], i * 4); K.set([a[o + 8], a[o + 9]], i * 2); C.set([lin(a[o + 10]), lin(a[o + 11]), lin(a[o + 12])], i * 3); R.set([lin(a[o + 13]), lin(a[o + 14]), lin(a[o + 15])], i * 3); const r = Math.max(a[o + 4], a[o + 6]); x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r); y0 = Math.min(y0, a[o + 1]); y1 = Math.max(y1, a[o + 1] + a[o + 5] + a[o + 7]); }
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n; g.setIndex(BASE.i); g.setAttribute('position', BASE.p); g.setAttribute('normal', BASE.n); g.setAttribute('aRidge', BASE.r);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iDim', new THREE.InstancedBufferAttribute(D, 4)); g.setAttribute('iKind', new THREE.InstancedBufferAttribute(K, 2)); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(C, 3)); g.setAttribute('iRoof', new THREE.InstancedBufferAttribute(R, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    const m = new THREE.Mesh(g, buildingMaterial()); m.customDepthMaterial = bDepth; m.castShadow = shadow; m.receiveShadow = true; m.position.set(ox, 0, oz); return m;
  }
}

// ---- trees --------------------------------------------------------------------
function treeAtlas() {
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S; const x = c.getContext('2d'), r = rng(5);
  const leaf = (k, cx, cy, rx, ry, n, base, tall) => { for (let i = 0; i < n; i++) { const a = r() * 6.283, q = Math.sqrt(r()), px = cx + Math.cos(a) * q * rx, py = cy + Math.sin(a) * q * ry; const up = (cy + ry - py) / (2 * ry), side = (px - cx) / rx; const l = 0.52 + up * 0.55 + side * .08 + (r() - .5) * .34; x.fillStyle = `rgb(${base[0] * l | 0},${base[1] * l | 0},${base[2] * l | 0})`; x.beginPath(); x.ellipse(k * S + px, py, 2 + r() * 3.6, 1.4 + r() * 2.6, r() * 3, 0, 7); x.fill(); } };
  const trunk = (k, w, top) => { x.fillStyle = '#4a3f30'; x.beginPath(); x.moveTo(k * S + 128 - w, S); x.lineTo(k * S + 128 + w, S); x.lineTo(k * S + 128 + w * .4, top); x.lineTo(k * S + 128 - w * .4, top); x.fill(); };
  trunk(0, 7, 120); for (const [cx, cy, rx, ry, n] of [[128, 120, 84, 62, 1500], [92, 92, 52, 46, 700], [164, 88, 54, 48, 700], [128, 62, 58, 48, 900], [70, 140, 44, 34, 420], [188, 138, 46, 34, 420]]) leaf(0, cx, cy, rx, ry, n, [104, 124, 58]);
  trunk(1, 6, 110); for (const [cx, cy, rx, ry, n] of [[128, 130, 62, 66, 1300], [118, 80, 48, 56, 900], [146, 62, 36, 46, 600], [150, 142, 52, 44, 500]]) leaf(1, cx, cy, rx, ry, n, [122, 138, 66]);
  trunk(2, 5, 60); for (let i = 0; i < 46; i++) { const t = i / 46, y = 18 + t * 212, w = 8 + t * 66; leaf(2, 128 + (r() - .5) * 8, y, w, 9, 60 + t * 60, [58, 84, 50]); }
  for (const [cx, cy, rx, ry, n] of [[128, 196, 104, 52, 1700], [80, 176, 50, 40, 500], [180, 172, 54, 42, 500]]) leaf(3, cx, cy, rx, ry, n, [96, 116, 52]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
let tMat; const TBASE = (() => { const p = [], u = [], ix = []; for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, c = Math.cos(a) * .5, s = Math.sin(a) * .5, o = k * 4; p.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s); u.push(0, 0, 1, 0, 1, 1, 0, 1); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); } return { p: new THREE.Float32BufferAttribute(p, 3), u: new THREE.Float32BufferAttribute(u, 2), i: ix }; })();
export function treeMaterial() {
  if (tMat) return tMat; tMat = new THREE.MeshStandardMaterial({ map: treeAtlas(), side: THREE.DoubleSide, roughness: 1, alphaTest: .42 });
  tMat.onBeforeCompile = (s) => { bindAtmo(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iPos; attribute vec2 iK; varying float vT;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv=vec2((uv.x*.97+.015+floor(iK.x+.5))*.25,uv.y);')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(vec3(position.x*1.3,position.y*.9+.25,position.z*1.3));')
      .replace('#include <begin_vertex>', 'float ta=iK.y*6.283; float tw=iPos.w*(iK.x>1.5&&iK.x<2.5?.62:iK.x>2.5?1.25:1.05); vec3 tp=vec3(position.x*cos(ta)+position.z*sin(ta),position.y,-position.x*sin(ta)+position.z*cos(ta))*vec3(tw,iPos.w,tw); vec3 transformed=tp+iPos.xyz; vT=iK.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT;').replace('#include <alphatest_fragment>', 'float tl=length(vAtmoRel); diffuseColor.a*=1.+min(tl*.0011,1.3); if(diffuseColor.a<.42) discard; diffuseColor.a=1.; diffuseColor.rgb*=mix(vec3(.62,.72,.55),vec3(1.05,1.,.78),vT)*.86;').replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;'); };
  return tMat;
}
export function treeMesh(arr, ox, oz) { // arr: x,y,z,scale,kind,rand
  const n = arr.length / 6, P = new Float32Array(n * 4), K = new Float32Array(n * 2); let y0 = 1e9, y1 = -1e9, R = 0; for (let i = 0; i < n; i++) { const o = i * 6, x = arr[o] - ox, z = arr[o + 2] - oz; P.set([x, arr[o + 1] - .3, z, arr[o + 3]], i * 4); K.set([arr[o + 4], arr[o + 5]], i * 2); y0 = Math.min(y0, arr[o + 1]); y1 = Math.max(y1, arr[o + 1] + arr[o + 3]); R = Math.max(R, x * x + z * z); }
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n; g.setIndex(TBASE.i); g.setAttribute('position', TBASE.p); g.setAttribute('normal', TBASE.p); g.setAttribute('uv', TBASE.u); g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iK', new THREE.InstancedBufferAttribute(K, 2)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (y0 + y1) / 2, 0), Math.sqrt(R) + (y1 - y0) / 2 + 20);
  const m = new THREE.Mesh(g, treeMaterial()); m.position.set(ox, 0, oz); m.receiveShadow = false; return m;
}
