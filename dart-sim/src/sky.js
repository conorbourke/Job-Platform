// Physically based sky with ray-marched clouds. The full sky is rendered into an equirect-like texture a few
// columns per frame, then cross-faded, so an expensive cloud model costs almost nothing per frame.
import * as THREE from 'three';
import { Rng, clamp, clamp01, lerp, smooth } from './util.js';
import { U, SKY_GLSL } from './materials.js';

const LAT = (53.35 * Math.PI) / 180, DEC = (16 * Math.PI) / 180, NOON = 13.4;

/** Sun direction for a clock time (hours) in Dublin, mid May. */
export function sunDirection(h, out = new THREE.Vector3()) {
  const H = ((h - NOON) / 24) * Math.PI * 2;
  const sinA = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const alt = Math.asin(clamp(sinA, -1, 1));
  const az = Math.atan2(-Math.sin(H) * Math.cos(DEC), Math.cos(LAT) * Math.sin(DEC) - Math.sin(LAT) * Math.cos(DEC) * Math.cos(H));
  return out.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
}

/** Atmospheric transmittance toward the sun for a given sun elevation (sin). */
export function sunTransmittance(y) {
  const R = 6371e3, top = 6471e3, kr = [5.5e-6, 13e-6, 22.4e-6], km = 9e-6, ko = [0.65e-6, 1.881e-6, 0.085e-6];
  if (y < -0.06) return [0, 0, 0];
  const yy = Math.max(y, 0.0015), b = R * yy, t1 = -b + Math.sqrt(b * b + top * top - R * R), n = 40;
  let dr = 0, dm = 0, doz = 0;
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) ** 2 * t1, dt = (((i + 1) / n) ** 2 - (i / n) ** 2) * t1, h = Math.sqrt(R * R + t * t + 2 * R * t * yy) - R; dr += Math.exp(-h / 8e3) * dt; dm += Math.exp(-h / 1.2e3) * dt; doz += Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * dt; }
  const f = smooth(-0.05, 0.012, y);
  return [0, 1, 2].map((i) => Math.exp(-(kr[i] * dr + km * dm + ko[i] * doz)) * f);
}

