// HDR pipeline: world (MSAA) -> clouds -> cockpit overlay -> bloom -> filmic grade.
import * as THREE from 'three';
import { FSPass } from '../world/atmosphere.js';

const H = THREE.HalfFloatType, L = THREE.LinearFilter;
const COMP = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tScene,tCloud,tDepth,tCockpit; uniform vec2 uCR; uniform float uCk,uCl,uRain,uTime,uAsp,uWet; uniform float uRev;
vec4 cl(vec2 uv){ vec4 s=vec4(0.); float w=0.; vec2 p=1./uCR; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float k=(x==0?2.:1.)*(y==0?2.:1.); s+=texture2D(tCloud,uv+vec2(float(x),float(y))*p)*k; w+=k; } return s/w; }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 drop(vec2 uv,float t){ vec2 a=vec2(9.,5.); vec2 st=uv*a; float col=floor(st.x); st.y+=t*(.35+h21(vec2(col,3.))*.5)+h21(vec2(col,1.))*9.; vec2 id=floor(st),f=fract(st)-.5; float n=h21(id); vec2 o=vec2((n-.5)*.6,(h21(id+7.)-.5)*.6); vec2 q=(f-o)/vec2(1.,1.6); float r=.06+.10*h21(id+3.); float d=length(q*vec2(1.,1.)); float m=smoothstep(r,r*.55,d)*step(.45,n); float tr=smoothstep(.05,.0,abs(f.x-o.x))*smoothstep(-.1,.5,f.y-o.y)*.25*step(.45,n); return vec3(q*m*1.6+vec2(0.,0.),max(m,tr)); }
void main(){ vec2 uv=vUv; if(uWet>.01){ vec2 p=vec2(uv.x*uAsp,uv.y); vec3 a=drop(p*1.0,uTime*.35),b=drop(p*2.3+3.7,uTime*.55),c=drop(p*4.7+9.1,uTime*.2); vec2 off=a.xy*.09+b.xy*.05+c.xy*.03; uv+=off*uWet; }
  vec3 c=texture2D(tScene,uv).rgb; if(uCl>.5){ vec4 k=cl(uv); c=c*k.a+k.rgb; }
  if(uCk>.5){ vec4 k=texture2D(tCockpit,vUv); c=c*(1.-k.a)+k.rgb; }
  gl_FragColor=vec4(min(c,vec3(60.)),1.); }`;
const DOWN = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o){ vec3 c=texture2D(tMap,vUv+o*uPx).rgb; if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-uFirst)/max(l,1e-4); c/=1.+l*.04; } return c; }
void main(){ vec3 c=s(vec2(0.))*4.+s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)); gl_FragColor=vec4(c/8.,1.); }`;
const UP = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx;
void main(){ vec3 c=vec3(0.); c+=texture2D(tMap,vUv+vec2(-2.,0.)*uPx).rgb+texture2D(tMap,vUv+vec2(2.,0.)*uPx).rgb+texture2D(tMap,vUv+vec2(0.,2.)*uPx).rgb+texture2D(tMap,vUv+vec2(0.,-2.)*uPx).rgb; c+=2.*(texture2D(tMap,vUv+vec2(-1.,1.)*uPx).rgb+texture2D(tMap,vUv+vec2(1.,1.)*uPx).rgb+texture2D(tMap,vUv+vec2(1.,-1.)*uPx).rgb+texture2D(tMap,vUv+vec2(-1.,-1.)*uPx).rgb); gl_FragColor=vec4(c/12.,1.); }`;
const FINAL = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap,tBloom; uniform float uExp,uBloom,uTime,uVig,uFade,uAsp,uBlack; uniform vec3 uSun; uniform vec3 uSunCol;
vec3 agx(vec3 v){ const mat3 a=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=a*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5; vec3 x2=v*v,x4=x2*x2; return 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; }
vec3 agxEotf(vec3 v){ const mat3 a=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return max(a*v,0.); }
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 ghost(vec2 uv,vec2 s,float k,float r,vec3 c){ vec2 p=s*k; vec2 d=(uv-p)*vec2(uAsp,1.); return c*smoothstep(r,r*.35,length(d)); }
void main(){ vec2 c=vUv*2.-1.; vec3 col=texture2D(tMap,vUv).rgb; vec3 b=texture2D(tBloom,vUv).rgb; col+=b*uBloom;
  if(uSun.z>0.){ vec2 s=uSun.xy; float e=uSun.z*(1.-smoothstep(.8,1.25,max(abs(s.x),abs(s.y)))); vec3 f=ghost(c,s,-.35,.05,vec3(.3,.5,.9))+ghost(c,s,-.62,.11,vec3(.5,.35,.2))*.5+ghost(c,s,.45,.035,vec3(.6,.7,.3))+ghost(c,s,-1.05,.19,vec3(.2,.35,.5))*.35; vec2 d=(c-s)*vec2(uAsp,1.); float l=length(d); f+=vec3(1.)*(.05/(l*l*14.+.16))*.55; col+=f*e*uSunCol*.055; }
  col*=uExp; col=agx(col); 
  col=mix(vec3(dot(col,vec3(.2126,.7152,.0722))),col,1.22); col=pow(max(col,0.),vec3(1.10)); col=agxEotf(col);
  col=pow(max(col,0.),vec3(1.)); float v=dot(c*vec2(.72,.78),c*vec2(.72,.78)); col*=1.-uVig*v*v; col+=(h(vUv*917.+uTime)-.5)*.010; col*=1.-uBlack; gl_FragColor=vec4(clamp(col,0.,1.),1.); }`;

