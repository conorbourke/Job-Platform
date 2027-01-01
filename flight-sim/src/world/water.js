// Sea and loughs: one camera-centred disc with animated normals, analytic sky reflection, depth tint and shoreline foam.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { coast, W, H, BX, BN, CELL } from './geo.js';
import { sat } from '../core/math.js';

export class Water {
  constructor(scene) {
    const d = new Uint8Array(W * H); for (let i = 0; i < d.length; i++) d[i] = sat((-coast[i] + 60) / 700) * 255;
    const t = new THREE.DataTexture(d, W, H, THREE.RedFormat); t.unpackAlignment = 1; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    const g = new THREE.BufferGeometry(), pos = [], idx = [], rings = [0, 200, 800, 3000, 12000, 45000, 160000], S = 48;
    rings.forEach((r) => { for (let i = 0; i < S; i++) { const a = (i / S) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } });
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < S; i++) { const a = k * S + i, b = k * S + (i + 1) % S; idx.push(a, b, a + S, b, b + S, a + S); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...atmoUniforms, tCoast: { value: t }, uTime: { value: 0 }, uSunC: { value: new THREE.Color() }, uL: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color() }, uRough: { value: 1 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */`precision highp float; varying vec3 vW; ${ATMO_GLSL} uniform sampler2D tCoast; uniform float uTime,uRough; uniform vec3 uSunC,uL,uAmb;
      vec2 nn(vec2 p,float s,vec2 v){ return texture2D(uNoise,(p+v*uTime)/s).rg-.5; }
      void main(){ vec3 rel=vW-cameraPosition; float dist=length(rel); vec3 V=rel/dist; vec2 p=vec2(vW.x,-vW.z); vec2 cu=(p-vec2(${BX}.,${BN}.))/vec2(${W * CELL}.,${H * CELL}.); float dp=texture2D(tCoast,cu).r; if(cu.x>1.||cu.y<0.||cu.y>1.) dp=1.; float shelt=mix(.35,1.,smoothstep(.0,1.,dp));
        float fade=1./(1.+dist*.00022); vec2 n=nn(p,620.,vec2(9.,4.))*.30+nn(p,171.,vec2(-5.,6.))*.34+nn(p,47.,vec2(3.,-3.5))*.40*(1.-smoothstep(900.,6000.,dist))+nn(p,13.,vec2(-1.6,1.9))*.45*(1.-smoothstep(150.,1400.,dist)); n*=.30*uRough*shelt;
        vec3 N=normalize(vec3(n.x,1.,-n.y)); float nv=max(dot(-V,N),.0); float F=.02+.98*pow(1.-nv,5.)*mix(1.,.62,smoothstep(500.,9000.,dist)); vec3 R=reflect(V,N); R.y=abs(R.y)+.02; R=normalize(R);
        vec3 refl=atmoSky(R); refl=mix(refl,uGrey,uHaze.w*.95); float sh=atmoCloudShadow(vW);
        vec3 deep=vec3(.006,.030,.042), shal=vec3(.045,.105,.098); vec3 body=mix(shal,deep,smoothstep(.05,.55,dp)); float turb=texture2D(uNoise,p/2900.).r; body*=mix(.8,1.25,turb); vec3 irr=uSunC*max(uL.y,0.)*.32*sh+uAmb;
        vec3 c=body*irr*2.2*(1.-F)+refl*F; vec3 Hh=normalize(uL-V); float nh=max(dot(N,Hh),0.); float a=mix(.0022,.018,smoothstep(200.,12000.,dist)); float D=a/(3.14159*pow(nh*nh*(a-1.)+1.,2.)); c+=uSunC*min(D,40.)*F*.55*sh*step(0.,uL.y);
        float sd=(.086-dp); float w=texture2D(uNoise,p/38.+uTime*.012).r*.6+texture2D(uNoise,p/9.-uTime*.02).a*.4; float band=sin(dp*330.+uTime*.55+w*7.); float foam=smoothstep(-.075,-.0,sd)*smoothstep(.52,.75,w+.16*band); float caps=smoothstep(.80,.95,texture2D(uNoise,(p+vec2(6.,3.)*uTime)/97.).r*.5+texture2D(uNoise,(p.yx+vec2(2.,4.)*uTime)/23.).a*.35+texture2D(uNoise,p/1310.).g*.35)*smoothstep(.3,1.,dp)*uRough*.55*(1.-smoothstep(2500.,7000.,dist)); c=mix(c,(uSunC*max(uL.y,0.)*.28*sh+uAmb)*.95,clamp(foam*.8+caps*.6,0.,.85));
        gl_FragColor=vec4(atmoFog(c,rel),1.); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  update(cam, time, sky, wx) { this.mesh.position.set(Math.round(cam.x / 100) * 100, 0, Math.round(cam.z / 100) * 100); const u = this.mat.uniforms; u.uTime.value = time; u.uL.value.copy(sky.lightDir); u.uSunC.value.copy(sky.lightColor).multiplyScalar(sky.lightI); const g = u.uGrey.value; u.uAmb.value.setRGB(g.r * .9 + .002, g.g * 1.05 + .003, g.b * 1.15 + .005).multiplyScalar(.75); u.uRough.value = 0.6 + wx.wind * 0.045; }
}
