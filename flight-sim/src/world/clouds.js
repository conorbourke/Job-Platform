// Ray-marched volumetric cloud layer, rendered at reduced resolution and composited with depth.
import * as THREE from 'three';
import { FSPass, ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { hash2, sat } from '../core/math.js';

function worley3(size, cells, seed) { // tileable inverted worley
  const out = new Float32Array(size ** 3), pts = []; const H = (i, s) => hash2(i, s, seed);
  for (let i = 0; i < cells ** 3; i++) pts.push(H(i, 1), H(i, 2), H(i, 3));
  let q = 0; const k = cells / size;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const fx = x * k, fy = y * k, fz = z * k, ix = fx | 0, iy = fy | 0, iz = fz | 0; let m = 9;
    for (let c = -1; c <= 1; c++) { const cz = (iz + c + cells) % cells; for (let b = -1; b <= 1; b++) { const cy = (iy + b + cells) % cells; for (let a = -1; a <= 1; a++) { const cx = (ix + a + cells) % cells, p = (cz * cells * cells + cy * cells + cx) * 3; const dx = ix + a + pts[p] - fx, dy = iy + b + pts[p + 1] - fy, dz = iz + c + pts[p + 2] - fz, d = dx * dx + dy * dy + dz * dz; if (d < m) m = d; } } }
    out[q++] = 1 - Math.min(1, Math.sqrt(m)); }
  return out;
}
function value3(size, f, seed) { const out = new Float32Array(size ** 3); let q = 0; const s = (t) => t * t * (3 - 2 * t), h = (x, y, z) => hash2((x % f) + (y % f) * 57, (z % f) * 131 + 7, seed);
  for (let z = 0; z < size; z++) { const fz = z * f / size, iz = fz | 0, wz = s(fz - iz); for (let y = 0; y < size; y++) { const fy = y * f / size, iy = fy | 0, wy = s(fy - iy); for (let x = 0; x < size; x++) { const fx = x * f / size, ix = fx | 0, wx = s(fx - ix); const l = (a, b, t) => a + (b - a) * t;
    out[q++] = l(l(l(h(ix, iy, iz), h(ix + 1, iy, iz), wx), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), wx), wy), l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), wx), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), wx), wy), wz); } } } return out; }
function tex3(size, rg) { const t = new THREE.Data3DTexture(rg, size, size, size); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; }
function bakeNoise() {
  const S = 64, w1 = worley3(S, 4, 1), w2 = worley3(S, 8, 2), w3 = worley3(S, 16, 3), v1 = value3(S, 4, 4), v2 = value3(S, 8, 5), v3 = value3(S, 16, 6), d = new Uint8Array(S ** 3 * 2);
  for (let i = 0; i < S ** 3; i++) { const p = v1[i] * .55 + v2[i] * .3 + v3[i] * .15, w = w1[i] * .6 + w2[i] * .28 + w3[i] * .12; d[i * 2] = sat(w * .72 + p * .42 - .1) * 255; d[i * 2 + 1] = sat(w2[i] * .55 + w3[i] * .45) * 255; }
  return tex3(S, d);
}

