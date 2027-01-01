// Sea and loughs: one camera-centred disc with animated normals, analytic sky reflection, depth tint and shoreline foam.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { coast, W, H, BX, BN, CELL } from './geo.js';
import { sat, rng } from '../core/math.js';

/** Tileable wave patch from a sum of directional sinusoids: rg = slope, b = height, a = crest sharpness */
function waveTexture() {
  const N = 256, r = rng(4242), w = []; for (let i = 0; i < 64; i++) { const k = 2 + 46 * Math.pow(i / 63, 1.5), a = (r() + r() + r() - 1.5) * 1.25; const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k); if (!kx && !ky) continue; const q = Math.hypot(kx, ky); w.push([kx * Math.PI * 2 / N, ky * Math.PI * 2 / N, r() * 6.283, Math.pow(q, -1.55), q]); }
  const H = new Float32Array(N * N), X = new Float32Array(N * N), Y = new Float32Array(N * N); let hm = 0, sm = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let h = 0, sx = 0, sy = 0; for (const [a, b, p, A] of w) { const t = a * x + b * y + p, c = Math.cos(t), s = Math.sin(t); h += A * s; sx += A * a * c; sy += A * b * c; } const o = y * N + x; H[o] = h; X[o] = sx; Y[o] = sy; hm = Math.max(hm, Math.abs(h)); sm = Math.max(sm, Math.abs(sx), Math.abs(sy)); }
  const d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { d[i * 4] = 128 + X[i] / sm * 127; d[i * 4 + 1] = 128 + Y[i] / sm * 127; d[i * 4 + 2] = 128 + H[i] / hm * 127; const x = i % N, y = i / N | 0, lap = H[y * N + (x + 1) % N] + H[y * N + (x + N - 1) % N] + H[((y + 1) % N) * N + x] + H[((y + N - 1) % N) * N + x] - 4 * H[i]; d[i * 4 + 3] = sat(.5 - lap / hm * 5) * 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
export class Water {
  constructor(scene) {
    const d = new Uint8Array(W * H); for (let i = 0; i < d.length; i++) d[i] = sat((-coast[i] + 60) / 700) * 255;
    const t = new THREE.DataTexture(d, W, H, THREE.RedFormat); t.unpackAlignment = 1; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    const g = new THREE.BufferGeometry(), pos = [], idx = [], rings = [0, 200, 800, 3000, 12000, 45000, 160000], S = 48;
    rings.forEach((r) => { for (let i = 0; i < S; i++) { const a = (i / S) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } });
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < S; i++) { const a = k * S + i, b = k * S + (i + 1) % S; idx.push(a, b, a + S, b, b + S, a + S); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...atmoUniforms, tCoast: { value: t }, tWave: { value: waveTexture() }, uTime: { value: 0 }, uSunC: { value: new THREE.Color() }, uL: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color() }, uRough: { value: 1 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */`precision highp float; varying vec3 vW; ${ATMO_GLSL} uniform sampler2D tCoast,tWave; uniform float uTime,uRough; uniform vec3 uSunC,uL,uAmb;
      vec4 wv(vec2 p,float s,float v,float an){ float c=cos(an),sn=sin(an); vec2 q=vec2(p.x*c+p.y*sn,-p.x*sn+p.y*c); vec4 t=texture2D(tWave,(q+vec2(-v*uTime,0.))/s); vec2 g=t.xy*2.-1.; return vec4(g.x*c-g.y*sn,g.x*sn+g.y*c,t.z,t.w); }
      void main(){ vec3 rel=vW-cameraPosition; float dist=length(rel); vec3 V=rel/dist; vec2 p=vec2(vW.x,-vW.z); vec2 cu=(p-vec2(${BX}.,${BN}.))/vec2(${W * CELL}.,${H * CELL}.); float dp=texture2D(tCoast,cu).r; if(cu.x>1.||cu.y<0.||cu.y>1.) dp=1.; float shelt=mix(.35,1.,smoothstep(.0,1.,dp));
        float n1=texture2D(uNoise,p/5200.+uTime*.0004).r, n2=texture2D(uNoise,p.yx/1900.-uTime*.0009).g; float gust=mix(.55,1.35,smoothstep(.25,.75,n1*.6+n2*.4));
        float q0=textureLod(uNoise,p/2300.+.37,4.5).b, q1=textureLod(uNoise,p.yx/3100.+.11,4.5).r; vec2 wq=p+(vec2(q0,q1)-.5)*260.;   // bend the wave field so the tile never lines up with itself
        float k1=1.-smoothstep(900.,5200.,dist), k2=1.-smoothstep(350.,2000.,dist), k3=1.-smoothstep(1800.,11000.,dist), mx=smoothstep(.35,.65,q1);
        vec4 a=wv(wq,410.,11.,.35)*k3+(1.-k3)*vec4(0.,0.,.5,.5), b=mix(wv(wq,137.,6.5,-.25),wv(wq,173.,7.1,.62),mx)*k1+(1.-k1)*vec4(0.,0.,.5,.5), d=wv(p,39.,3.6,.75)*k2, e=wv(p,11.3,1.9,-.6)*k2; vec2 n=a.xy*.26+b.xy*.34+d.xy*.42+e.xy*.40;
        float w1=texture2D(uNoise,p/vec2(640.,1500.)+uTime*.0011).g-texture2D(uNoise,p/vec2(900.,2300.)-uTime*.0008).r; n+=vec2(w1,w1*.35)*.10*(1.-k2); n*=.30*uRough*shelt*gust;
        float flat2=smoothstep(700.,9000.,dist); vec3 N=normalize(vec3(n.x,1.,-n.y)); float nv=max(dot(-V,N),.0); float F=.02+.98*pow(1.-nv,5.)*mix(.92,.56,flat2); vec3 R=reflect(V,N); R.y=abs(R.y)+.03+.10*flat2; R=normalize(R);
        vec3 refl=atmoSky(R); refl=mix(refl,uGrey,uHaze.w*.95); float sh=atmoCloudShadow(vW);
        vec3 deep=vec3(.006,.030,.042), shal=vec3(.026,.060,.058); vec3 body=mix(shal,deep,smoothstep(.05,.55,dp)); body*=mix(.72,1.3,n1*.5+n2*.5); body*=1.+.5*(b.z-.5)*shelt; vec3 irr=uSunC*max(uL.y,0.)*.32*sh+uAmb;
        vec3 c=body*irr*2.2*(1.-F)+refl*F; vec3 Hh=normalize(uL-V); float nh=max(dot(N,Hh),0.); float al=mix(.0024,.040,smoothstep(150.,9000.,dist))*mix(.8,1.3,gust); float D=al/(3.14159*pow(nh*nh*(al-1.)+1.,2.)); c+=uSunC*min(D,40.)*F*.55*sh*step(0.,uL.y);
        float ns=texture2D(uNoise,p/61.+uTime*.006).r, nf=texture2D(uNoise,p/7.3-uTime*.013).a, sd=.086-dp; float lap=.5+.5*sin(dp*210.+uTime*.42+ns*9.); float foam=smoothstep(-.050,.0,sd)*smoothstep(.50,.80,nf*.55+ns*.25+lap*.34); foam=max(foam,smoothstep(-.010,.004,sd)*smoothstep(.25,.6,nf)*.8);
        vec2 wp=vec2(dot(p,vec2(.94,.34)),dot(p,vec2(-.34,.94))); float str=texture2D(uNoise,(wp+vec2(4.,0.)*uTime)/vec2(23.,7.)).a; float caps=smoothstep(.70,.95,a.w*.35+b.w*.45+gust*.16)*smoothstep(.42,.78,str)*smoothstep(.3,1.,dp)*smoothstep(.85,1.7,uRough)*.75*(1.-smoothstep(3500.,9000.,dist)); c=mix(c,(uSunC*max(uL.y,0.)*.28*sh+uAmb)*.95,clamp(foam*.62+caps*.6,0.,.8));
        gl_FragColor=vec4(atmoFog(c,rel),1.); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  update(cam, time, sky, wx) { this.mesh.position.set(Math.round(cam.x / 100) * 100, 0, Math.round(cam.z / 100) * 100); const u = this.mat.uniforms; u.uTime.value = time; u.uL.value.copy(sky.lightDir); u.uSunC.value.copy(sky.lightColor).multiplyScalar(sky.lightI); const g = u.uGrey.value; u.uAmb.value.setRGB(g.r * .9 + .002, g.g * 1.05 + .003, g.b * 1.15 + .005).multiplyScalar(.75); u.uRough.value = 0.6 + wx.wind * 0.045; }
}
