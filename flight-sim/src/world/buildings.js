// Instanced buildings and trees. One shader paints walls, windows, shopfronts, glass towers, sheds and roofs procedurally.
import * as THREE from 'three';
import { atmoUniforms, bindAtmo } from './atmosphere.js';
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

const V_PARS = /* glsl */`attribute float aRidge; attribute vec4 iPos; attribute vec4 iDim; attribute vec2 iKind; attribute vec3 iCol; attribute vec3 iRoof; uniform vec4 uFade;`;
const V_MAIN = /* glsl */`float bc=cos(iPos.w), bs=sin(iPos.w); vec3 bl=position*vec3(iDim.x,iDim.y,iDim.z); bl.y+=aRidge*iDim.w; vec3 bw=vec3(bl.x*bc+bl.z*bs,bl.y,-bl.x*bs+bl.z*bc); if(iKind.y>5.) bw.y*=1.-smoothstep(uFade.z*.84,uFade.z*.98,distance((modelMatrix*vec4(iPos.xyz,1.)).xz,uFade.xy)); bw+=iPos.xyz;`;
let bMat, bDepth;
export function buildingMaterial() {
  if (bMat) return bMat;
  bMat = new THREE.MeshStandardMaterial({ roughness: .85, envMapIntensity: 1.35 });
  bMat.onBeforeCompile = (s) => { bindAtmo(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${V_PARS} varying vec3 vL,vNl,vDim,vC,vR; varying vec2 vK;`)
      .replace('#include <beginnormal_vertex>', `vec3 nl=normal; if(nl.y>.5){ nl=normalize(vec3(0.,iDim.z*.5,sign(nl.z)*max(iDim.w,.0001))); } float nbc=cos(iPos.w), nbs=sin(iPos.w); vec3 objectNormal=vec3(nl.x*nbc+nl.z*nbs,nl.y,-nl.x*nbs+nl.z*nbc);`)
      .replace('#include <begin_vertex>', `${V_MAIN} vec3 transformed=bw; vL=bl; vNl=nl; vDim=iDim.xyz; vC=iCol; vR=iRoof; vK=vec2(iKind.x,mod(iKind.y,10.));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vL,vNl,vDim,vC,vR; varying vec2 vK; float bRough,bMetal; vec3 bEmi,bJit=vec3(0.); float bh(vec3 p){ p=fract(p*vec3(.1031,.1130,.1377)); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }`)
      .replace('#include <map_fragment>', /* glsl */`
      { float k=floor(vK.x+.5), seed=vK.y; vec3 c; bRough=.88; bMetal=0.; bEmi=vec3(0.); float g=texture2D(uNoise,(vL.xy+vL.zz)/9.+seed).a;
        if(vNl.y>.3){ c=vR*mix(.82,1.12,g); if(k<1.5){ float tl=fract(vL.z*3.2); c*=.9+.16*smoothstep(.0,.2,tl); } if(k>1.5&&k<2.5||k>3.5){ vec2 e=vDim.xz*.5-abs(vL.xz); float pa=1.-smoothstep(.35,.5,min(e.x,e.y)); c=mix(c,vC*.8,pa); vec2 q=(vL.xz+vDim.xz*.5)/vec2(9.,7.), qi=floor(q), qf=fract(q); float h1=bh(vec3(qi,seed)), h2=bh(vec3(qi.yx,seed+3.)); vec2 sz=vec2(.16+.22*h2,.14+.2*fract(h1*9.)), qd=abs(qf-.5)-sz; float ins=step(9.,min(vDim.x,vDim.z))*(1.-pa); float ac=step(.80,h1)*ins, in1=step(max(qd.x,qd.y),0.); vec2 sh=abs(qf-.5-vec2(.06,.08))-sz; c=mix(c,c*.45,ac*step(max(sh.x,sh.y),0.)*(1.-in1)); c=mix(c,mix(vec3(.50,.51,.52),vec3(.20,.21,.22),step(.5,fract(qf.x*14.))*.5+step(.5,h2)*.3),ac*in1*.9); float sk=step(h1,.10)*ins*in1; c=mix(c,vec3(.10,.13,.15),sk); bRough=mix(bRough,.12,sk); float pl=texture2D(uNoise,vL.xz/23.+seed*3.).r; c*=mix(.80,1.14,pl); c*=1.-.35*pa*step(.5,fract(seed*7.)); } if(k>2.5&&k<3.5) c*=.88+.14*step(.5,fract(vL.x*.9)); }
        else { float sx=step(.5,abs(vNl.x)); float w=mix(vDim.x,vDim.z,sx); float u=mix(vL.x,vL.z,sx)+w*.5; float v=vL.y; c=vC*mix(.86,1.08,g); float fh=k<1.5?2.75:3.45, bw0=k<.5?3.1:k<1.5?2.35:k<3.5?2.9:1.55; float nb=max(1.,floor(w/bw0)); float bay=w/nb; float cu=u/bay, cv=v/fh; vec2 id=vec2(floor(cu),floor(cv)); vec2 f=vec2(fract(cu),fract(cv));
          float fl=floor(vDim.y/fh+.25); k=floor(vK.x+.5); vec2 fw=fwidth(vec2(u,v))/vec2(bay,fh); float det=1.-smoothstep(.25,.75,max(fw.x,fw.y)); float mw,mh0,mh1; if(k<1.5){ mw=k<.5?.24:.27; mh0=.32; mh1=.80; } else if(k<3.5){ mw=.17; mh0=.24; mh1=.84; } else { mw=.03; mh0=.05; mh1=.965; }
          float ea=fw.x*.7+.004, eb=fw.y*.7+.004; float win=smoothstep(mw-ea,mw+ea,f.x)*smoothstep(mw-ea,mw+ea,1.-f.x)*smoothstep(mh0-eb,mh0+eb,f.y)*(1.-smoothstep(mh1-eb,mh1+eb,f.y))*step(id.y,fl-.5)*step(v,vDim.y); float avg=(1.-2.*mw)*(mh1-mh0);
          if(k>2.5&&k<3.5){ win=0.; avg=0.; c*=.92+.10*smoothstep(.3,.6,abs(fract(u*1.1)-.5)*2.)*det; float dr=step(.25,fract(u/14.))*step(fract(u/14.),.55)*step(v,4.6); c=mix(c,vec3(.30,.32,.35),dr*.8); float st=step(vDim.y-1.2,v); c=mix(c,vR,st*.8); }
          if(k>.5&&k<1.5&&id.y<.5){ float dr=step(.5,fract(id.x*.5+seed))*step(.3,f.x)*step(f.x,.7)*step(f.y,.78); win*=1.-dr; c=mix(c,bh(vec3(id.x,seed,3.))<.5?vec3(.25,.05,.05):vec3(.04,.09,.18),dr*det); }
          if(k<.5&&id.y<.5&&sx<.5){ float dr=step(nb*.5-.5,id.x)*step(id.x,nb*.5+.5)*step(.33,f.x)*step(f.x,.62)*step(f.y,.76); win*=1.-dr; c=mix(c,bh(vec3(seed,2.,3.))<.5?vec3(.35,.06,.05):vec3(.06,.13,.2),dr*det); }
          float shop=0.; if(k>1.5&&k<2.5&&v<4.1){ shop=step(v,3.2)*step(.06,f.x)*step(.25,v); win=shop; avg=.85; float sg=step(3.2,v); c=mix(c,vec3(bh(vec3(id.x,seed,1.)),bh(vec3(id.x,seed,2.)),bh(vec3(id.x,seed,4.)))*.5,sg*.75); }
          float frame=0.; if(k<3.5) { float fx=abs(f.x-.5), fy=(f.y-mh0)/(mh1-mh0); frame=max(1.-smoothstep(.01,.03,fx*bay*.35),1.-smoothstep(.02,.05,abs(fy-.5)))*det*win*(1.-shop); }
          win=mix(avg,win,det); float r1=bh(vec3(id,seed*17.+sx*5.)); float lit=step(r1,k>1.5?.34:.42)*step(.08,uNight); vec3 wc=mix(vec3(1.,.72,.40),vec3(.92,.95,1.),step(.62,bh(vec3(seed,id.yx)))*step(1.5,k)); 
          vec3 glass=k>3.5?vec3(.035,.05,.06):vec3(.028,.032,.038); glass+=.05*step(.75,r1)*step(k,3.5); c=mix(c,glass,win); c=mix(c,vec3(.55),frame*.7); bRough=mix(.88,k>3.5?.05:.10,win*(1.-frame)); bMetal=win*(k>3.5?.94:.22)*(1.-frame); if(k>3.5){ float sp=step(f.y,.24)*det; c=mix(c,mix(vec3(.30,.345,.38),vec3(.38,.37,.34),step(.6,seed))*(.62+.55*vC)*mix(1.,.72,r1*.6),win); c=mix(c,vC*.42,sp*win*.8); float fin=step(.86,fract(cu/4.))*det; c=mix(c,vC*.9,fin*.75); win*=1.-max(sp*.75,fin*.8); } if(k<2.5||k>3.5) bJit=(vec3(bh(vec3(id,seed)),bh(vec3(id.yx,seed+1.)),bh(vec3(id,seed+2.)))-.5)*win*(k>3.5?.035:.07)*det; bEmi=wc*win*mix(.38*.34,lit,det)*uNight*(.16+.30*fract(r1*7.))*(1.-frame*.8); if(shop>.5) bEmi=vec3(1.,.85,.62)*win*uNight*.3;
          if(k>4.5){ float lo=step(v,3.7), top=step(vDim.y-1.3,v); float md=1.-smoothstep(.015,.05,abs(fract(u/1.8)-.5)*-1.+.5); float tr=1.-smoothstep(.03,.07,abs(fract((v-3.7)/2.6)-.5)*-1.+.5); float gl=(1.-lo)*(1.-top); float fr=max(md,tr)*det; vec2 pid=vec2(floor(u/1.8),floor((v-3.7)/2.6)); c=mix(vC*(.94+.06*step(.5,fract(u/3.6))),mix(mix(vec3(.30,.37,.41),vec3(.16,.20,.23),bh(vec3(pid,seed))*.5),vec3(.5),fr*.75),gl); bJit=(vec3(bh(vec3(pid,1.)),bh(vec3(pid.yx,2.)),bh(vec3(pid,3.)))-.5)*gl*.03*det; c=mix(c,vR,top); c*=1.-.30*top*step(v,vDim.y-1.15)*det; c*=mix(1.,1.-.16*step(.965,fract(u/3.6)),top*det); float du=(fract(u/9.)-.86)*9., dv=v, mdl=floor(u/9.); float dr=lo*step(abs(du),1.15)*step(dv,2.55)*step(.08,dv)*(.25+.75*det);
            if(lo>.5){ float seam=max(1.-smoothstep(.012,.03,abs(fract(u/1.2)-.5)*-1.2+.6),1.-smoothstep(.012,.03,abs(v-2.9))); float rib=.5+.5*sin(u*26.2); c*=1.-.35*seam*det; c*=1.-.05*rib*det*step(.5,v); float stn=texture2D(uNoise,vec2(u/5.3+seed,v/19.)).a; c*=mix(.80,1.06,stn); c=mix(c,vec3(.085,.088,.092),step(v,.42)); c=mix(c,vec3(.055,.16,.36),step(3.28,v)*step(v,3.52)*.9); c*=mix(.66,1.,smoothstep(0.,2.2,v));
              float lv=step(bh(vec3(mdl,seed,7.)),.55)*step(2.2,fract(u/9.)*9.)*step(fract(u/9.)*9.,3.9)*step(1.35,v)*step(v,2.45); c=mix(c,vec3(.20,.21,.22)*(.45+.75*step(.45,fract(v*8.))),lv*det);
              float fr2=step(abs(du),1.34)*step(v,2.74)*(1.-step(abs(du),1.15)*step(v,2.55)); c=mix(c,vec3(.52,.53,.54),fr2*det); float sg=step(abs(du),.62)*step(2.98,v)*step(v,3.24); c=mix(c,vec3(.80,.52,.02),sg*det); }
            vec3 dc=vec3(.030,.042,.048); dc=mix(dc,vec3(.44,.45,.46),det*max(1.-smoothstep(.03,.05,abs(du)),max(step(abs(v-1.05),.045)*.8,step(v,.30)))); c=mix(c,dc,dr); bRough=mix(.55,.14,dr); win=gl; float bl=step(.82,bh(vec3(pid,seed+9.)))*gl*(1.-fr)*det; c=mix(c,vec3(.50,.50,.47),bl*.7); bRough=mix(mix(.55,.14,dr),.06,gl*(1.-fr)); bRough=mix(bRough,.5,bl); bMetal=gl*(1.-fr)*(1.-bl)*.92; bEmi=vec3(1.,.86,.66)*uNight*(gl*(1.-fr*.8)*(.045+.05*bh(vec3(floor(u/5.4),floor(v/4.),seed)))+dr*.07); }
          c*=mix(.62,1.,smoothstep(0.,2.5,v)); if(k<3.5) c*=1.-.28*smoothstep(vDim.y-.5,vDim.y,v)*step(k,1.5); }
        diffuseColor.rgb=c; }`)
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+mat3(viewMatrix)*bJit);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=bMetal;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=bEmi;'); };
  bDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); bDepth.onBeforeCompile = (s) => { s.uniforms.uFade = atmoUniforms.uFade; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${V_PARS}`).replace('#include <begin_vertex>', `${V_MAIN} vec3 transformed=bw;`); };
  return bMat;
}
const lin = (v) => { v /= 255; return v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };

/** Collects buildings relative to an origin, then builds a single draw call. */
export class BuildingBatch {
  constructor() { this.a = []; }
  /** kind: 0 house, 1 terrace, 2 masonry block, 3 shed, 4 glass tower. colours are sRGB 0-255 arrays */
  add(x, y, z, w, h, d, rot, kind, col, roof, ridge = 0) { this.a.push(x, y, z, rot, w, h, d, ridge, kind, (Math.abs(x * 13.7 + z * 7.3) % 97) / 97, col[0], col[1], col[2], roof[0], roof[1], roof[2]); return this; }
  get count() { return this.a.length / 16; }
  mesh(ox, oz, shadow = true, fade = false) {
    const n = this.count, a = this.a, P = new Float32Array(n * 4), D = new Float32Array(n * 4), K = new Float32Array(n * 2), C = new Float32Array(n * 3), R = new Float32Array(n * 3); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const o = i * 16, x = a[o] - ox, z = a[o + 2] - oz; P.set([x, a[o + 1], z, a[o + 3]], i * 4); D.set([a[o + 4], a[o + 5], a[o + 6], a[o + 7]], i * 4); K.set([a[o + 8], a[o + 9] + (fade ? 10 : 0)], i * 2); C.set([lin(a[o + 10]), lin(a[o + 11]), lin(a[o + 12])], i * 3); R.set([lin(a[o + 13]), lin(a[o + 14]), lin(a[o + 15])], i * 3); const r = Math.max(a[o + 4], a[o + 6]); x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r); y0 = Math.min(y0, a[o + 1]); y1 = Math.max(y1, a[o + 1] + a[o + 5] + a[o + 7]); }
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n; g.setIndex(BASE.i); g.setAttribute('position', BASE.p); g.setAttribute('normal', BASE.n); g.setAttribute('aRidge', BASE.r);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iDim', new THREE.InstancedBufferAttribute(D, 4)); g.setAttribute('iKind', new THREE.InstancedBufferAttribute(K, 2)); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(C, 3)); g.setAttribute('iRoof', new THREE.InstancedBufferAttribute(R, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    const m = new THREE.Mesh(g, buildingMaterial()); m.customDepthMaterial = bDepth; m.castShadow = shadow; m.receiveShadow = true; m.position.set(ox, 0, oz); return m;
  }
}