const FS = /* glsl */`
precision highp float; precision highp sampler3D; varying vec2 vUv; ${ATMO_GLSL}
uniform sampler2D tDepth; uniform sampler3D tVol; uniform mat4 uIP, uCW; uniform vec3 uSunC, uAmbT, uAmbB, uLDir; uniform vec2 uRes; uniform float uRev, uNear, uFar, uTime, uFlash, uDens, uCirc;
#ifndef STEPS
#define STEPS 48
#endif
float cov(vec2 xz){ return atmoCover(xz); }
float density(vec3 p, float hi){ float h=(p.y-uCld.y)/(uCld.z-uCld.y); if(h<0.||h>1.) return 0.; float c=cov(p.xz); if(c<.02) return 0.;
  vec3 q=p+vec3(uCldOff.x,0.,uCldOff.y); float top=.35+.65*c; float g=smoothstep(0.,.10,h)*smoothstep(top,top*.45,h); g=mix(g,smoothstep(0.,.05,h)*smoothstep(1.,.7,h),uHaze.w);
  vec4 n=textureLod(tVol,q/vec3(5200.,4200.,5200.),0.); float d=n.r*1.15-(1.-c*g*1.05); if(d<=0.) return 0.;
  if(hi>.01){ float e=textureLod(tVol,q/930.+vec3(0.,uTime*.0012,0.),0.).g*.65+textureLod(tVol,q/290.,0.).g*.35; d-=(1.-e)*.36*hi*(1.-smoothstep(.0,.62,d)); }
  return max(d,0.)*uDens; }
float hg(float m,float g){ float g2=g*g; return .0795775*(1.-g2)/pow(1.+g2-2.*g*m,1.5); }
void main(){
  float z=texture2D(tDepth,vUv).r; vec4 vp=uIP*vec4(vUv*2.-1.,uRev>.5?.5:0.,1.); vec3 rv=normalize(vp.xyz/vp.w); 
  float dist; if(uRev>.5) dist=z<=0.?1e7:uNear*uFar/(uNear+z*(uFar-uNear)); else dist=z>=1.?1e7:uNear*uFar/(uFar-z*(uFar-uNear)); dist/=-rv.z;
  vec3 rd=normalize(mat3(uCW)*rv), ro=uCW[3].xyz;
  float t0,t1; if(abs(rd.y)<1e-4){ if(ro.y<uCld.y||ro.y>uCld.z) { gl_FragColor=vec4(0.,0.,0.,1.); return; } t0=0.; t1=60000.; }
  else { float a=(uCld.y-ro.y)/rd.y,b=(uCld.z-ro.y)/rd.y; t0=max(0.,min(a,b)); t1=max(a,b); }
  t1=min(t1,min(dist,52000.)); if(t1<=t0||uCld.x<.02){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
  float mu=dot(rd,uLDir); float ph=mix(hg(mu,.72),hg(mu,-.22),.42)+.06; 
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uCirc);
  float span=(uCld.z-uCld.y); float st=max((t1-t0)/float(STEPS),min(span/22.,90.)); float t=t0; float T=1.; vec3 C=vec3(0.); float wd=0.,ws=0.;
  float grow=1.+.9/float(STEPS); float base=min(st,span/16.); float lenReach=base*(pow(1.055,float(STEPS))-1.)/.055; float scale=max(1.,(t1-t0)/lenReach); float stp=base*scale;
  bool fine=false; int em=0; t+=stp*jit;
  for(int i=0;i<STEPS+STEPS/2;i++){ if(t>t1||T<.02) break; vec3 p=ro+rd*t; float ds=stp*(fine?.25:1.); float d=density(p,1.-smoothstep(6000.,24000.,t)*.8);
    if(!fine){ if(d>.001){ fine=true; em=0; t=max(t0,t-stp*.75); } else { t+=stp; stp*=1.055; } continue; }
    if(d>.001){ em=0; float od=0.; float ls=70.; vec3 lp=p; for(int k=0;k<LSTEPS;k++){ lp+=uLDir*ls; od+=density(lp,0.)*ls; ls*=1.7; }
      float h=clamp((p.y-uCld.y)/span,0.,1.); float ex=d*.040; float bt=exp(-od*.030)*.72+exp(-od*.0075)*.28; float pw=1.-.6*exp(-d*9.);
      vec3 L=uSunC*ph*bt*pw*4.6+mix(uAmbB,uAmbT,h*.8+.2)*(.42+.58*h)+vec3(.8,.85,1.)*uFlash*exp(-length(p.xz-ro.xz)*.0001);
      float tr=exp(-ex*ds); C+=T*(1.-tr)*L; wd+=T*(1.-tr)*t; ws+=T*(1.-tr); T*=tr; } else if(++em>5) fine=false;
    t+=ds; stp*=fine?1.012:1.; }
  if(uHaze.w>.3&&ro.y<uCld.y&&rd.y>.02){ vec2 q=ro.xz+rd.xz*((uCld.y-ro.y)/rd.y)+uCldOff.xy; float a=texture2D(uNoise,q/5200.).r, b=texture2D(uNoise,q/vec2(1500.,2100.)+a*.35).g, e=texture2D(uNoise,q/520.+b*.3).a; float m=smoothstep(.22,.80,a*.42+b*.40+e*.18); C*=mix(1.,mix(.46,1.34,m),smoothstep(.3,.85,uHaze.w)); }   // ragged, lumpy base under a solid overcast
  if(ws>0.){ vec3 rel=rd*(wd/ws); vec3 f=atmoFog(C/max(ws,1e-4),rel); C=f*ws; }
  gl_FragColor=vec4(C,T); }`;

