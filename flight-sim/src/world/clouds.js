// Ray-marched volumetric cloud layer, rendered at reduced resolution and composited with depth.
import * as THREE from 'three';
import { FSPass, ATMO_GLSL, atmoUniforms } from './atmosphere.js';

/** Tileable 128-cubed noise, baked on the graphics card. r: billowy base shape, g: cauliflower detail, b: fine detail, a: soft wisps */
const BAKE = /* glsl */`
precision highp float; precision highp int; varying vec2 vUv; uniform float uZ;
uvec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h3(ivec3 c,int per,uint s){ c=((c%per)+per)%per; return vec3(pcg(uvec3(c)+s*71u))/4294967295.; }
float wor(vec3 p,int per,uint s){ vec3 q=p*float(per); ivec3 i=ivec3(floor(q)); vec3 f=fract(q); float m=1.; for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec3 d=vec3(x,y,z)+h3(i+ivec3(x,y,z),per,s)-f; m=min(m,dot(d,d)); } return 1.-sqrt(m); }
float gr(ivec3 c,vec3 f,int per,uint s){ return dot(h3(c,per,s)*2.-1.,f); }
float per3(vec3 p,int per,uint s){ vec3 q=p*float(per); ivec3 i=ivec3(floor(q)); vec3 f=fract(q), u=f*f*f*(f*(f*6.-15.)+10.); ivec2 e=ivec2(0,1); 
  return mix(mix(mix(gr(i,f,per,s),gr(i+e.yxx,f-vec3(1,0,0),per,s),u.x),mix(gr(i+e.xyx,f-vec3(0,1,0),per,s),gr(i+e.yyx,f-vec3(1,1,0),per,s),u.x),u.y),mix(mix(gr(i+e.xxy,f-vec3(0,0,1),per,s),gr(i+e.yxy,f-vec3(1,0,1),per,s),u.x),mix(gr(i+e.xyy,f-vec3(0,1,1),per,s),gr(i+e.yyy,f-vec3(1,1,1),per,s),u.x),u.y),u.z); }
float fb(vec3 p,int f,uint s){ return per3(p,f,s)*.55+per3(p,f*2,s+1u)*.28+per3(p,f*4,s+2u)*.17; }
void main(){ vec3 p=vec3(vUv,uZ); float w1=wor(p,4,1u),w2=wor(p,8,2u),w3=wor(p,16,3u),w4=wor(p,32,4u); float pn=clamp(fb(p,4,9u)*1.15+.5,0.,1.); float bw=w1*.62+w2*.26+w3*.12;
  float pw=clamp((pn-(bw-1.))/(2.-bw),0.,1.); gl_FragColor=vec4(pw,clamp(w2*.58+w3*.28+w4*.14,0.,1.),clamp(w3*.6+w4*.4,0.,1.),clamp(fb(p,8,21u)*1.3+.5,0.,1.)); }`;
