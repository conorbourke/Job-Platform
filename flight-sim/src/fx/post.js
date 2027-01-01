// HDR pipeline: world (MSAA) -> clouds -> cockpit overlay -> bloom -> filmic grade.
import * as THREE from 'three';
import { FSPass } from '../world/atmosphere.js';

const H = THREE.HalfFloatType, L = THREE.LinearFilter;
const COMP = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tScene,tCloud,tDepth,tCockpit,tAO; uniform float uAO; uniform vec2 uCR; uniform float uCk,uCl,uRain,uTime,uAsp,uWet; uniform float uRev;
uniform float uNear,uFar;
float cz(vec2 uv){ float z=texture2D(tDepth,uv+.25/vec2(textureSize(tDepth,0))).r;   /* nudged off texel corners so every pass picks the same pixel */
 float d=uRev>.5?(z<=0.?6e4:uNear*uFar/(uNear+z*(uFar-uNear))):(z>=1.?6e4:uNear*uFar/(uFar-z*(uFar-uNear))); return log(clamp(d,1.,3e4)); }
/** clouds are traced at a lower resolution: blend only the samples that saw the same surface, so the aircraft keeps a clean edge against them */
vec4 cl(vec2 uv){ vec2 p=1./uCR, b=(floor(uv*uCR)+.5)*p; float d0=cz(uv); vec4 s=vec4(0.); float w=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 q=b+vec2(float(x),float(y))*p, r=(q-uv)*uCR; float k=exp(-dot(r,r)*.9)/(1.+abs(cz(q)-d0)*90.); s+=texture2D(tCloud,q)*k; w+=k; } return s/max(w,1e-6); }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 drop(vec2 uv,float t){ vec2 a=vec2(9.,5.); vec2 st=uv*a; float col=floor(st.x); st.y+=t*(.35+h21(vec2(col,3.))*.5)+h21(vec2(col,1.))*9.; vec2 id=floor(st),f=fract(st)-.5; float n=h21(id); vec2 o=vec2((n-.5)*.6,(h21(id+7.)-.5)*.6); vec2 q=(f-o)/vec2(1.,1.6); float r=.06+.10*h21(id+3.); float d=length(q*vec2(1.,1.)); float m=smoothstep(r,r*.55,d)*step(.45,n); float tr=smoothstep(.05,.0,abs(f.x-o.x))*smoothstep(-.1,.5,f.y-o.y)*.25*step(.45,n); return vec3(q*m*1.6+vec2(0.,0.),max(m,tr)); }
void main(){ vec2 uv=vUv; if(uWet>.01){ vec2 p=vec2(uv.x*uAsp,uv.y); vec3 a=drop(p*1.0,uTime*.35),b=drop(p*2.3+3.7,uTime*.55),c=drop(p*4.7+9.1,uTime*.2); vec2 off=a.xy*.09+b.xy*.05+c.xy*.03; uv+=off*uWet; }
  vec3 c=texture2D(tScene,uv).rgb; if(uAO>.5){ vec2 q=texture2D(tAO,uv).rg; float dd=exp(cz(uv)), a=mix(1.,q.r,1.-smoothstep(.04,.12,abs(q.g-dd)/dd)); c*=mix(vec3(a),vec3(1.),.12+.25*smoothstep(.6,2.5,dot(c,vec3(.33)))); } if(uCl>.5){ vec4 k=cl(uv); c=c*k.a+k.rgb; }
  if(uCk>.5){ vec4 k=texture2D(tCockpit,vUv); c=c*(1.-k.a)+k.rgb; }
  gl_FragColor=vec4(min(c,vec3(60.)),1.); }`;
const AO = /* glsl */`
precision highp float; varying vec2 vUv; uniform highp sampler2D tDepth; uniform vec2 uT,uPx; uniform float uNear,uFar,uRev;
float lin(vec2 uv){ float z=texture2D(tDepth,uv).r; return uRev>.5?(z<=0.?6e4:uNear*uFar/(uNear+z*(uFar-uNear))):(z>=1.?6e4:uNear*uFar/(uFar-z*(uFar-uNear))); }
vec3 vp(vec2 uv){ float d=lin(uv); return vec3((uv*2.-1.)*uT*d,-d); }
void main(){ vec3 P=vp(vUv); float d=-P.z; if(d>12000.){ gl_FragColor=vec4(1.,50000.,0.,1.); return; } vec3 a=vp(vUv+vec2(uPx.x,0.))-P,b=P-vp(vUv-vec2(uPx.x,0.)),c=vp(vUv+vec2(0.,uPx.y))-P,e=P-vp(vUv-vec2(0.,uPx.y)); vec3 dx=abs(a.z)<abs(b.z)?a:b, dy=abs(c.z)<abs(e.z)?c:e; vec3 N=normalize(cross(dx,dy));
  float R=clamp(d*.022,.55,16.); float r=min(R/(d*uT.y)*.5,.12); float rot=6.2831*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); float s=0.; for(int i=0;i<NS;i++){ float t=(float(i)+.5)/float(NS); float an=float(i)*2.39996+rot; vec3 V=vp(vUv+vec2(cos(an)*uT.y/uT.x,sin(an))*sqrt(t)*r)-P; float l=length(V); s+=max(0.,dot(V,N)/max(l,1e-4)-.10-.00002*d)*(1.-smoothstep(R*.4,R*1.5,l)); }
  float ao=clamp(1.-s/float(NS)*2.5,0.,1.); gl_FragColor=vec4(mix(ao,1.,smoothstep(5000.,11000.,d)),d,0.,1.); }`;
const AOB = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx;
void main(){ vec2 c=texture2D(tMap,vUv).rg; float s=0.,w=0.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec2 q=texture2D(tMap,vUv+vec2(float(x),float(y))*uPx).rg; float k=exp(-abs(q.g-c.g)/(c.g*.02+.15)); s+=q.r*k; w+=k; } gl_FragColor=vec4(s/w,c.g,0.,1.); }`;
const DOWN = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o){ vec3 c=texture2D(tMap,vUv+o*uPx).rgb; if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-uFirst)/max(l,1e-4); c/=1.+l*.04; } return c; }
void main(){ vec3 c=s(vec2(0.))*4.+s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)); gl_FragColor=vec4(c/8.,1.); }`;
const UP = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx;
void main(){ vec3 c=vec3(0.); c+=texture2D(tMap,vUv+vec2(-2.,0.)*uPx).rgb+texture2D(tMap,vUv+vec2(2.,0.)*uPx).rgb+texture2D(tMap,vUv+vec2(0.,2.)*uPx).rgb+texture2D(tMap,vUv+vec2(0.,-2.)*uPx).rgb; c+=2.*(texture2D(tMap,vUv+vec2(-1.,1.)*uPx).rgb+texture2D(tMap,vUv+vec2(1.,1.)*uPx).rgb+texture2D(tMap,vUv+vec2(1.,-1.)*uPx).rgb+texture2D(tMap,vUv+vec2(-1.,-1.)*uPx).rgb); gl_FragColor=vec4(c/12.,1.); }`;
/** Marks every pixel the flight deck hides as "right in front of the lens", so the world behind it is never shaded */
const MASK = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uR;
void main(){ float a=texture2D(tMap,vUv).a; if(a<.995) discard; for(int i=0;i<12;i++){ float t=float(i)*.5236; vec2 o=vec2(cos(t),sin(t))*uR*(mod(float(i),2.)<.5?1.:.55); if(texture2D(tMap,vUv+o).a<.995) discard; } gl_FragColor=vec4(0.,0.,0.,1.); }`;
const FINAL = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tMap,tBloom,tCockpit; uniform vec2 uPx; uniform float uCk,uExp,uBloom,uTime,uVig,uFade,uAsp,uBlack,uRays,uSharp,uUp,uFx; uniform vec3 uSun; uniform vec3 uSunCol;
// ACES filmic fit (Stephen Hill)
vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537, b=v*(.983729*v+.4329510)+.238081; v=a/b; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 ghost(vec2 uv,vec2 s,float k,float r,vec3 c){ vec2 p=s*k; vec2 d=(uv-p)*vec2(uAsp,1.); return c*smoothstep(r,r*.35,length(d)); }
vec3 tm(vec2 uv){ vec3 c=texture2D(tMap,uv).rgb*uExp; return c/(1.+max(c.r,max(c.g,c.b))); }
vec3 un(vec3 o){ o=clamp(o,0.,.995); return o/(1.-max(o.r,max(o.g,o.b)))/uExp; }
// smooth enlargement (Catmull-Rom) for when the world is drawn below screen resolution
vec3 cr(vec2 uv){ vec2 sz=1./uPx, p=uv*sz, t1=floor(p-.5)+.5, f=p-t1, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2, t0=(t1-1.)*uPx, t3=(t1+2.)*uPx, tc=(t1+w2/w12)*uPx;
  vec3 r=tm(vec2(tc.x,t0.y))*w12.x*w0.y+tm(vec2(t0.x,tc.y))*w0.x*w12.y+tm(tc)*w12.x*w12.y+tm(vec2(t3.x,tc.y))*w3.x*w12.y+tm(vec2(tc.x,t3.y))*w12.x*w3.y; return r/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y); }
// edge smoothing for the quality level without multisampling
vec3 fx(vec2 p){ const vec3 L=vec3(.3,.59,.11); vec3 m=tm(p); float nw=dot(tm(p-uPx*.5),L), ne=dot(tm(p+uPx*vec2(.5,-.5)),L), sw=dot(tm(p+uPx*vec2(-.5,.5)),L), se=dot(tm(p+uPx*.5),L), M=dot(m,L), lo=min(M,min(min(nw,ne),min(sw,se))), hi=max(M,max(max(nw,ne),max(sw,se))); if(hi-lo<max(.02,hi*.08)) return uUp>.5?cr(p):m;
  vec2 d=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se)); float q=max((nw+ne+sw+se)*.03125,.0078); d=clamp(d/(min(abs(d.x),abs(d.y))+q),-8.,8.)*uPx; vec3 A=.5*(tm(p-d*.16667)+tm(p+d*.16667)), B=A*.5+.25*(tm(p-d*.5)+tm(p+d*.5)); float b=dot(B,L); return b<lo||b>hi?A:B; }
void main(){ vec2 c=vUv*2.-1.; vec3 col;
  if(uFx>.5) col=un(fx(vUv)); else if(uUp>.5) col=un(cr(vUv)); else { vec3 m=tm(vUv),n=tm(vUv+vec2(0.,uPx.y)),s=tm(vUv-vec2(0.,uPx.y)),e=tm(vUv+vec2(uPx.x,0.)),w=tm(vUv-vec2(uPx.x,0.)); vec3 lo=min(m,min(min(n,s),min(e,w))),hi=max(m,max(max(n,s),max(e,w))); vec3 k=sqrt(clamp(min(lo,1.-hi)/max(hi,1e-4),0.,1.))*-.17*uSharp; vec3 o=clamp((m+(n+s+e+w)*k)/(1.+4.*k),0.,.995); col=o/(1.-max(o.r,max(o.g,o.b)))/uExp; }
  if(uCk>.5){ vec4 k=texture2D(tCockpit,vUv); col=col*(1.-k.a)+k.rgb; }   // flight deck at full resolution, so the displays stay readable
  vec3 b=texture2D(tBloom,vUv).rgb; col+=b*uBloom;
  if(uSun.z>0.){ vec2 s=uSun.xy; float e=uSun.z*(1.-smoothstep(.8,1.25,max(abs(s.x),abs(s.y)))); vec3 f=ghost(c,s,-.35,.05,vec3(.3,.5,.9))+ghost(c,s,-.62,.11,vec3(.5,.35,.2))*.5+ghost(c,s,.45,.035,vec3(.6,.7,.3))+ghost(c,s,-1.05,.19,vec3(.2,.35,.5))*.35; vec2 d=(c-s)*vec2(uAsp,1.); float l=length(d); f+=vec3(1.)*(.05/(l*l*14.+.16))*.55; col+=f*e*uSunCol*.045;
    if(uRays>.5&&l<2.2){ vec2 su=s*.5+.5, st=(su-vUv)/22.*min(1.,.9/max(l,.01)); vec2 q=vUv+st*h(vUv*311.+uTime); vec3 a=vec3(0.); float w=1.; for(int i=0;i<22;i++){ a+=min(texture2D(tBloom,clamp(q,0.,1.)).rgb,vec3(6.))*w; w*=.94; q+=st; } col+=a/13.*.16*uSun.z*(1.-smoothstep(.2,2.2,l)); } }
  col*=uExp; col=aces(col); col=mix(vec3(dot(col,vec3(.2126,.7152,.0722))),col,1.08); col=mix(col*12.92,1.055*pow(max(col,1e-5),vec3(1./2.4))-.055,step(.0031308,col));
  float v=dot(c*vec2(.72,.78),c*vec2(.72,.78)); col*=1.-uVig*v*v; col+=(h(vUv*917.+uTime)-.5)*.008; col*=1.-uBlack; gl_FragColor=vec4(clamp(col,0.,1.),1.); }`;