function noise3D(n = 48) {
  // R: perlin-ish/worley mix (shape)  G: worley (detail)
  const R = new Rng(5), d = new Uint8Array(n * n * n * 2);
  const worley = (f) => {
    const P = new Float32Array(f * f * f * 3).map(() => R.next());
    return (x, y, z) => {
      const X = x * f, Y = y * f, Z = z * f, xi = X | 0, yi = Y | 0, zi = Z | 0; let m = 9;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
        const i = (((zi + a + f) % f) * f + ((yi + b + f) % f)) * f + ((xi + c + f) % f);
        const dx = xi + c + P[i * 3] - X, dy = yi + b + P[i * 3 + 1] - Y, dz = zi + a + P[i * 3 + 2] - Z, q = dx * dx + dy * dy + dz * dz;
        if (q < m) m = q;
      }
      return 1 - Math.min(1, Math.sqrt(m));
    };
  };
  const value = (f) => {
    const L = new Float32Array(f * f * f).map(() => R.next());
    return (x, y, z) => {
      const X = x * f, Y = y * f, Z = z * f, xi = X | 0, yi = Y | 0, zi = Z | 0, s = (t) => t * t * (3 - 2 * t), u = s(X - xi), v = s(Y - yi), w = s(Z - zi), x1 = (xi + 1) % f, y1 = (yi + 1) % f, z1 = (zi + 1) % f, g = (a, b, c) => L[(c * f + b) * f + a];
      return lerp(lerp(lerp(g(xi, yi, zi), g(x1, yi, zi), u), lerp(g(xi, y1, zi), g(x1, y1, zi), u), v), lerp(lerp(g(xi, yi, z1), g(x1, yi, z1), u), lerp(g(xi, y1, z1), g(x1, y1, z1), u), v), w);
    };
  };
  const w1 = worley(4), w2 = worley(8), w3 = worley(14), v1 = value(4), v2 = value(8), v3 = value(16);
  let i = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const X = x / n, Y = y / n, Z = z / n, p = v1(X, Y, Z) * 0.5 + v2(X, Y, Z) * 0.3 + v3(X, Y, Z) * 0.2, a = w1(X, Y, Z), b = w2(X, Y, Z), c = w3(X, Y, Z);
    d[i++] = clamp01(p * 0.5 + (a * 0.6 + b * 0.4) * 0.55) * 255; d[i++] = clamp01(b * 0.55 + c * 0.55) * 255;
  }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const SKY_FS = /* glsl */ `precision highp float; precision highp sampler3D; varying vec2 vUv;
uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uSunRad; uniform float uCov; uniform float uDens; uniform float uT; uniform float uHaze; uniform float uGrey; uniform sampler3D uN3; uniform float uNightK; uniform float uTop;
#define PI 3.14159265
vec2 rsi(float b,float c){ float d=b*b-c; if(d<0.) return vec2(1e5,-1e5); d=sqrt(d); return vec2(-b-d,-b+d); }
const float RP=6371e3, RA=6471e3;
vec3 atmo(vec3 r,vec3 s,float I){
  vec3 o=vec3(0.,RP+300.,0.); vec2 p=rsi(dot(r,o),dot(o,o)-RA*RA); float tEnd=p.y; 
  const int N=18; const int J=6; vec3 kR=vec3(5.5e-6,13e-6,22.4e-6), kO=vec3(.65e-6,1.881e-6,.085e-6); float kM=uHaze;
  vec3 tR=vec3(0.), tM=vec3(0.); float oR=0.,oM=0.,oO=0.; float mu=dot(r,s), g=.76, pR=3./(16.*PI)*(1.+mu*mu), pM=3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/(pow(1.+g*g-2.*mu*g,1.5)*(2.+g*g));
  float prev=0.;
  for(int i=0;i<N;i++){ float f=float(i+1)/float(N); float t1=f*f*tEnd, dt=t1-prev; vec3 P=o+r*(prev+dt*.5); prev=t1; float h=length(P)-RP;
    float dR=exp(-h/8e3)*dt, dM=exp(-h/1.2e3)*dt, dO=max(0.,1.-abs(h-25e3)/15e3)*dt; oR+=dR; oM+=dM; oO+=dO;
    float b=dot(P,s); float sE=rsi(b,dot(P,P)-RA*RA).y/float(J); float jt=0.,jR=0.,jM=0.,jO=0.;
    // planet shadow
    float pb=rsi(b,dot(P,P)-RP*RP).x; float shade=(pb>0.&&pb<1e5*100.&&b<0.&&b*b-(dot(P,P)-RP*RP)>0.)?0.:1.;
    for(int j=0;j<J;j++){ vec3 Q=P+s*(jt+sE*.5); jt+=sE; float q=length(Q)-RP; jR+=exp(-q/8e3)*sE; jM+=exp(-q/1.2e3)*sE; jO+=max(0.,1.-abs(q-25e3)/15e3)*sE; }
    vec3 a=exp(-(kM*1.1*(oM+jM)+kR*(oR+jR)+kO*(oO+jO)))*shade; tR+=dR*a; tM+=dM*a; }
  return I*(pR*kR*tR+pM*kM*tM);
}
float H0=900.;
float remap(float v,float a,float b){ return clamp((v-a)/(b-a),0.,1.); }
float dens(vec3 p,float hf,bool hi){
  vec3 q=p+vec3(uT*9.,0.,uT*5.); float n=texture(uN3,vec3(q.x,p.y*1.5,q.z)/9000.).r; float n2=texture(uN3,vec3(q.x,p.y,q.z)/31000.+.37).r;
  float cov=uCov+(n2-.5)*.75*(1.-uGrey*.72); float shape=smoothstep(0.,.12,hf)*smoothstep(1.,.35,hf);
  float d=remap(n,1.-cov,1.15-cov*.45)*shape; if(d<=0.) return 0.;
  if(hi){ float e=texture(uN3,(q+vec3(0.,-uT*3.,0.))/1900.).g*.65+texture(uN3,q/640.).g*.35; d=remap(d,(1.-e)*.42*(1.-d*.6),1.); }
  return d*uDens;
}
float hg(float c,float g){ return (1.-g*g)/(4.*PI*pow(1.+g*g-2.*g*c,1.5)); }
void main(){
  float az=(vUv.x-.5)*2.*PI, el=vUv.y*vUv.y*1.5707963; vec3 r=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); r.y=max(r.y,.0008); r=normalize(r);
  vec3 col=atmo(r,uSun,22.);
  // multiple scattering lift + night base
  float day=smoothstep(-.12,.2,uSun.y); col+=vec3(.012,.024,.05)*day*(.6+.6*(1.-r.y));
  vec3 night=vec3(.0016,.0026,.0058)*(1.+1.2*(1.-r.y)); night+=vec3(.022,.012,.005)*exp(-r.y*7.)*(.5+.5*smoothstep(-.9,.6,-r.x)); night+=vec3(.02,.025,.035)*pow(max(dot(r,uMoon),0.),60.)*.25; col+=night*uNightK;
  float lum=dot(col,vec3(.3,.5,.2)); col=mix(col,vec3(lum)*vec3(.985,1.,1.02),uGrey*.75);
  float T=1.; vec3 acc=vec3(0.); float y=r.y, H1=H0+uTop;
  float R=6371e3; float b=R*y; float t0=sqrt(b*b+2.*R*H0)-b, t1=sqrt(b*b+2.*R*H1)-b;
  if(uCov>.02){
    const int N=44; float span=min(t1-t0,9000.); float dt=span/float(N); float jit=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); float t=t0+dt*jit;
    vec3 L=uSun.y>-.07?uSun:uMoon; L.y=max(L.y,.05); L=normalize(L); float c=dot(r,L); float ph=mix(hg(c,.72),hg(c,-.18),.45)+.05;
    vec3 sunL=uSunRad; vec3 amb=atmo(vec3(0.,1.,0.),uSun,22.)*1.5+vec3(.014,.022,.036)*day*3.+vec3(.0035,.0036,.0046)*uNightK; amb=mix(amb,vec3(dot(amb,vec3(.33)))*1.35,uGrey*.7);
    vec3 cityG=vec3(.016,.0095,.0045)*uNightK;
    for(int i=0;i<N;i++){ vec3 p=r*t; float h=(p.y+(t*t*(1.-y*y))/(2.*R)-H0)/uTop; float d=dens(p,h,true);
      if(d>.004){ float od=0., st=70.; vec3 q=p; for(int j=0;j<5;j++){ q+=L*st; float hh=(q.y+(t*t*(1.-y*y))/(2.*R)-H0)/uTop; if(hh>1.) break; od+=dens(q,hh,false)*st; st*=1.7; }
        float be=exp(-od*.055)*.75+exp(-od*.014)*.25; float pw=1.-exp(-d*26.); vec3 S=sunL*be*ph*(.55+.75*pw)*3.4+amb*(.34+.66*clamp(h*1.2,0.,1.))+cityG*(1.-h);
        float a=1.-exp(-d*dt*.055); acc+=T*a*S; T*=1.-a; if(T<.01) break; }
      t+=dt; }
    float aer=exp(-t0/mix(46000.,16000.,uGrey)); acc=mix(col*(1.-T),acc,aer);
  }
  float fade=smoothstep(.0,.03,r.y); T=mix(1.,T,fade); acc*=fade;
  // thin high cirrus
  float ci=texture(uN3,vec3(r.x/(r.y+.14)*.16+uT*.00007,.2,r.z/(r.y+.14)*.055)).r*texture(uN3,vec3(r.x/(r.y+.14)*.5,.7,r.z/(r.y+.14)*.17+uT*.00006)).g; ci=smoothstep(.2,.6,ci)*.2*smoothstep(.02,.25,r.y)*(1.-uGrey);
  col=mix(col,uSunRad*.065+col*1.25,ci);
  gl_FragColor=vec4(col*T+acc,T*(1.-ci*.5));
}`;

