// Physically based sky (single scattering + multi-scatter approximation) baked to a small sky-view LUT every time the
// sun moves, and an aerial-perspective fog that replaces three's fog in *every* material so haze always matches the sky.
import * as THREE from 'three';
import { DEG, sat, lerp, smooth, clamp } from '../core/math.js';
import { noiseTex } from './geo.js';

export const SUN_E = 4.2;
const LW = 128, LH = 96;

const GL_SCATTER = /* glsl */`
const float RG=6371.0, RT=6451.0; const vec3 BR=vec3(5.802,13.558,33.1)*1e-3; const float BM=3.996e-3; const vec3 BO=vec3(0.650,1.881,0.085)*1e-3;
float raySph(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r, h=b*b-c; if(h<0.) return -1.; h=sqrt(h); float t=-b-h; return t>0.?t:-b+h; }
vec3 dens(float h, float mie){ return vec3(exp(-h/8.0), mie*exp(-h/1.2), max(0.,1.-abs(h-25.)/15.)); }
vec3 ext(vec3 d){ return BR*d.x+vec3(BM*1.1*d.y)+BO*d.z; }
vec3 sunT(vec3 p, vec3 s, float mie){ float b=dot(p,s); float r=length(p); if(b<0. && r*r-b*b<RG*RG){ float g=sqrt(max(0.,r*r-b*b)); return vec3(0.)+step(RG-.0,g); }
  float L=raySph(p,s,RT); vec3 od=vec3(0.); float prev=0.; for(int i=1;i<=8;i++){ float t=L*pow(float(i)/8.,2.); float m=.5*(t+prev); od+=dens(length(p+s*m)-RG,mie)*(t-prev); prev=t; } return exp(-ext(od)); }
`;
const LUT_FS = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec3 uS; uniform float uAlt, uMie; ${GL_SCATTER}
void main(){
  float u=(vUv.x*${LW}.-.5)/${LW - 1}., v=(vUv.y*${LH}.-.5)/${LH - 1}.; float az=clamp(u,0.,1.)*3.14159265; float q=clamp(v,0.,1.)*2.-1.; float el=sign(q)*q*q*1.5707963;
  float se=asin(clamp(uS.y,-1.,1.)); vec3 s=vec3(cos(se),sin(se),0.); vec3 d=vec3(cos(el)*cos(az),sin(el),cos(el)*sin(az));
  vec3 o=vec3(0.,RG+.02+uAlt*.001,0.); float tg=raySph(o,d,RG); bool hit=el<0.&&tg>0.; float L=hit?tg:raySph(o,d,RT); 
  float mu=dot(d,s); float pr=.0596831*(1.+mu*mu); float g=.8; float pm=.1193662*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  vec3 T=vec3(1.), C=vec3(0.); float prev=0.; const int N=28;
  for(int i=1;i<=N;i++){ float t=L*pow(float(i)/float(N),hit?1.:2.); float dt=t-prev; vec3 p=o+d*(prev+dt*.5); prev=t; vec3 D=dens(length(p)-RG,uMie); vec3 e=ext(D); vec3 st=sunT(p,s,uMie);
    vec3 ms=vec3(.055,.06,.07)*smoothstep(-.18,.35,uS.y+.06);
    vec3 S=(BR*D.x*pr+vec3(BM*D.y)*pm)*st+(BR*D.x+vec3(BM*D.y))*ms; vec3 tr=exp(-e*dt); C+=T*(S-S*tr)/max(e,vec3(1e-7)); T*=tr; }
  if(hit){ vec3 st=sunT(o,s,uMie)*max(0.,uS.y); C+=T*vec3(.06,.07,.05)*st; }
  gl_FragColor=vec4(C*${SUN_E.toFixed(2)}*1.25,1.);
}`;

/** GLSL usable from any shader after bindAtmo(): atmoSky(dir), atmoFog(color, rel), atmoCloudShadow(worldPos) */
export const ATMO_GLSL = /* glsl */`
uniform sampler2D uSkyLUT; uniform sampler2D uNoise; uniform vec4 uSunD; uniform vec4 uHaze; uniform vec4 uCld; uniform vec4 uCldOff; uniform vec3 uGrey; uniform vec3 uNightSky; uniform float uNight; uniform vec4 uCityA,uCityB;
uniform highp sampler2D uFarMap; uniform mat4 uFarM; uniform vec4 uFarP; uniform float uDepthOnly,uFarR;
float atmoFarShadow(vec3 wp,float dist){ if(uFarP.z<.5||dist<uFarP.x*.72) return 1.; vec4 q=uFarM*vec4(wp,1.); vec2 uv=q.xy*.5+.5; vec2 e=min(uv,1.-uv); if(min(e.x,e.y)<.004) return 1.; float z=uFarR>.5?q.z:q.z*.5+.5; vec2 t=uv*uFarP.y-.5; vec2 f=fract(t); ivec2 b=ivec2(floor(t)); float s=0.; vec2 w0=1.-f; 
  for(int j=-1;j<=2;j++) for(int i=-1;i<=2;i++){ float d=texelFetch(uFarMap,b+ivec2(i,j),0).r; float k=(i==-1?w0.x:i==2?f.x:1.)*(j==-1?w0.y:j==2?f.y:1.); s+=k*(uFarR>.5?step(d,z+uFarP.w):step(z-uFarP.w,d)); } s/=9.; return mix(1.,s,smoothstep(uFarP.x*.72,uFarP.x*.9,dist)*smoothstep(.004,.06,min(e.x,e.y))); }