export class Post {
  constructor(r, rev) {
    this.r = r; this.rev = rev;
    this.comp = new FSPass(COMP, { tScene: { value: null }, tCloud: { value: null }, tDepth: { value: null }, tCockpit: { value: null }, uCR: { value: new THREE.Vector2() }, uCk: { value: 0 }, uCl: { value: 1 }, uRain: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 }, uAsp: { value: 1 }, uRev: { value: rev ? 1 : 0 } });
    this.down = new FSPass(DOWN, { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = new FSPass(UP, { tMap: { value: null }, uPx: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.final = new FSPass(FINAL, { tMap: { value: null }, tBloom: { value: null }, uExp: { value: 1 }, uBloom: { value: 0.055 }, uTime: { value: 0 }, uVig: { value: 0.2 }, uFade: { value: 0 }, uBlack: { value: 0 }, uAsp: { value: 1 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() } });
  }
  build(w, h, samples) {
    for (const t of this.all || []) t.dispose();
    const mk = (W, Hh, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, W | 0), Math.max(2, Hh | 0), { type: H, minFilter: L, magFilter: L, depthBuffer: false, ...o });
    const dt = () => { const d = new THREE.DepthTexture(w, h, this.rev ? THREE.FloatType : THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter; return d; };
    this.scene = mk(w, h, { samples, depthBuffer: true, depthTexture: dt() }); this.cockpit = mk(w, h, { samples, depthBuffer: true }); this.hdr = mk(w, h);
    this.mips = []; let W = w, K = h; for (let i = 0; i < 6; i++) { W /= 2; K /= 2; if (Math.min(W, K) < 4) break; this.mips.push(mk(W, K)); }
    this.all = [this.scene, this.cockpit, this.hdr, ...this.mips]; this.w = w; this.h = h;
  }
  composite(cloudRT, o) {
    const u = this.comp.mat.uniforms; u.tScene.value = this.scene.texture; u.tCockpit.value = this.cockpit.texture; u.uCk.value = o.cockpit ? 1 : 0; u.uCl.value = cloudRT ? 1 : 0; if (cloudRT) { u.tCloud.value = cloudRT.texture; u.uCR.value.set(cloudRT.width, cloudRT.height); } u.uWet.value = o.wet || 0; u.uTime.value = o.time; u.uAsp.value = this.w / this.h;
    this.comp.render(this.r, this.hdr);
    const r = this.r, ac = r.autoClear; let src = this.hdr;
    this.mips.forEach((m, i) => { const d = this.down.mat.uniforms; d.tMap.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i === 0 ? 0.9 / o.exposure : 0; this.down.render(r, m); src = m; });
    r.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) { const d = this.up.mat.uniforms; d.tMap.value = this.mips[i].texture; d.uPx.value.set(0.5 / this.mips[i].width, 0.5 / this.mips[i].height); this.up.render(r, this.mips[i - 1]); }
    r.autoClear = ac;
    const f = this.final.mat.uniforms; f.tMap.value = this.hdr.texture; f.tBloom.value = this.mips[0].texture; f.uExp.value = o.exposure; f.uTime.value = o.time % 10; f.uAsp.value = this.w / this.h; f.uSun.value.copy(o.sun); f.uSunCol.value.copy(o.sunCol); f.uBlack.value = o.black || 0;
    this.final.render(r, null);
  }
}