// ---- trees --------------------------------------------------------------------
function treeAtlas() { // top row: side views; bottom row: crowns seen from above. columns: oak, ash, conifer, bush
  const S = 512, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2; const x = c.getContext('2d'), r = rng(5);
  const clump = (X, Y, R, l, base, n = 110, sq = .8) => { for (let i = 0; i < n; i++) { const a = r() * 6.283, q = Math.sqrt(r()), dx = Math.cos(a) * q, dy = Math.sin(a) * q; const k = l * (.80 + .34 * (-dy * .8 - dx * .25) + (r() - .5) * .34), w = (r() - .5) * 16; x.fillStyle = `rgb(${Math.max(0, base[0] * k + w) | 0},${Math.max(0, base[1] * k + w * .6) | 0},${Math.max(0, base[2] * k) | 0})`; x.beginPath(); x.ellipse(X + dx * R, Y + dy * R * sq, r.range(2, 5.2), r.range(1.3, 3.2), r() * 3.1, 0, 7); x.fill(); } };
  const crown = (k, row, lobes, base, n, R0, R1) => { const pts = []; for (let i = 0; i < n; i++) { const L = lobes[r.int(0, lobes.length - 1)], a = r() * 6.283, q = Math.pow(r(), .42); pts.push([L[0] + Math.cos(a) * L[2] * q, L[1] + Math.sin(a) * L[3] * q, r()]); } const ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys); pts.sort((a, b) => a[2] - b[2]); pts.forEach((p, i) => { const d = i / n, up = row ? .5 : 1 - (p[1] - y0) / (y1 - y0); clump(k * S + p[0], row * S + p[1], r.range(R0, R1), .52 + d * .46 + up * .20, base); }); };
  const trunk = (k, w, top, col = '#4b4034') => { x.fillStyle = col; x.beginPath(); x.moveTo(k * S + 256 - w, S); x.lineTo(k * S + 256 + w, S); x.lineTo(k * S + 256 + w * .5, top); x.lineTo(k * S + 256 - w * .5, top); x.fill(); x.strokeStyle = col; x.lineCap = 'round'; for (let i = 0; i < 9; i++) { x.lineWidth = r.range(2, w * .5); x.beginPath(); x.moveTo(k * S + 256, top + r.range(0, 120)); x.quadraticCurveTo(k * S + 256 + r.range(-50, 50), top - 20, k * S + 256 + r.range(-150, 150), top - r.range(40, 160)); x.stroke(); } };
  const OAK = [112, 132, 52], ASH = [134, 150, 66], CON = [62, 86, 50], BUSH = [104, 124, 50];
  trunk(0, 15, 300); crown(0, 0, [[256, 230, 180, 130], [176, 190, 110, 90], [340, 190, 110, 90], [256, 120, 120, 90], [130, 290, 80, 60], [384, 280, 84, 60]], OAK, 210, 26, 46);
  trunk(1, 12, 300, '#6a6256'); crown(1, 0, [[256, 270, 130, 130], [230, 160, 100, 110], [300, 130, 76, 90], [190, 300, 80, 80], [320, 290, 90, 80]], ASH, 170, 24, 42);
  trunk(2, 11, 120, '#453629'); for (let i = 0; i < 60; i++) { const t = i / 60, y = 24 + t * 440, w = 10 + t * 150; for (let m = 0; m < 3 + t * 9; m++) { const px = (r() * 2 - 1) * w; clump(2 * S + 256 + px, y + Math.abs(px) * .22, 9 + t * 11, .5 + r() * .45, CON, 34, .55); } }
  crown(3, 0, [[256, 400, 210, 92], [170, 360, 110, 90], [350, 356, 120, 94], [256, 330, 120, 80]], BUSH, 190, 24, 42);
  crown(0, 1, [[256, 256, 190, 190], [180, 190, 90, 90], [340, 320, 90, 90], [330, 180, 90, 80]], OAK, 230, 28, 46); crown(1, 1, [[256, 256, 160, 160], [200, 300, 90, 90], [320, 210, 90, 90]], ASH, 190, 26, 42); crown(3, 1, [[256, 256, 200, 190]], BUSH, 200, 26, 42);
  for (let i = 0; i < 46; i++) { const a = i * 2.4, q = Math.sqrt(1 - i / 46) * 175; clump(2 * S + 256 + Math.cos(a) * q, S + 256 + Math.sin(a) * q, 30 - i * .3, .55 + i * .011, CON, 80); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
let tMat, tDepth; const TBASE = (() => { const p = [], u = [], n = [], ix = []; for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, c = Math.cos(a) * .5, s = Math.sin(a) * .5, o = k * 4; p.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s); u.push(0, 1, 1, 1, 1, 2, 0, 2); n.push(-c * 1.5, .1, -s * 1.5, c * 1.5, .1, s * 1.5, c * 1.1, .9, s * 1.1, -c * 1.1, .9, -s * 1.1); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  for (const [y, k] of [[.52, 1], [.74, .72]]) { const o = p.length / 3, h = .5 * k; p.push(-h, y, h, h, y, h, h, y, -h, -h, y, -h); u.push(0, 0, 1, 0, 1, 1, 0, 1); n.push(-.5, .9, .5, .5, .9, .5, .5, .9, -.5, -.5, .9, -.5); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  return { p: new THREE.Float32BufferAttribute(p, 3), u: new THREE.Float32BufferAttribute(u, 2), n: new THREE.Float32BufferAttribute(n, 3), i: ix }; })();
const T_PARS = '#include <common>\nattribute vec4 iPos; attribute vec2 iK; uniform vec4 uFade; varying float vT; varying float vTy;\n#define TK mod(iK.x,8.)', T_UV = '#include <uv_vertex>\n vMapUv=vec2((uv.x*.97+.015+floor(TK+.5))*.25,uv.y*.5*.994+.003);';
const T_POS = 'float ta=iK.y*6.283; float tw=iPos.w*(TK>1.5&&TK<2.5?.62:TK>2.5?1.25:1.08)*(.88+.24*fract(iK.y*7.3)); vec3 tp=vec3(position.x*cos(ta)+position.z*sin(ta),position.y,-position.x*sin(ta)+position.z*cos(ta))*vec3(tw,iPos.w,tw); if(TK>2.5) tp.y*=.72; if(iK.x>7.) tp*=1.-smoothstep(uFade.w*.82,uFade.w*.98,distance((modelMatrix*vec4(iPos.xyz,1.)).xz,uFade.xy)); vec3 transformed=tp+iPos.xyz; vT=iK.y; vTy=position.y;';
export function treeMaterial() {
  if (tMat) return tMat; const map = treeAtlas(); tMat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 1, alphaTest: .42, envMapIntensity: 1.35 });
  tMat.onBeforeCompile = (s) => { bindAtmo(s, true); s.vertexShader = s.vertexShader.replace('#include <common>', T_PARS).replace('#include <uv_vertex>', T_UV)
      .replace('#include <beginnormal_vertex>', 'float na=iK.y*6.283; vec3 objectNormal=normalize(vec3(normal.x*cos(na)+normal.z*sin(na),normal.y,-normal.x*sin(na)+normal.z*cos(na)));')
      .replace('#include <begin_vertex>', T_POS);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT; varying float vTy;').replace('#include <alphatest_fragment>', 'float tl=length(vAtmoRel); diffuseColor.a*=1.+min(tl*.0013,1.5); if(diffuseColor.a<.42) discard; diffuseColor.a=1.; diffuseColor.rgb*=mix(vec3(.95,1.16,.80),vec3(1.75,1.60,1.12),vT)*mix(.78,1.05,smoothstep(.1,.85,vTy));').replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n { vec3 sd=normalize(mat3(viewMatrix)*uSunD.xyz); float bk=pow(max(0.,dot(normalize(-vViewPosition),sd)*.5+.5),3.)*step(0.,uSunD.y); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.1,1.,.5)*atmoSky(normalize(uSunD.xyz+vec3(0.,.02,0.)))*bk*.05; }'); };
  tDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .4, side: THREE.DoubleSide }); tDepth.onBeforeCompile = (s) => { s.uniforms.uFade = atmoUniforms.uFade; s.vertexShader = s.vertexShader.replace('#include <common>', T_PARS).replace('#include <uv_vertex>', T_UV).replace('#include <begin_vertex>', T_POS); };
  return tMat;
}
export function treeMesh(arr, ox, oz, fade = false) { // arr: x,y,z,scale,kind,rand
  const n = arr.length / 6, P = new Float32Array(n * 4), K = new Float32Array(n * 2); let y0 = 1e9, y1 = -1e9, R = 0; for (let i = 0; i < n; i++) { const o = i * 6, x = arr[o] - ox, z = arr[o + 2] - oz; P.set([x, arr[o + 1] - .3, z, arr[o + 3]], i * 4); K.set([arr[o + 4] + (fade ? 8 : 0), arr[o + 5]], i * 2); y0 = Math.min(y0, arr[o + 1]); y1 = Math.max(y1, arr[o + 1] + arr[o + 3]); R = Math.max(R, x * x + z * z); }
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n; g.setIndex(TBASE.i); g.setAttribute('position', TBASE.p); g.setAttribute('normal', TBASE.n); g.setAttribute('uv', TBASE.u); g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iK', new THREE.InstancedBufferAttribute(K, 2)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (y0 + y1) / 2, 0), Math.sqrt(R) + (y1 - y0) / 2 + 20);
  const m = new THREE.Mesh(g, treeMaterial()); m.customDepthMaterial = tDepth; m.castShadow = true; m.receiveShadow = true; m.position.set(ox, 0, oz); return m;
}