const DOME_FS = /* glsl */ `precision highp float; varying vec2 vUv; uniform mat4 uIP; uniform mat4 uIV; uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uSunDisc; uniform float uStar; uniform float uTime; ${SKY_GLSL}
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
void main(){ vec4 v=uIP*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize((uIV*vec4(normalize(v.xyz/v.w),0.)).xyz);
  vec4 s=skyLod(vec3(d.x,max(d.y,.0002),d.z),0.); vec3 c=s.rgb; float T=s.a;
  float mu=dot(d,uSun); float disc=smoothstep(.99995,.99998,mu); c+=uSunDisc*disc*T*T*60.; c+=uSunDisc*pow(max(mu,0.),900.)*T*.5;
  float mm=dot(d,uMoon); if(uStar>.001){ 
    float md=smoothstep(.99986,.99989,mm); vec3 mc=vec3(.9,.92,1.)*(.75+.25*h31(floor(d*900.)));
    vec3 q=d*260.; vec3 ip=floor(q); float h=h31(ip); vec3 f=fract(q)-.5; float st=step(.9925,h)*smoothstep(.34,.0,length(f))*(.3+.7*fract(h*731.)); st*=.75+.25*sin(uTime*(2.+5.*fract(h*77.))+h*99.);
    c+=(mix(vec3(1.,.8,.6),vec3(.7,.85,1.),fract(h*371.))*st*.05*smoothstep(.02,.3,d.y)*(1.-md)+mc*md*.34+vec3(.5,.55,.7)*pow(max(mm,0.),2500.)*.05)*T*uStar; }
  c=mix(c,fogColorFor(d),fogAmount(d,d.y>.001?min(9000.,900./d.y):9000.)*smoothstep(.25+uFogDen*260.,.0,d.y));
  gl_FragColor=vec4(c,1.); }`;