vec3 atmoSky(vec3 d){ float e=asin(clamp(d.y,-1.,1.)); float v=.5+.5*sign(e)*sqrt(abs(e)*.63661977); vec2 h=d.xz/max(length(d.xz),1e-5); vec2 sh=uSunD.xz/max(length(uSunD.xz),1e-5); float u=acos(clamp(dot(h,sh),-1.,1.))*.31830989;
  vec3 c=texture2D(uSkyLUT,vec2(u*${((LW - 1) / LW).toFixed(6)}+${(0.5 / LW).toFixed(6)},v*${((LH - 1) / LH).toFixed(6)}+${(0.5 / LH).toFixed(6)})).rgb; if(uNight>.01){ float gl=exp(-max(d.y,0.)*6.5); vec2 g=vec2(pow(max(dot(h,uCityA.xy)*.5+.5,0.),9.)*uCityA.z+uCityA.w,pow(max(dot(h,uCityB.xy)*.5+.5,0.),9.)*uCityB.z+uCityB.w); c+=uNight*vec3(.050,.029,.012)*(g.x+g.y)*gl; } return c+uNightSky*(1.-.55*clamp(d.y,0.,1.)); }
float atmoCover(vec2 xz){ vec2 q=(xz+uCldOff.xy); float n=texture2D(uNoise,q/46000.).r*.62+texture2D(uNoise,q/13000.+.37).g*.38; return smoothstep(1.-uCld.x,1.-uCld.x+.26,n); }
float atmoCloudShadow(vec3 wp){ float t=(uCld.y+250.-wp.y)/max(uSunD.y,.12); if(t<0.||uCld.w<=0.) return 1.; return 1.-uCld.w*atmoCover(wp.xz+uSunD.xz*t); }
vec3 atmoFog(vec3 col, vec3 rel){ float d=length(rel); vec3 v=rel/max(d,1e-3); float hc=max(cameraPosition.y,0.);
  float km=v.y*d/uHaze.y, kr=v.y*d/8000.; float im=abs(km)<1e-3?1.:(1.-exp(-km))/km, ir=abs(kr)<1e-3?1.:(1.-exp(-kr))/kr;
  float tm=uHaze.x*exp(-hc/uHaze.y)*d*im, tr=uHaze.z*exp(-hc/8000.)*d*ir; vec3 T=exp(-(vec3(1.,1.06,1.14)*tm+vec3(.175,.41,1.)*tr)); { float q=d/64000.; q*=q; T*=exp(-q*q); }   /* the far edge of the world always melts into the sky */
  vec3 sd=normalize(vec3(v.x,max(v.y,.004),v.z)); vec3 s=atmoSky(sd); s=mix(s,uGrey,uHaze.w*(1.-smoothstep(uCld.y*.9,uCld.z,hc))); return col*T+s*(1.-T)*uSunD.w; }
