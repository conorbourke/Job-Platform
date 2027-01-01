// Quadtree LOD terrain with a splat shader (warped class lookup -> tile array) plus motorways, rivers and beaches from distance fields.
import * as THREE from 'three';
import { heightAt, BX, BN, W, H, CELL, WORLD, cls, urban, TILE, WARP_AMP, WARP_SCALE, bakeLinesTexture, L } from './geo.js';
import { clamp, sat } from '../core/math.js';
import { bindAtmo } from './atmosphere.js';
import { detailTexture, DETAIL_GLSL } from './detail.js';

const RES = 32;
const IDX = (() => { const n = RES + 3, a = []; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const q = j * n + i; if ((i + j) & 1) a.push(q, q + n, q + 1, q + 1, q + n, q + n + 1); else a.push(q, q + n, q + n + 1, q, q + n + 1, q + 1); } return new THREE.BufferAttribute(new Uint16Array(a), 1); })();

export function makeTerrainMaterial(ground, tex) {
  const cd = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) { cd[i * 4] = cls[i]; cd[i * 4 + 1] = sat(urban[i]) * 255; cd[i * 4 + 3] = 255; }
  const ct = new THREE.DataTexture(cd, W, H, THREE.RGBAFormat); ct.minFilter = ct.magFilter = THREE.NearestFilter; ct.needsUpdate = true;
  const ln = bakeLinesTexture(); const lt = new THREE.DataTexture(ln.data, ln.w, ln.h, THREE.RGBAFormat); lt.minFilter = lt.magFilter = THREE.LinearFilter; lt.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.userData.u = { tGround: { value: ground }, tCls: { value: ct }, tLines: { value: lt }, uWet: { value: 0 }, uTime: { value: 0 }, tDet: { value: detailTexture() } };
  m.onBeforeCompile = (s) => { bindAtmo(s); Object.assign(s.uniforms, m.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz; vNw=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vNw; ${DETAIL_GLSL} uniform sampler2DArray tGround; vec2 gDN; uniform sampler2D tCls, tLines; uniform float uWet,uTime; float gRough, gGlow, gWater; vec3 gBump;`)
      .replace('#include <map_fragment>', `
      { vec2 p=vec2(vW.x,-vW.z); vec2 nuv=p/${WARP_SCALE.toFixed(1)}; vec4 wn=textureLod(uNoise,nuv,0.); vec2 wp=p+(wn.rg-.5)*${WARP_AMP.toFixed(1)}; vec2 cuv=(wp-vec2(${BX}.,${BN}.))/${CELL}.; vec2 csz=vec2(${W}.,${H}.);
        vec4 ci=texelFetch(tCls,ivec2(clamp(floor(cuv),vec2(0.),csz-1.)),0); float layer=floor(ci.r*255.+.5);
        vec2 guv=p/${TILE}.; vec4 g=texture(tGround,vec3(guv,layer)); float dist=length(vAtmoRel); float fw=max(fwidth(p.x),fwidth(p.y));
        vec3 alb=g.rgb; gGlow=g.a; if(layer>5.5&&layer<11.5) alb*=vec3(1.42,1.30,1.14); gRough=.95; gWater=0.; gBump=vec3(0.);
        float mac=texture2D(uNoise,p/5300.).r, mac2=texture2D(uNoise,p/890.).a; alb*=mix(.68,1.08,mac)*mix(.88,1.10,mac2); alb=mix(alb,alb*vec3(1.10,1.02,.86),smoothstep(.45,.8,texture2D(uNoise,p/9100.+.4).g)*.7);
        // close-up grass and grit
        float soil=smoothstep(-.005,.03,alb.r-alb.g); float dv0,dv1=1.; vec2 n0,n1=vec2(0.); dv0=detail(p,0.,dist,n0); if(soil>.01) dv1=detail(p,1.,dist,n1); alb*=mix(dv0,dv1,soil); gDN=mix(n0,n1,soil)*.75; { float gv=(1.-smoothstep(900.,4200.,dist))*(1.-soil); if(gv>.01){ vec4 a1=textureLod(uNoise,p/43.+.21,0.), a2=textureLod(uNoise,p/12.7+.67,0.); float u1=a1.g*.55+a2.a*.45; alb*=mix(1.,mix(.72,1.26,u1),gv); alb=mix(alb,alb*vec3(1.28,1.08,.70),smoothstep(.52,.80,a1.a*.6+a2.r*.4)*.55*gv); alb=mix(alb,alb*vec3(.74,.86,.72),smoothstep(.60,.82,a1.r*.5+a2.g*.5)*.6*gv); } } alb=mix(alb,alb*vec3(1.25,1.06,.62),smoothstep(.95,1.5,dv0)*(1.-soil)*.35);
        float slope=1.-normalize(vNw).y; float hgt=vW.y; 
        // uplands: rough grass, bracken and heather with peat hags, bare rock only where it is really steep
        if(hgt>110.){ float up=smoothstep(150.,360.,hgt+(mac-.5)*190.+(mac2-.5)*70.); vec4 h1=textureLod(uNoise,p/1330.+.13,0.), h2=textureLod(uNoise,p/261.+.71,0.), h3=textureLod(uNoise,p/61.,0.);
          vec3 moor=mix(vec3(.118,.132,.052),vec3(.150,.112,.070),smoothstep(.34,.66,h1.r*.6+h2.g*.4)); moor=mix(moor,vec3(.118,.082,.078),smoothstep(.50,.74,h1.g*.55+h2.a*.45)*smoothstep(260.,470.,hgt)); moor*=mix(.74,1.24,h2.r*.5+h3.a*.5); moor=mix(moor,vec3(.062,.048,.038),smoothstep(.66,.78,h2.a*.6+h3.g*.4)*.55);
          float rk=smoothstep(.20,.40,slope+(h2.r-.5)*.20+(h3.a-.5)*.10)*smoothstep(200.,420.,hgt); vec3 rock=mix(vec3(.135,.128,.118),vec3(.255,.245,.228),h3.r*.55+h2.g*.45); alb=mix(alb,moor*mix(.9,1.1,dv0),up*.92); alb=mix(alb,rock,rk*.72);
          vec2 e=vec2(14.,0.); vec2 gq=p/620.; float gk=up*smoothstep(.03,.14,slope)*(1.-smoothstep(9000.,26000.,dist)); gDN+=vec2(textureLod(uNoise,gq-e.xy/620.,0.).g-textureLod(uNoise,gq+e.xy/620.,0.).g,-(textureLod(uNoise,gq-e.yx/620.,0.).g-textureLod(uNoise,gq+e.yx/620.,0.).g))*gk*2.6; }
        // shore
        float bn=(mac2-.5)*1.6; float sand=(1.-smoothstep(1.7,3.1,hgt+bn*.7))*(1.-smoothstep(.18,.3,slope)); if(layer<5.5||layer>12.5) { alb=mix(alb,vec3(.50,.43,.31)*mix(.85,1.1,mac2),sand*(layer>12.5?0.:1.)); gGlow*=1.-sand; } alb=mix(alb,alb*.45,1.-smoothstep(.25,.95,hgt));
        // distance-field lines
        vec2 luv=(p-vec2(${BX}.,${BN}.))/vec2(${(ln.w * 24)}.,${(ln.h * 24)}.); vec4 ln=texture2D(tLines,luv); float aa=max(fw,.35);
        float un=ln.a*85., sg=abs(ln.b*255.-128.)/3., rd1=un<19.?sg:max(un,sg), rmin=rd1-4.4; float minor=1.-smoothstep(-aa,aa,rmin); float isA=step(12.5,layer); minor*=1.-isA*step(-900.,-dist); { vec3 mc=vec3(.118,.118,.122)*mix(.86,1.14,mac2)*mix(1.,dv0,.25); float lk=clamp(.26/aa,0.,1.), lw=max(.14,aa*.55); mc=mix(mc,vec3(.62),((1.-smoothstep(lw*.5,lw,rd1))*.8+(1.-smoothstep(lw*.5,lw,abs(rd1-3.7)))*.6)*lk); alb=mix(alb,alb*vec3(.86,.82,.70),(1.-smoothstep(0.,2.6+aa,rmin))*.6); alb=mix(alb,mc,minor*.97); } 
        float ms=abs(ln.r*255.-128.)/3., md=un<19.?ms:max(un,ms); float mway=1.-smoothstep(13.-aa,13.+aa,md); if(mway>0.){ vec3 rc=vec3(.10,.10,.108)*mix(.85,1.15,mac2); float med=1.-smoothstep(1.5-aa*.3,1.5+aa,md); rc=mix(rc,vec3(.16,.19,.08),med); float lw=max(.16,aa*.55), lk=clamp(.3/aa,0.,1.); float ls=(1.-smoothstep(lw*.5,lw,abs(md-2.4)))+(1.-smoothstep(lw*.5,lw,abs(md-9.9)))+(1.-smoothstep(lw*.5,lw,abs(md-6.1)))*.6; rc=mix(rc,vec3(.72),min(ls,1.)*lk); alb=mix(alb,rc,mway); gGlow=mix(gGlow,.24+.5*exp(-md*.25),mway); gRough=mix(gRough,.75,mway);} 
        gGlow=max(gGlow*(1.-minor),minor*.28*(ci.g+.25));
        float rv=(ln.g*255.-80.)/2.; gWater=(1.-smoothstep(-aa,aa,rv))*smoothstep(.3,1.,hgt); float bank=(1.-smoothstep(0.,7.+aa,rv))*(1.-gWater); alb=mix(alb,alb*.62,bank*.8);
        if(gWater>0.){ vec3 V=normalize(vAtmoRel); vec3 N=normalize(vec3((texture2D(uNoise,p/23.+uTime*.01).rg-.5)*.10,1.).xzy); vec3 R=reflect(V,N); R.y=abs(R.y); float F=.02+.98*pow(1.-max(0.,-dot(V,N)),5.); alb=mix(alb,vec3(.018,.028,.022),gWater); gRough=mix(gRough,1.,gWater); gBump=atmoSky(R)*F*gWater; }
        alb*=1.-.28*uWet*(1.-gWater); gRough=mix(gRough,.55,uWet*.6);
        gDN*=1.-minor-mway*(1.-minor); diffuseColor.rgb*=alb; }`)
      .replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*normalize(normalize(vNw)+vec3(gDN.x,0.,gDN.y)));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gBump+vec3(1.,.66,.32)*gGlow*gGlow*uNight*.17;');
  };
  return m;
}

export class Terrain {
  constructor(scene, mat, q) {
    this.scene = scene; this.mat = mat; this.nodes = new Map(); this.lod = q.terrainLod; this.queue = []; this.group = new THREE.Group(); scene.add(this.group);
    this.cx = (WORLD.x0 + WORLD.x1) / 2; this.cz = -(WORLD.n0 + WORLD.n1) / 2; this.root = 131072 / 2; this.pool = []; this.frame = 0; this.built = 0;
  }
  build(x0, z0, size) {
    const n = RES + 3, s = size / RES, hs = new Float32Array((n + 2) * (n + 2)), pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), w = n + 2;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) hs[j * w + i] = heightAt(x0 + (i - 2) * s, z0 + (j - 2) * s);
    let lo = 1e9, hi = -1e9; const skirt = size * 0.03 + 4;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * n + i, h = hs[(j + 1) * w + i + 1], edge = i === 0 || j === 0 || i === n - 1 || j === n - 1; const ci = clamp(i - 1, 0, RES), cj = clamp(j - 1, 0, RES);
      const he = edge ? hs[(cj + 2) * w + ci + 2] - skirt : h; pos[q * 3] = ci * s; pos[q * 3 + 1] = he; pos[q * 3 + 2] = cj * s; if (!edge) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
      const a = (edge ? (cj + 2) * w + ci + 2 : (j + 1) * w + i + 1), nx = hs[a - 1] - hs[a + 1], nz = hs[a - w] - hs[a + w], l = Math.hypot(nx, 2 * s, nz); nor[q * 3] = nx / l; nor[q * 3 + 1] = 2 * s / l; nor[q * 3 + 2] = nz / l; }
    const g = new THREE.BufferGeometry(); g.setIndex(IDX); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.71, (hi - lo) / 2 + skirt));
    const m = new THREE.Mesh(g, this.mat); m.position.set(x0, 0, z0); m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); m.userData.hi = hi; m.visible = false; this.group.add(m); this.built++;
    return m;
  }
  /** budget = max tiles to build this call */
  update(cam, budget) {
    this.frame++; const want = []; this.left = budget; const px = cam.x, py = cam.y, pz = cam.z;
    const get = (x0, z0, size) => { const k = `${size}|${x0}|${z0}`; let n = this.nodes.get(k); if (!n) { if (this.left <= 0) return null; this.left--; n = { mesh: this.build(x0, z0, size), k }; this.nodes.set(k, n); } n.used = this.frame; return n; };
    const visit = (x0, z0, size) => { // returns list of meshes covering this square, or null when not ready
      const dx = Math.max(x0 - px, 0, px - x0 - size), dz = Math.max(z0 - pz, 0, pz - z0 - size), d = Math.hypot(dx, dz, Math.max(0, py - 300) * 0.8);
      if (size > 1024 && d < size * this.lod) { const h = size / 2, parts = []; let ok = true; for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) { const r = visit(x0 + a, z0 + b, h); if (!r) ok = false; else parts.push(...r); } if (ok) return parts; }
      const n = get(x0, z0, size); return n ? [n] : null; };
    const R = this.root, out = []; for (let j = -1; j < 1; j++) for (let i = -1; i < 1; i++) { const r = visit(this.cx + i * R, this.cz + j * R, R); if (r) out.push(...r); }
    for (const n of this.shown || []) n.mesh.visible = false; for (const n of out) n.mesh.visible = true; this.shown = out;
    if (this.nodes.size > 900) for (const [k, n] of this.nodes) if (this.frame - n.used > 400) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); this.nodes.delete(k); }
    return this.left;
  }
}