const RS = /* glsl */`precision highp float; varying vec2 vUv; ${ATMO_GLSL} uniform sampler2D tCur,tHis; uniform mat4 uIP,uCW,uPVP; uniform vec2 uPx; uniform float uRev,uK;
void main(){ vec4 c=texture2D(tCur,vUv), m1=c, m2=c*c, bl=c*.25; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ if(x==0&&y==0) continue; vec4 s=texture2D(tCur,vUv+vec2(x,y)*uPx); m1+=s; m2+=s*s; bl+=s*((x==0||y==0)?.125:.0625); } m1/=9.; vec4 sd=sqrt(max(m2/9.-m1*m1,0.))*1.6+.004;
  vec4 vp=uIP*vec4(vUv*2.-1.,uRev>.5?.5:0.,1.); vec3 rd=normalize(mat3(uCW)*(vp.xyz/vp.w)), ro=uCW[3].xyz; float mid=(uCld.y+uCld.z)*.5-ro.y; float D=clamp(mid/(abs(rd.y)<.01?.01*sign(rd.y+1e-6):rd.y),1500.,40000.); vec4 q=uPVP*vec4(ro+rd*D,1.); vec2 uv=q.xy/q.w*.5+.5; float k=uK; if(q.w<=0.||uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) k=0.; vec4 h=clamp(texture2D(tHis,uv),m1-sd,m1+sd); gl_FragColor=mix(bl,h,k); }`;

export class Clouds {
  constructor(q) {
    this.pass = new FSPass(FS, { ...atmoUniforms, tDepth: { value: null }, tVol: { value: bakeNoise() }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uSunC: { value: new THREE.Color() }, uAmbT: { value: new THREE.Color() }, uAmbB: { value: new THREE.Color() }, uLDir: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2() }, uRev: { value: 1 }, uNear: { value: 1 }, uFar: { value: 1 }, uTime: { value: 0 }, uFlash: { value: 0 }, uDens: { value: 1 }, uCirc: { value: 0 } },
      { defines: { STEPS: q.cloudSteps, LSTEPS: q.cloudLight } });
    const mk = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.raw = mk(); this.rt = mk(); this.old = mk(); this.pvp = new THREE.Matrix4(); this.n = 0; this.last = -1;
    this.res = new FSPass(RS, { ...atmoUniforms, tCur: { value: null }, tHis: { value: null }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uRev: { value: 1 }, uK: { value: 0 } });
  }
  setQuality(q) { this.pass.mat.defines.STEPS = q.cloudSteps; this.pass.mat.defines.LSTEPS = q.cloudLight; this.pass.mat.needsUpdate = true; }
  resize(w, h, s) { for (const t of [this.raw, this.rt, this.old]) t.setSize(Math.max(8, Math.floor(w * s)), Math.max(8, Math.floor(h * s))); this.n = 0; }
  render(r, cam, depth, sky, wx, time, rev, flash) {
    const u = this.pass.mat.uniforms, day = 1 - sky.night; u.tDepth.value = depth; u.uIP.value.copy(cam.projectionMatrixInverse); u.uCW.value.copy(cam.matrixWorld); u.uNear.value = cam.near; u.uFar.value = cam.far; u.uRev.value = rev ? 1 : 0; u.uTime.value = time; u.uFlash.value = flash; u.uDens.value = wx.density;
    u.uSunC.value.copy(sky.lightColor).multiplyScalar(sky.lightI / (1 - wx.overcast * 0.55)); u.uLDir.value.copy(sky.lightDir);
    const g = atmoUniforms.uGrey.value; u.uAmbT.value.setRGB(0.40, 0.55, 0.82).multiplyScalar(0.95 * day * day + 0.012).lerp(g, 0.35); u.uAmbB.value.copy(g).multiplyScalar(0.62 - 0.2 * wx.dark);
    u.uCirc.value = (this.n * .61803) % 1;
    this.pass.render(r, this.raw);
    const v = this.res.mat.uniforms, t = this.old; this.old = this.rt; this.rt = t; v.tCur.value = this.raw.texture; v.tHis.value = this.old.texture; v.uIP.value.copy(cam.projectionMatrixInverse); v.uCW.value.copy(cam.matrixWorld); v.uPVP.value.copy(this.pvp); v.uPx.value.set(1 / this.raw.width, 1 / this.raw.height); v.uRev.value = rev ? 1 : 0; v.uK.value = this.n ? .88 : 0; this.res.render(r, this.rt); this.pvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.n++;
  }
}