export class Post {
  constructor(r, rev) {
    this.r = r; this.rev = rev;
    this.comp = new FSPass(COMP, { tScene: { value: null }, tCloud: { value: null }, tDepth: { value: null }, tCockpit: { value: null }, uCR: { value: new THREE.Vector2() }, uCk: { value: 0 }, uCl: { value: 1 }, uRain: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 }, uAsp: { value: 1 }, uRev: { value: rev ? 1 : 0 }, tAO: { value: null }, uAO: { value: 0 }, uNear: { value: 1 }, uFar: { value: 1 } });
    this.aoP = new FSPass(AO, { tDepth: { value: null }, uT: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, uNear: { value: 1 }, uFar: { value: 1 }, uRev: { value: rev ? 1 : 0 } }, { defines: { NS: 12 } }); this.aoB = new FSPass(AOB, { tMap: { value: null }, uPx: { value: new THREE.Vector2() } }); this.hasAO = false; this.rays = 1;
    this.down = new FSPass(DOWN, { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = new FSPass(UP, { tMap: { value: null }, uPx: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.maskP = new FSPass(MASK, { tMap: { value: null }, uR: { value: new THREE.Vector2() } }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,${rev ? '.99999' : '-.99999'},1.); }` });
    this.final = new FSPass(FINAL, { uUp: { value: 0 }, uFx: { value: 0 }, tCockpit: { value: null }, uCk: { value: 0 }, tMap: { value: null }, tBloom: { value: null }, uExp: { value: 1 }, uBloom: { value: 0.045 }, uTime: { value: 0 }, uVig: { value: 0.13 }, uPx: { value: new THREE.Vector2() }, uRays: { value: 1 }, uSharp: { value: 1 }, uFade: { value: 0 }, uBlack: { value: 0 }, uAsp: { value: 1 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() } });
  }
  /** w,h: resolution of the world; nw,nh: resolution of the screen, used for the flight deck */
  build(w, h, samples, nw = w, nh = h) {
    this.nw = nw; this.fx = !samples;
    for (const t of this.all || []) t.dispose();
    const mk = (W, Hh, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, W | 0), Math.max(2, Hh | 0), { type: H, minFilter: L, magFilter: L, depthBuffer: false, ...o });
    const dt = () => { const d = new THREE.DepthTexture(w, h, this.rev ? THREE.FloatType : THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter; return d; };
    this.scene = mk(w, h, { samples, depthBuffer: true, depthTexture: dt() }); if (!this.cockpit || this.cockpit.width !== nw || this.cockpit.height !== nh) { this.cockpit?.dispose(); this.cockpit = mk(nw, nh, { samples: Math.max(2, samples), depthBuffer: true }); } this.hdr = mk(w, h);
    this.mips = []; let W = w, K = h; for (let i = 0; i < 6; i++) { W /= 2; K /= 2; if (Math.min(W, K) < 4) break; this.mips.push(mk(W, K)); }
    this.ao1 = mk(w / 2, h / 2); this.ao2 = mk(w / 2, h / 2);
    this.all = [this.ao1, this.ao2, this.scene, this.hdr, ...this.mips]; this.w = w; this.h = h;
  }
  mask(wet) { const u = this.maskP.mat.uniforms, r = wet > .02 ? .05 : 9 / this.h; u.tMap.value = this.cockpit.texture; u.uR.value.set(r * this.h / this.w, r); const a = this.r.autoClear; this.r.autoClear = false; this.maskP.render(this.r, this.scene); this.r.autoClear = a; }
  ao(cam) { const u = this.aoP.mat.uniforms, t = Math.tan(cam.fov * Math.PI / 360); u.tDepth.value = this.scene.depthTexture; u.uT.value.set(t * cam.aspect, t); u.uPx.value.set(2 / this.w, 2 / this.h); u.uNear.value = cam.near; u.uFar.value = cam.far; this.aoP.render(this.r, this.ao1); const v = this.aoB.mat.uniforms; v.tMap.value = this.ao1.texture; v.uPx.value.set(2 / this.w, 2 / this.h); this.aoB.render(this.r, this.ao2); this.hasAO = true; }
  composite(cloudRT, o) {
    const u = this.comp.mat.uniforms; u.tScene.value = this.scene.texture; u.tCockpit.value = this.cockpit.texture; u.uCk.value = o.cockpit ? 1 : 0; u.uCl.value = cloudRT ? 1 : 0; if (cloudRT) { u.tCloud.value = cloudRT.texture; u.uCR.value.set(cloudRT.width, cloudRT.height); } u.tDepth.value = this.scene.depthTexture; u.uNear.value = o.near; u.uFar.value = o.far; u.uAO.value = this.hasAO ? 1 : 0; u.tAO.value = this.ao2.texture; this.hasAO = false; u.uWet.value = o.wet || 0; u.uTime.value = o.time; u.uAsp.value = this.w / this.h;
    this.comp.render(this.r, this.hdr);
    const r = this.r, ac = r.autoClear; let src = this.hdr;
    this.mips.forEach((m, i) => { const d = this.down.mat.uniforms; d.tMap.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i === 0 ? 2.1 / o.exposure : 0; this.down.render(r, m); src = m; });
    r.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) { const d = this.up.mat.uniforms; d.tMap.value = this.mips[i].texture; d.uPx.value.set(0.5 / this.mips[i].width, 0.5 / this.mips[i].height); this.up.render(r, this.mips[i - 1]); }
    r.autoClear = ac;
    const f = this.final.mat.uniforms; f.tCockpit.value = this.cockpit.texture; f.uCk.value = o.cockpit ? 1 : 0; f.tMap.value = this.hdr.texture; f.tBloom.value = this.mips[0].texture; f.uExp.value = o.exposure; f.uPx.value.set(1 / this.w, 1 / this.h); f.uTime.value = o.time % 10; f.uAsp.value = this.w / this.h; f.uSun.value.copy(o.sun); f.uSunCol.value.copy(o.sunCol); f.uBlack.value = o.black || 0; f.uUp.value = this.w < this.nw * .99 ? 1 : 0; f.uFx.value = this.fx ? 1 : 0;
    this.final.render(r, null);
  }
}