`;

export const atmoUniforms = {
  uSkyLUT: { value: null }, uNoise: { value: null }, uSunD: { value: new THREE.Vector4(0, 1, 0, 0.92) }, uHaze: { value: new THREE.Vector4(1e-5, 1300, 2.9e-5, 0) },
  uCld: { value: new THREE.Vector4(0.45, 1100, 2300, 0.7) }, uCldOff: { value: new THREE.Vector4() }, uGrey: { value: new THREE.Color(0.5, 0.52, 0.55) }, uNightSky: { value: new THREE.Color(0, 0, 0) }, uNight: { value: 0 }, uCityA: { value: new THREE.Vector4() }, uCityB: { value: new THREE.Vector4() },
  uFarMap: { value: null }, uFarM: { value: new THREE.Matrix4() }, uFarP: { value: new THREE.Vector4(900, 1, 0, 0) }, uDepthOnly: { value: 0 }, uFarR: { value: 1 }, uFade: { value: new THREE.Vector4(0, 0, 5000, 3000) },   // x,z of the eye, then the distances where streamed houses and trees finish growing in
};
/** late = run the alpha test before the depth-only early exit (foliage) */
export const bindAtmo = (shader, late = false) => { Object.assign(shader.uniforms, atmoUniforms); const f = shader.fragmentShader, x = '\n#ifdef USE_FOG\n if(uDepthOnly>.5){ gl_FragColor=vec4(0.); return; }\n#endif\n'; if (late) shader.fragmentShader = f.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>' + x); else if (f.includes('#include <fog_pars_fragment>')) shader.fragmentShader = f.replace(/void main\(\)\s*\{/, (m) => m + x); };

export function installAtmosphere() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vAtmoRel;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvAtmoRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vAtmoRel;\n${ATMO_GLSL}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = atmoFog(gl_FragColor.rgb, vAtmoRel);\n#endif';
  // patches of cloud shadow on the sun term
  C.lights_fragment_begin = C.lights_fragment_begin.replace(/(get(?:Sun|Directional)LightInfo\([^;]*;)/g, '$1\n#ifdef USE_FOG\n directLight.color *= atmoCloudShadow(cameraPosition + vAtmoRel)*atmoFarShadow(cameraPosition + vAtmoRel, length(vAtmoRel));\n#endif\n');
  THREE.Material.prototype.onBeforeCompile = function (s) { bindAtmo(s); };
  const t = new THREE.DataTexture(noiseTex, 256, 256, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  atmoUniforms.uNoise.value = t;
}

// CPU transmittance toward the sun (mirrors the shader) for light colour
export function sunTransmittance(el, alt = 0, mie = 1) {
  const RG = 6371, RT = 6451, s = [Math.cos(el), Math.sin(el)], o = [0, RG + alt / 1000 + 0.02]; const b = o[1] * s[1], c = o[1] * o[1] - RT * RT, L = -b + Math.sqrt(b * b - c); if (s[1] < 0 && o[1] * o[1] - b * b < RG * RG * 0.99996) return [0, 0, 0];
  let r = 0, m = 0, z = 0, prev = 0; for (let i = 1; i <= 24; i++) { const t = L * (i / 24) ** 2, q = (t + prev) / 2, x = s[0] * q, y = o[1] + s[1] * q, h = Math.max(0, Math.hypot(x, y) - RG), dt = t - prev; prev = t; r += Math.exp(-h / 8) * dt; m += mie * Math.exp(-h / 1.2) * dt; z += Math.max(0, 1 - Math.abs(h - 25) / 15) * dt; }
  return [[5.802e-3, 0.65e-3], [13.558e-3, 1.881e-3], [33.1e-3, 0.085e-3]].map(([br, bo]) => Math.exp(-(br * r + 4.4e-3 * m + bo * z)));
}

const quadVS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export const fsQuadGeo = new THREE.BufferGeometry();
fsQuadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
fsQuadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
export class FSPass {
  constructor(fs, uniforms, opts = {}) { this.mat = new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...opts }); this.mesh = new THREE.Mesh(fsQuadGeo, this.mat); this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); }
  render(r, target) { r.setRenderTarget(target); r.render(this.scene, this.cam); }
}

const SKY_FS = /* glsl */`
varying vec3 vDir; ${ATMO_GLSL}
uniform vec3 uSunCol, uMoonD; uniform float uEnv, uCirrus, uStar; uniform vec3 uGround; uniform mat3 uStarRot;
float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
void main(){ vec3 d=normalize(vDir); vec3 c=atmoSky(d); float up=smoothstep(-.02,.06,d.y);
  float cs=dot(d,uSunD.xyz);
  if(uEnv<.5){
    float a=acos(clamp(cs,-1.,1.)); c+=uSunCol*(smoothstep(.0085,.0070,a)*55.+.10*exp(-a*26.)+.015*exp(-a*7.))*smoothstep(-.015,.0,d.y);
    // moon
    float ma=acos(clamp(dot(d,uMoonD),-1.,1.)); if(uStar>.01){ float md=smoothstep(.0095,.0088,ma); vec2 mp=d.xz*190.; float cr=texture2D(uNoise,mp*.004).r; c+=vec3(1.,.97,.9)*(md*(.25+.55*cr)*.5+.006*exp(-ma*30.))*uStar;
      vec3 sd=uStarRot*d; vec3 g=sd*170.; vec3 id=floor(g); float r=h13(id); if(r>.9865){ vec3 f=fract(g)-.5; float m=exp(-dot(f,f)*26.); float tw=.7+.3*sin(uCldOff.z*(2.+r*9.)+r*900.); c+=mix(vec3(1.,.8,.6),vec3(.65,.8,1.),fract(r*771.))*m*pow(fract(r*333.),5.)*.22*tw*uStar*up*(1.-md); }
      float mw=texture2D(uNoise,sd.xz*.7).r*texture2D(uNoise,sd.xy*1.9).g; c+=vec3(.5,.6,.9)*.006*pow(max(0.,1.-abs(dot(sd,normalize(vec3(.5,.3,.8))))*2.4),2.)*mw*uStar*up; }
    // high cirrus, two scrolling stretched layers
    if(d.y>.01&&uCirrus>.01){ vec2 p=d.xz/(d.y+.09); vec2 w=uCldOff.xy*.00001; float n=texture2D(uNoise,p*vec2(.07,.21)+w).r*.65+texture2D(uNoise,p*vec2(.33,.55)-w*2.).g*.35; float m=texture2D(uNoise,p*.05+.3).g; float k=smoothstep(.5,.95,n*.75+m*.42)*uCirrus*smoothstep(.01,.18,d.y);
      vec3 lit=uSunCol*(.16+.35*pow(max(cs,0.),6.))+atmoSky(vec3(d.x,.35,d.z))*1.1; c=mix(c,lit,k*.75); }
  } else { c=mix(uGround+c*.25,c,smoothstep(-.12,.02,d.y)); }
  float hc=1.-smoothstep(uCld.y*.9,uCld.z,cameraPosition.y); c=mix(c,uGrey*(.75+.25*d.y),uHaze.w*hc*(uEnv>.5?.9:smoothstep(-.1,.0,d.y)));
  gl_FragColor=vec4(c,1.); }`;

export class Sky {
  constructor(renderer) {
    this.r = renderer;
    this.lut = new THREE.WebGLRenderTarget(LW, LH, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.lutPass = new FSPass(LUT_FS, { uS: { value: new THREE.Vector3() }, uAlt: { value: 0 }, uMie: { value: 1 } });
    atmoUniforms.uSkyLUT.value = this.lut.texture;
    const mk = (env) => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
      uniforms: { ...atmoUniforms, uSunCol: { value: new THREE.Color() }, uMoonD: { value: new THREE.Vector3(0, 1, 0) }, uEnv: { value: env }, uCirrus: { value: 0.6 }, uStar: { value: 0 }, uGround: { value: new THREE.Color(0.1, 0.1, 0.1) }, uStarRot: { value: new THREE.Matrix3() } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); }', fragmentShader: SKY_FS });
    const geo = new THREE.SphereGeometry(100, 48, 32);
    this.mesh = new THREE.Mesh(geo, mk(0)); this.mesh.frustumCulled = false; this.mesh.renderOrder = -1000;
    this.env = new THREE.Scene(); this.envMesh = new THREE.Mesh(geo, mk(1)); this.envMesh.frustumCulled = false; this.env.add(this.envMesh);
    this.pmrem = new THREE.PMREMGenerator(renderer); this.envRT = null; this.key = ''; this.envKey = '';
    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3(); this.lightDir = new THREE.Vector3(); this.sunColor = new THREE.Color(); this.lightColor = new THREE.Color(); this.lightI = 1; this.exposure = 1; this.night = 0; this.sunEl = 0;
  }
  /** hours 0-24, weather object from weather.js, alt = camera altitude */
  update(hours, wx, alt, scene) {
    const lat = 54 * DEG, dec = 9 * DEG, ha = (hours - 13.2) * 15 * DEG;      // spring/late-summer sun for Ireland
    const se = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
    const az = Math.atan2(-Math.cos(dec) * Math.sin(ha), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(ha) * Math.sin(lat));
    this.sunEl = se; this.sunDir.set(Math.cos(se) * Math.sin(az), Math.sin(se), -Math.cos(se) * Math.cos(az));
    const mel = clamp(-se + 12 * DEG, 18 * DEG, 52 * DEG), maz = az + Math.PI * 0.86; this.moonDir.set(Math.cos(mel) * Math.sin(maz), Math.sin(mel), -Math.cos(mel) * Math.cos(maz));
    const U = atmoUniforms, mie = wx.mie, el = se / DEG;
    U.uSunD.value.set(this.sunDir.x, this.sunDir.y, this.sunDir.z, 0.92);
    const night = (this.night = 1 - smooth(-5, 5, el)); U.uNight.value = night;
    const T = sunTransmittance(se, 200, mie); this.sunColor.setRGB(T[0], T[1], T[2]).multiplyScalar(SUN_E);
    const overc = wx.overcast, moon = smooth(-3, -8, el);
    if (moon > 0) { this.lightDir.copy(this.moonDir); this.lightColor.setRGB(0.55, 0.68, 1); this.lightI = 0.15 * moon * (1 - overc * 0.85); }
    else { this.lightDir.copy(this.sunDir); if (this.lightDir.y < 0.015) { this.lightDir.y = 0.015; this.lightDir.normalize(); } const mx = Math.max(T[0], 1e-4); this.lightColor.setRGB(1, T[1] / mx, T[2] / mx); this.lightI = SUN_E * T[0] * (1 - overc * 0.9) * smooth(-3.2, 0.6, el); }
    const day = smooth(-9, 12, el);
    U.uGrey.value.setRGB(0.50, 0.535, 0.585).multiplyScalar(lerp(0.014, 1.0, day ** 2.2) * (1 - 0.68 * wx.dark));
    U.uNightSky.value.setRGB(0.0052, 0.0078, 0.0160).multiplyScalar(night);
    U.uHaze.value.set(3.2 / wx.vis, 1250, 2.7e-5, overc);
    U.uCld.value.set(wx.cover, wx.base, wx.top, wx.cover > 0.02 ? 0.72 * (1 - overc) : 0);
    this.exposure = lerp(5.2, lerp(2.9, 1.78, smooth(0, 16, el)), smooth(-9, 0, el)) * (1 + overc * 0.35) * (1 + 0.10 * wx.dark);
    for (const m of [this.mesh, this.envMesh]) { const u = m.material.uniforms; u.uSunCol.value.copy(this.sunColor).multiplyScalar(1 - overc); u.uMoonD.value.copy(this.moonDir); u.uCirrus.value = wx.cirrus * (1 - overc); u.uStar.value = night * (1 - overc * 0.95); u.uGround.value.setRGB(0.060, 0.063, 0.053).multiplyScalar(this.lightI * Math.max(0.1, this.lightDir.y) * 0.6 + 0.35 * day); u.uStarRot.value.setFromMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, Math.sin(lat), -Math.cos(lat)), hours * 15 * DEG)); }
    const key = `${se.toFixed(3)}|${Math.round(alt / 150)}|${mie.toFixed(2)}`;
    if (key !== this.key) { this.key = key; const u = this.lutPass.mat.uniforms; u.uS.value.copy(this.sunDir); u.uAlt.value = Math.max(0, alt); u.uMie.value = mie; this.lutPass.render(this.r, this.lut); this.r.setRenderTarget(null); }
    const ek = `${(se * 40) | 0}|${Math.round(alt / 900)}|${(overc * 8) | 0}|${mie.toFixed(1)}|${(wx.dark * 5) | 0}`;
    if (ek !== this.envKey) { this.envKey = ek; const old = this.envRT; this.envRT = this.pmrem.fromScene(this.env, 0, 1, 1000); scene.environment = this.envRT.texture; if (old) old.dispose(); this.onEnv?.(this.envRT.texture); }
  }
}
