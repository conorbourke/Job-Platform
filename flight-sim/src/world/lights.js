// Point lights drawn as glowing sprites: runway/taxi/approach lighting, PAPI, beacons, aircraft strobes, street lamps.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
export const LM = { OMNI: 0, DIR: 1, PAPI: 2, SEQ: 3, BLINK: 4, UNI: 5 };
const VS = /* glsl */`attribute vec3 aCol; attribute vec4 aP; attribute vec4 aD; varying vec3 vC; ${ATMO_GLSL}
uniform float uT,uPx,uDay; 
void main(){ vec4 w=modelMatrix*vec4(position,1.); vec3 rel=cameraPosition-w.xyz; float d=length(rel); vec3 v=rel/d; float I=aP.y; int m=int(aP.x+.5); vec3 c=aCol; vec3 dir=normalize(mat3(modelMatrix)*aD.xyz);
  if(m==1){ float k=abs(dot(v,dir)); I*=.15+.85*smoothstep(.55,.96,k); } if(m==5){ float k=dot(v,dir); I*=smoothstep(.1,.85,k); }
  if(m==2){ float f=dot(normalize(vec3(v.x,0.,v.z)),dir); float a=degrees(asin(clamp(v.y,-1.,1.))); c=mix(vec3(1.,.02,.01),vec3(1.,.97,.9),smoothstep(aD.w-.05,aD.w+.05,a)); I*=smoothstep(.2,.8,f); }
  if(m==3){ float ph=fract(uT*1.9); float k=dot(v,dir); I*=(1.-smoothstep(.0,.05,abs(ph-aD.w)))*smoothstep(.0,.7,k); } if(m==4){ float ph=fract(uT*aP.w+aD.w); I*=step(ph,.09)+.0; }
  gl_Position=projectionMatrix*viewMatrix*w; float s=aP.z*uPx/max(d,1.); float ms=(m==0?1.6:2.1)*(1.+.35*uNight); gl_PointSize=clamp(s,ms,64.); float fade=min(1.,s/ms); fade=mix(pow(fade,.42),1.,0.); float T=exp(-uHaze.x*d*.55); vC=c*I*fade*T*mix(1.9,uDay,1.-uNight); if(I<.004) gl_Position=vec4(2.,2.,2.,1.); }`;
const FS = /* glsl */`varying vec3 vC; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.) discard; float g=exp(-r*7.)*.6+1.1*exp(-r*50.); gl_FragColor=vec4(vC*g*(1.-r)*(1.-r),0.); }`;
let mat; export function lightMaterial() { return mat || (mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { ...atmoUniforms, uT: { value: 0 }, uPx: { value: 1 }, uDay: { value: .5 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false })); }
export class LightSet {
  constructor() { this.p = []; this.c = []; this.a = []; this.d = []; }
  /** color linear rgb, size in metres, intensity */
  add(x, y, z, col, size = 2, I = 1, mode = 0, dir = [0, 0, 1], w = 0, rate = 1) { this.p.push(x, y, z); this.c.push(...col); this.a.push(mode, I, size, rate); this.d.push(...dir, w); return this; }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aP', new THREE.Float32BufferAttribute(this.a, 4)); g.setAttribute('aD', new THREE.Float32BufferAttribute(this.d, 4)); const m = new THREE.Points(g, lightMaterial()); m.renderOrder = 20; m.frustumCulled = false; return m; }
}
/** Rewritable pool for moving lights (aircraft, vehicles). World coordinates relative to a floating origin. */
export class DynamicLights {
  constructor(scene, n = 900) { this.n = n; const s = new LightSet(); for (let i = 0; i < n; i++) s.add(0, 0, 0, [0, 0, 0]); this.m = s.build(); this.g = this.m.geometry; for (const k of ['position', 'aCol', 'aP', 'aD']) this.g.attributes[k].setUsage(THREE.DynamicDrawUsage); this.i = 0; scene.add(this.m); this.o = new THREE.Vector3(); }
  begin(cam) { this.i = 0; this.o.set(Math.round(cam.x / 500) * 500, 0, Math.round(cam.z / 500) * 500); this.m.position.copy(this.o); }
  add(x, y, z, col, size, I, mode = 0, dir = null, w = 0, rate = 1) { if (this.i >= this.n || I <= 0) return; const i = this.i++, a = this.g.attributes; a.position.setXYZ(i, x - this.o.x, y, z - this.o.z); a.aCol.setXYZ(i, col[0], col[1], col[2]); a.aP.setXYZW(i, mode, I, size, rate); if (dir) a.aD.setXYZW(i, dir[0], dir[1], dir[2], w); else a.aD.setXYZW(i, 0, 0, 1, w); }
  end() { this.g.setDrawRange(0, this.i); for (const k of ['position', 'aCol', 'aP', 'aD']) this.g.attributes[k].needsUpdate = true; }
}