export class Sky {
  constructor(renderer, q) {
    this.r = renderer; this.w = q.skyW; this.h = q.skyH; this.strips = q.skyStrips;
    const mk = (mips) => new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    this.work = mk(false); this.A = mk(true); this.B = mk(true);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.u = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, 1, 0) }, uSunRad: { value: new THREE.Vector3() }, uCov: { value: 0.4 }, uDens: { value: 1 }, uT: { value: 0 }, uHaze: { value: 9e-6 }, uGrey: { value: 0 }, uN3: { value: noise3D() }, uNightK: { value: 0 }, uTop: { value: 1500 } };
    this.mSky = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, fragmentShader: SKY_FS, depthTest: false, depthWrite: false });
    this.uCopy = { t: { value: this.work.texture } };
    this.mCopy = new THREE.ShaderMaterial({ uniforms: this.uCopy, vertexShader: VS, fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor=texture2D(t,vUv); }', depthTest: false, depthWrite: false });
    U.uSkyA.value = this.A.texture; U.uSkyB.value = this.B.texture;

    this.ud = { uIP: { value: new THREE.Matrix4() }, uIV: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() }, uSunDisc: { value: new THREE.Vector3() }, uStar: { value: 0 }, uTime: U.uTime, uSkyA: U.uSkyA, uSkyB: U.uSkyB, uSkyMix: U.uSkyMix, uFogDen: U.uFogDen, uFogB: U.uFogB };
    this.dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.ud, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }', fragmentShader: DOME_FS, depthWrite: false, depthFunc: THREE.LessEqualDepth }));
    this.dome.frustumCulled = false; this.dome.renderOrder = 1;
    this.dome.onBeforeRender = (r, s, c) => { this.ud.uIP.value.copy(c.projectionMatrixInverse); this.ud.uIV.value.copy(c.matrixWorld); };

    // small scene used to bake image based lighting
    this.env = new THREE.Scene();
    const gm = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uSkyA: U.uSkyA, uSkyB: U.uSkyB, uSkyMix: U.uSkyMix, uFogDen: U.uFogDen, uFogB: U.uFogB, uGround: { value: new THREE.Vector3(0.1, 0.1, 0.09) }, uSunRad: this.u.uSunRad, uSunY: { value: 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `precision highp float; varying vec3 vD; uniform vec3 uGround; uniform vec3 uSunRad; uniform float uSunY; ${SKY_GLSL} void main(){ vec3 d=normalize(vD); vec3 s=skyLod(vec3(d.x,max(d.y,.01),d.z),2.).rgb; vec3 up=skyLod(vec3(0.,1.,0.),6.).rgb; vec3 g=uGround*(up*1.6+uSunRad*uSunY*.32); gl_FragColor=vec4(min(mix(g,s,smoothstep(-.03,.03,d.y)),vec3(14.)),1.); }` });
    this.gm = gm; this.env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), gm));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.k = 0; this.mix = 0; this.state = 'idle'; this.cloudT = 300;
    this.light = { dir: new THREE.Vector3(0, 1, 0), col: new THREE.Color(), int: 1 };
  }

  /** wx: {cov, dens, grey, haze, top, sun} */
  setParams(hour, wx) {
    const u = this.u, s = sunDirection(hour, u.uSun.value), m = u.uMoon.value;
    sunDirection(hour + 11.2, m); m.y = Math.max(m.y, 0.25) * 0.9; m.normalize();
    const T = sunTransmittance(s.y), I = 22 * 0.5;
    const nightK = smooth(0.02, -0.14, s.y);
    u.uNightK.value = nightK;
    const moonI = 0.085 * smooth(-0.06, -0.14, s.y);
    u.uSunRad.value.set(T[0] * I + moonI * 0.7, T[1] * I + moonI * 0.85, T[2] * I + moonI * 1.1);
    u.uCov.value = wx.cov; u.uDens.value = wx.dens; u.uGrey.value = wx.grey; u.uHaze.value = wx.haze; u.uTop.value = wx.top;
    this.gm.uniforms.uSunY.value = Math.max(0, s.y) * wx.sun;
    this.params = { night: nightK, sunY: s.y };
  }

  liveUpdate(hour, wx) {
    // things that follow the clock every frame (lights, sun disc) even while the sky texture is catching up
    const s = sunDirection(hour, this.ud.uSun.value), T = sunTransmittance(s.y), L = this.light;
    const m = this.ud.uMoon.value; sunDirection(hour + 11.2, m); m.y = Math.max(m.y, 0.25) * 0.9; m.normalize();
    const moon = s.y < -0.065;
    L.dir.copy(moon ? m : s); if (L.dir.y < 0.035) { L.dir.y = 0.035; L.dir.normalize(); }
    const I = 11 * wx.sun;
    if (moon) { L.col.setRGB(0.6, 0.74, 1); L.int = 0.11 * smooth(-0.065, -0.14, s.y) * (0.25 + 0.75 * wx.sun); }
    else { const mx = Math.max(T[0], T[1], T[2], 1e-4); L.col.setRGB(T[0] / mx, T[1] / mx, T[2] / mx); L.int = mx * I * smooth(-0.05, 0.03, s.y); }
    this.ud.uSunDisc.value.set(T[0], T[1], T[2]).multiplyScalar(wx.sun);
    this.ud.uStar.value = smooth(-0.08, -0.22, s.y);
    return L;
  }

  renderStrip(i, n) {
    const t = this.work; t.scissorTest = true;
    const x0 = Math.floor((this.w * i) / n), x1 = Math.floor((this.w * (i + 1)) / n);
    t.scissor.set(x0, 0, x1 - x0, this.h);
    this.quad.material = this.mSky; const ac = this.r.autoClear; this.r.autoClear = false;
    this.r.setRenderTarget(t); this.r.render(this.qs, this.cam); this.r.setRenderTarget(null); this.r.autoClear = ac;
  }
  finish(target) {
    this.quad.material = this.mCopy; this.r.setRenderTarget(target); this.r.render(this.qs, this.cam); this.r.setRenderTarget(null);
  }
  bakeEnv(scene) {
    const rt = this.pmrem.fromScene(this.env, 0, 0.1, 50);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt; scene.environment = rt.texture;
  }
  /** Blocking full refresh - used when loading or when the player changes time / weather. */
  refreshAll(hour, wx, scene) {
    this.setParams(hour, wx); this.u.uT.value = this.cloudT;
    for (let i = 0; i < 8; i++) this.renderStrip(i, 8);
    this.finish(this.A); this.finish(this.B); U.uSkyA.value = this.A.texture; U.uSkyB.value = this.B.texture; U.uSkyMix.value = 0; this.mix = 0;
    this.bakeEnv(scene); this.state = 'idle'; this.k = 0;
  }
  /** Called every frame: renders a strip, or advances the cross-fade between two finished skies. */
  update(dt, hour, wx, scene) {
    this.cloudT += dt;
    if (this.state === 'idle') { this.setParams(hour, wx); this.u.uT.value = this.cloudT + 6; this.state = 'render'; this.k = 0; }
    if (this.state === 'render') {
      this.renderStrip(this.k++, this.strips);
      if (this.k >= this.strips) { this.finish(this.B); U.uSkyB.value = this.B.texture; this.state = 'fade'; this.mix = 0; }
    } else if (this.state === 'fade') {
      this.mix += dt / 5; U.uSkyMix.value = Math.min(1, this.mix);
      if (this.mix >= 1) { const a = this.A; this.A = this.B; this.B = a; U.uSkyA.value = this.A.texture; U.uSkyB.value = this.B.texture; U.uSkyMix.value = 0; this.bakeEnv(scene); this.state = 'idle'; }
    }
  }
}
