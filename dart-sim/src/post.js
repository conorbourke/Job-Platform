// HDR post chain: SSAO, bloom, god rays, filmic tone mapping, grading.
import * as THREE from 'three';
import { U } from './materials.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const mat = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: 'precision highp float; varying vec2 vUv;\n' + fragmentShader, depthTest: false, depthWrite: false, ...extra });
export const DEPTH_SPLIT = 0.02; // [0,split] = cab interior, [split,1] = world

export class Post {
  constructor(r, q) {
    this.r = r; this.q = q; this.w = this.h = 0;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const t = () => ({ value: null });
    this.mDown = mat({ t: t(), px: { value: new THREE.Vector2() }, thr: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float thr;
      vec3 s(vec2 o){ vec3 c=texture2D(t,vUv+o*px).rgb; if(!(c.r>=0.&&c.r<9e3&&c.g>=0.&&c.g<9e3&&c.b>=0.&&c.b<9e3)) c=vec3(0.); c=min(c,vec3(24.)); if(thr>0.){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-thr)/max(l,1e-4); } return c; }
      void main(){ vec3 c=s(vec2(0.))*.25; c+=(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125; c+=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,-2.))+s(vec2(0.,2.)))*.0625; gl_FragColor=vec4(c,1.); }`);
    this.mUp = mat({ t: t(), px: { value: new THREE.Vector2() }, k: { value: 1 } }, `uniform sampler2D t; uniform vec2 px; uniform float k;
      void main(){ vec3 c=texture2D(t,vUv).rgb*4.; for(int i=-1;i<2;i++) for(int j=-1;j<2;j++){ if(i==0&&j==0) continue; c+=texture2D(t,vUv+vec2(i,j)*px).rgb*(i==0||j==0?2.:1.); } gl_FragColor=vec4(c/16.*k,1.); }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.mAO = mat({ d: t(), uP: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2(0.5, 4e4) } }, `uniform sampler2D d; uniform vec4 uP; uniform vec2 px; uniform vec2 uNF;
      float lz(vec2 u){ float z=(texture2D(d,u).r-${DEPTH_SPLIT})/${1 - DEPTH_SPLIT}; if(z<=0.) return -1.; return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x)); }
      vec3 pos(vec2 u,float z){ return vec3((u*2.-1.)*uP.xy*z,-z); }
      void main(){ float z=lz(vUv); if(z<0.||z>150.){ gl_FragColor=vec4(1.); return; } vec3 p=pos(vUv,z);
        vec2 e=px; float zl=lz(vUv-vec2(e.x,0.)),zr=lz(vUv+vec2(e.x,0.)),zb=lz(vUv-vec2(0.,e.y)),zt=lz(vUv+vec2(0.,e.y));
        vec3 dx=abs(zl-z)<abs(zr-z)?p-pos(vUv-vec2(e.x,0.),zl):pos(vUv+vec2(e.x,0.),zr)-p; vec3 dy=abs(zb-z)<abs(zt-z)?p-pos(vUv-vec2(0.,e.y),zb):pos(vUv+vec2(0.,e.y),zt)-p; vec3 n=normalize(cross(dx,dy));
        float R=mix(.5,2.2,clamp(z/60.,0.,1.)); float rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.283; float o=0.;
        for(int i=0;i<12;i++){ float f=(float(i)+.5)/12.; float a=rot+float(i)*2.39996; vec2 uv=vUv+vec2(cos(a),sin(a))*sqrt(f)*R/(z*uP.xy*2.); float sz=lz(uv); if(sz<0.) continue; vec3 v=pos(uv,sz)-p; float l=length(v); o+=max(0.,dot(n,v)/(l+.001)-.12-z*.002)*smoothstep(R*1.6,0.,l); }
        gl_FragColor=vec4(vec3(mix(clamp(1.-o/12.*3.1,0.,1.),1.,smoothstep(60.,150.,z))),1.); }`);
    this.mRay = mat({ t: t(), d: t(), uS: { value: new THREE.Vector3() } }, `uniform sampler2D t; uniform sampler2D d; uniform vec3 uS; void main(){ vec3 a=vec3(0.); vec2 st=(uS.xy-vUv)/26.*.85; vec2 u=vUv+st*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5); float w=1.; for(int i=0;i<26;i++){ float s=step(.9999,texture2D(d,u).r); float r=length((u-uS.xy)*vec2(1.7,1.)); a+=min(texture2D(t,u).rgb,vec3(8.))*s*w*smoothstep(.55,.0,r); w*=.95; u+=st; } gl_FragColor=vec4(a/26.*uS.z,1.); }`);
    this.mFinal = mat({ t: t(), b: t(), ao: t(), ray: t(), px: { value: new THREE.Vector2() }, exp: { value: 1 }, uB: { value: 0.05 }, uT: U.uTime, uFade: { value: 1 }, uVig: { value: 0.32 }, uSat: { value: 0.94 }, uWarm: { value: 0 }, uAO: { value: 1 }, uSharp: { value: 0.15 } }, `uniform sampler2D t; uniform sampler2D b; uniform sampler2D ao; uniform sampler2D ray; uniform vec2 px; uniform float exp; uniform float uB; uniform float uT; uniform float uFade; uniform float uVig; uniform float uSat; uniform float uWarm; uniform float uAO; uniform float uSharp;
      vec3 aces(vec3 c){ c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c; vec3 a=c*(c+.0245786)-.000090537, d=c*(.983729*c+.4329510)+.238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/d),0.,1.); }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      bool ok(vec3 c){ return c.r>=0.&&c.r<9e3&&c.g>=0.&&c.g<9e3&&c.b>=0.&&c.b<9e3; } vec3 gt(vec2 o){ vec3 c=texture2D(t,vUv+o*px).rgb; return ok(c)?min(c,vec3(4.)):vec3(0.); }
      void main(){ vec3 c=texture2D(t,vUv).rgb;
        { vec3 n=gt(vec2(1.,0.))+gt(vec2(-1.,0.))+gt(vec2(0.,1.))+gt(vec2(0.,-1.)); if(!ok(c)) c=n*.25; c=min(c,vec3(40.)); c=max(c+(min(c,vec3(4.))-n*.25)*uSharp,vec3(0.)); }
        float a=0.; for(int i=0;i<4;i++) a+=texture2D(ao,vUv+(vec2(i/2,mod(float(i),2.))-.5)*px*3.).r; a=mix(1.,a*.25,uAO); c*=a;
        c+=texture2D(ray,vUv).rgb; c=mix(c,texture2D(b,vUv).rgb,uB); c*=exp;
        c*=vec3(1.+uWarm*.06,1.,1.-uWarm*.07); c=aces(c*1.35); c=pow(c,vec3(1./2.2));
        float l=dot(c,vec3(.25,.6,.15)); c=mix(vec3(l),c,uSat); c=mix(c,c*c*(3.-2.*c),.1); c+=vec3(-.006,.0,.012)*(1.-l)*(1.-l); c*=mix(vec3(1.),vec3(1.02,1.,.965),l);
        vec2 q=vUv-.5; c*=1.-uVig*dot(q,q)*1.5; c+=(h(vUv*731.+fract(uT))-.5)*.016; gl_FragColor=vec4(c*uFade,1.); }`);
    this.bloom = [];
  }
  size(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.main, this.ao, this.ray, ...this.bloom]) t && t.dispose();
    const q = this.q, hf = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.format = THREE.DepthFormat;
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: q.msaa, depthTexture: d, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.ao = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.ray = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), hf);
    this.bloom = []; let bw = w, bh = h; for (let i = 0; i < 6; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, hf)); }
  }
  pass(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  /** camera: world camera; sun: {ndc:Vector3, k}; */
  render(camera, sun, exposure) {
    const { r, main } = this, ac = r.autoClear; r.autoClear = false;
    const q = this.q;
    if (q.ao) { const u = this.mAO.uniforms; u.d.value = main.depthTexture; u.uP.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5], 0, 0); u.px.value.set(1 / this.w, 1 / this.h); u.uNF.value.set(camera.near, camera.far); this.pass(this.mAO, this.ao); }
    // bloom pyramid
    const B = this.bloom; let src = main.texture, sw = this.w, sh = this.h;
    for (let i = 0; i < B.length; i++) { const u = this.mDown.uniforms; u.t.value = src; u.px.value.set(1 / sw, 1 / sh); u.thr.value = i === 0 ? 0 : 0; this.pass(this.mDown, B[i]); src = B[i].texture; sw = B[i].width; sh = B[i].height; }
    for (let i = B.length - 1; i > 0; i--) { const u = this.mUp.uniforms; u.t.value = B[i].texture; u.px.value.set(1 / B[i].width, 1 / B[i].height); u.k.value = 0.9; this.pass(this.mUp, B[i - 1]); }
    { const u = this.mRay.uniforms, k = q.rays ? sun.k : 0; if (k > 0.002) { u.t.value = B[1].texture; u.d.value = main.depthTexture; u.uS.value.set(sun.ndc.x * 0.5 + 0.5, sun.ndc.y * 0.5 + 0.5, k); this.pass(this.mRay, this.ray); this.rayOn = true; } else if (this.rayOn !== false) { r.setRenderTarget(this.ray); r.setClearColor(0, 1); r.clear(); this.rayOn = false; } }
    const f = this.mFinal.uniforms; f.t.value = main.texture; f.b.value = B[0].texture; f.ao.value = this.ao.texture; f.ray.value = this.ray.texture; f.px.value.set(1 / this.w, 1 / this.h); f.exp.value = exposure; f.uAO.value = q.ao ? 0.85 : 0; f.uB.value = 0.045 / 3.2;
    this.pass(this.mFinal, null); r.autoClear = ac;
  }
}