function bakeNoise(r) {
  const S = 128, rt = new THREE.WebGL3DRenderTarget(S, S, S, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
  const p = new FSPass(BAKE, { uZ: { value: 0 } }); for (let i = 0; i < S; i++) { p.mat.uniforms.uZ.value = (i + .5) / S; r.setRenderTarget(rt, i); r.render(p.scene, p.cam); } r.setRenderTarget(null); p.mat.dispose(); return rt.texture;
}

const FS = /* glsl */`
precision highp float; precision highp sampler3D; varying vec2 vUv; ${ATMO_GLSL}
uniform sampler2D tDepth; uniform sampler3D tVol; uniform mat4 uIP, uCW; uniform vec3 uSunC, uAmbT, uAmbB, uLDir; uniform vec2 uRes; uniform float uRev, uNear, uFar, uTime, uFlash, uDens, uCirc;
#ifndef STEPS
#define STEPS 48
#endif
#define EXT .034
float rm(float v,float a,float b){ return clamp((v-a)/(b-a),0.,1.); }
/** hi: 0 = broad shape only, 1 = full erosion */
float gC=0.;
/** atmoCover at a fixed level: inside the march, neighbouring pixels may be on the jet, so automatic mip selection picks garbage */
float cover(vec2 xz){ vec2 q=(xz+uCldOff.xy); float n=textureLod(uNoise,q/46000.,0.).r*.62+textureLod(uNoise,q/13000.+.37,0.).g*.38; return smoothstep(1.-uCld.x,1.-uCld.x+.26,n); }
float density(vec3 p, float hi, out float h){ h=(p.y-uCld.y)/(uCld.z-uCld.y); if(h<0.||h>1.) return 0.; float c=gC=cover(p.xz); if(c<.02) return 0.;
  vec3 q=p+vec3(uCldOff.x,0.,uCldOff.y); float top=.30+.70*c*c; float g=smoothstep(0.,.07,h)*smoothstep(top,top*.35,h); g=mix(g,smoothstep(0.,.05,h)*smoothstep(1.,.7,h),uHaze.w);
  q.x+=h*240.; vec4 n=textureLod(tVol,q/vec3(6100.,4300.,6100.),0.); float s=textureLod(tVol,q/vec3(2300.,1900.,2300.)+.31,0.).r; float base=rm(n.r*.64+s*.36,.36,.90); float d=rm(base*g,1.-c*.93,1.)*mix(.55,1.,c); if(d<=0.) return 0.;
  if(hi>.01){ vec3 k=q; k.xz+=(textureLod(tVol,q/1700.,0.).ab-.5)*110.; vec4 e=textureLod(tVol,k/820.-vec3(0.,uTime*.0010,0.),0.); float f=textureLod(tVol,k/227.,0.).b; float cau=e.g*.62+e.b*.20+f*.18, wsp=1.-cau; float er=mix(wsp*.85,1.-cau,clamp(h*7.,0.,1.)); d=rm(d,er*.60*hi,1.); }
  return d*uDens; }
/** cheap version for the march towards the sun: same cover as the sample it lights, one lookup, average erosion */
float densL(vec3 p,float hi){ float h=(p.y-uCld.y)/(uCld.z-uCld.y); if(h<0.||h>1.) return 0.; float c=gC, top=.30+.70*c*c; float g=smoothstep(0.,.07,h)*smoothstep(top,top*.35,h); g=mix(g,smoothstep(0.,.05,h)*smoothstep(1.,.7,h),uHaze.w); vec3 q=p+vec3(uCldOff.x+h*240.,0.,uCldOff.y);
  float d=rm(rm(textureLod(tVol,q/vec3(6100.,4300.,6100.),0.).r,.37,.90)*g,1.-c*.93,1.)*mix(.55,1.,c); return rm(d,.20*hi,1.)*uDens; }
float hg(float m,float g){ float g2=g*g; return .0795775*(1.-g2)/pow(1.+g2-2.*g*m,1.5); }
void main(){
  float z=texture2D(tDepth,vUv+.25/vec2(textureSize(tDepth,0))).r; vec4 vp=uIP*vec4(vUv*2.-1.,uRev>.5?.5:0.,1.); vec3 rv=normalize(vp.xyz/vp.w); 
  float dist; if(uRev>.5) dist=z<=0.?1e7:uNear*uFar/(uNear+z*(uFar-uNear)); else dist=z>=1.?1e7:uNear*uFar/(uFar-z*(uFar-uNear)); dist/=-rv.z;
  vec3 rd=normalize(mat3(uCW)*rv), ro=uCW[3].xyz;
  float t0,t1; if(abs(rd.y)<1e-4){ if(ro.y<uCld.y||ro.y>uCld.z) { gl_FragColor=vec4(0.,0.,0.,1.); return; } t0=0.; t1=60000.; }
  else { float a=(uCld.y-ro.y)/rd.y,b=(uCld.z-ro.y)/rd.y; t0=max(0.,min(a,b)); t1=max(a,b); }
  t1=min(t1,min(dist,52000.)); if(t1<=t0||uCld.x<.02){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
  float mu=dot(rd,uLDir); float p0=mix(hg(mu,.80),hg(mu,-.18),.45), p1=mix(hg(mu,.40),hg(mu,-.09),.45), p2=mix(hg(mu,.2),.0796,.5);
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uCirc);
  float span=(uCld.z-uCld.y); float t=t0; float T=1.; vec3 C=vec3(0.); float wd=0.,ws=0.;
  float base=min(max((t1-t0)/float(STEPS),min(span/22.,90.)),span/16.); float lenReach=base*(pow(1.055,float(STEPS))-1.)/.055; float stp=base*max(1.,(t1-t0)/lenReach);
  bool fine=false; int em=0; float h,tau=0.; t+=stp*jit;
  for(int i=0;i<STEPS+STEPS/2;i++){ if(t>t1||T<.015) break; vec3 p=ro+rd*t; float ds=stp*(fine?.25:1.); float hi=1.-smoothstep(9000.,34000.,t)*.75; float d=density(p,fine?hi:0.,h);
    if(!fine){ if(d>.001){ fine=true; em=0; t=max(t0,t-stp*.75); } else { t+=stp; stp*=1.055; } continue; }
    if(d>.001){ em=0; if(T>.10){ float ls=42.,hh,c0=gC; vec3 lp=p+uLDir*ls; float od=density(lp,hi,hh)*ls; gC=c0; for(int k=1;k<LSTEPS;k++){ ls*=1.85; lp+=uLDir*ls; od+=densL(lp,hi)*ls; } tau=od*EXT; }
      float ex=d*EXT; float a0=exp(-tau), a1=exp(-tau*.36), a2=exp(-tau*.11); float pw=1.-.55*exp(-(tau+ex*90.)*1.6);      // three orders of scattering, darker where light has had little to bounce off
      vec3 L=(uSunC*(p0*a0*1.15+p1*a1*1.05)+mix(vec3(dot(uSunC,vec3(.2126,.7152,.0722)))*vec3(.96,1.,1.06),uSunC,.42)*p2*a2*1.45)*pw*3.0; float op=clamp(d*1.1,0.,1.); L+=mix(uAmbB*.62,uAmbT,smoothstep(0.,.85,h))*(.34+.66*h)*(1.-.42*op)*1.25+vec3(.8,.85,1.)*uFlash*exp(-length(p.xz-ro.xz)*.0001);
      float tr=exp(-ex*ds); C+=T*(1.-tr)*L; wd+=T*(1.-tr)*t; ws+=T*(1.-tr); T*=tr; } else if(++em>5) fine=false;
    t+=ds; stp*=fine?1.012:1.; }
  if(uHaze.w>.3&&ro.y<uCld.y&&rd.y>.02){ vec2 q=ro.xz+rd.xz*((uCld.y-ro.y)/rd.y)+uCldOff.xy; float a=texture2D(uNoise,q/5200.).r, b=texture2D(uNoise,q/vec2(1500.,2100.)+a*.35).g, e=texture2D(uNoise,q/520.+b*.3).a; float m=smoothstep(.22,.80,a*.42+b*.40+e*.18); C*=mix(1.,mix(.46,1.34,m),smoothstep(.3,.85,uHaze.w)); }   // ragged, lumpy base under a solid overcast
  if(T<.015) T=0.; if(ws>0.){ vec3 rel=rd*(wd/ws); vec3 f=atmoFog(C/max(ws,1e-4),rel); C=f*(1.-T); }
  gl_FragColor=vec4(C,T); }`;

const RS = /* glsl */`precision highp float; varying vec2 vUv; ${ATMO_GLSL} uniform sampler2D tCur,tHis; uniform mat4 uIP,uCW,uPVP; uniform vec2 uPx; uniform float uRev,uK;
uniform sampler2D tDepth; uniform float uNear,uFar;
float lz(vec2 uv){ float z=texture2D(tDepth,uv+.25/vec2(textureSize(tDepth,0))).r; return log(clamp(uRev>.5?(z<=0.?6e4:uNear*uFar/(uNear+z*(uFar-uNear))):(z>=1.?6e4:uNear*uFar/(uFar-z*(uFar-uNear))),1.,3e4)); }
void main(){ vec4 c=texture2D(tCur,vUv), m1=c, m2=c*c, bl=c*.25; float z0=lz(vUv), wm=1., wb=.25; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ if(x==0&&y==0) continue; vec2 o=vUv+vec2(x,y)*uPx; float k=1./(1.+abs(lz(o)-z0)*80.); if(k<.1){ o=vUv-vec2(x,y)*2.*uPx; k=1./(1.+abs(lz(o)-z0)*80.); } vec4 s=texture2D(tCur,o); m1+=s*k; m2+=s*s*k; wm+=k; k*=(x==0||y==0)?.125:.0625; bl+=s*k; wb+=k; } m1/=wm; m2/=wm*.1111111; bl/=wb; /* neighbours on another surface (the jet against the sky) do not count */ vec4 sd=sqrt(max(m2/9.-m1*m1,0.))*1.6+.004;
  vec4 vp=uIP*vec4(vUv*2.-1.,uRev>.5?.5:0.,1.); vec3 rd=normalize(mat3(uCW)*(vp.xyz/vp.w)), ro=uCW[3].xyz; float mid=(uCld.y+uCld.z)*.5-ro.y; float D=clamp(mid/(abs(rd.y)<.01?.01*sign(rd.y+1e-6):rd.y),1500.,40000.); vec4 q=uPVP*vec4(ro+rd*D,1.); vec2 uv=q.xy/q.w*.5+.5; float k=uK; if(q.w<=0.||uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) k=0.; vec4 h=clamp(texture2D(tHis,uv),m1-sd,m1+sd); gl_FragColor=mix(bl,h,k); }`;

export class Clouds {
  constructor(q, r) {
    this.pass = new FSPass(FS, { ...atmoUniforms, tDepth: { value: null }, tVol: { value: bakeNoise(r) }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uSunC: { value: new THREE.Color() }, uAmbT: { value: new THREE.Color() }, uAmbB: { value: new THREE.Color() }, uLDir: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2() }, uRev: { value: 1 }, uNear: { value: 1 }, uFar: { value: 1 }, uTime: { value: 0 }, uFlash: { value: 0 }, uDens: { value: 1 }, uCirc: { value: 0 } },
      { defines: { STEPS: q.cloudSteps, LSTEPS: q.cloudLight } });
    const mk = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.raw = mk(); this.rt = mk(); this.old = mk(); this.pvp = new THREE.Matrix4(); this.n = 0; this.last = -1;
    this.res = new FSPass(RS, { ...atmoUniforms, tCur: { value: null }, tHis: { value: null }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uRev: { value: 1 }, uK: { value: 0 }, tDepth: { value: null }, uNear: { value: 1 }, uFar: { value: 1 } });
  }
  setQuality(q) { this.pass.mat.defines.STEPS = q.cloudSteps; this.pass.mat.defines.LSTEPS = q.cloudLight; this.pass.mat.needsUpdate = true; }
  resize(w, h, s) { for (const t of [this.raw, this.rt, this.old]) t.setSize(Math.max(8, Math.floor(w * s)), Math.max(8, Math.floor(h * s))); this.n = 0; }
  render(r, cam, depth, sky, wx, time, rev, flash) {
    const u = this.pass.mat.uniforms, day = 1 - sky.night; u.tDepth.value = depth; u.uIP.value.copy(cam.projectionMatrixInverse); u.uCW.value.copy(cam.matrixWorld); u.uNear.value = cam.near; u.uFar.value = cam.far; u.uRev.value = rev ? 1 : 0; u.uTime.value = time; u.uFlash.value = flash; u.uDens.value = wx.density;
    u.uSunC.value.copy(sky.lightColor).multiplyScalar(sky.lightI / (1 - wx.overcast * 0.55)); { const c = u.uSunC.value, l = c.r * .2126 + c.g * .7152 + c.b * .0722, k = Math.min(1, wx.overcast * 1.05); c.r += (l * .94 - c.r) * k; c.g += (l - c.g) * k; c.b += (l * 1.10 - c.b) * k; } u.uLDir.value.copy(sky.lightDir);
    const g = atmoUniforms.uGrey.value; u.uAmbT.value.setRGB(0.40, 0.55, 0.82).multiplyScalar(0.95 * day * day + 0.012).lerp(g, 0.35); u.uAmbB.value.copy(g).multiplyScalar(0.62 - 0.2 * wx.dark);
    u.uCirc.value = (this.n * .61803) % 1;
    this.pass.render(r, this.raw);
    const v = this.res.mat.uniforms, t = this.old; this.old = this.rt; this.rt = t; v.tCur.value = this.raw.texture; v.tDepth.value = depth; v.uNear.value = cam.near; v.uFar.value = cam.far; v.tHis.value = this.old.texture; v.uIP.value.copy(cam.projectionMatrixInverse); v.uCW.value.copy(cam.matrixWorld); v.uPVP.value.copy(this.pvp); v.uPx.value.set(1 / this.raw.width, 1 / this.raw.height); v.uRev.value = rev ? 1 : 0; v.uK.value = this.n ? .88 : 0; this.res.render(r, this.rt); this.pvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.n++;
  }
}
