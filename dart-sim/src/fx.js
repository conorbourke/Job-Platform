// Rain streaks, colour-light signals and headlights.
import * as THREE from 'three';
import { SolidB } from './build.js';
import { M, U } from './materials.js';
import { TRACK_D } from './terrain.js';
import { clamp01 } from './util.js';

export class Rain {
  constructor(scene, n = 5200) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const s = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) s[i] = Math.random(); g.setAttribute('iS', new THREE.InstancedBufferAttribute(s, 3)); g.instanceCount = 0; this.n = n; this.g = g;
    this.u = { uOff: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3(0, -9, 0) }, uCol: { value: new THREE.Color() }, uA: { value: 0 } };
    this.m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'attribute vec3 iS; uniform vec3 uOff; uniform vec3 uC; uniform vec3 uV; varying vec2 vQ; varying float vF; void main(){ vec3 B=vec3(34.,22.,34.); vec3 p=mod(iS*B+uOff,B)-B*.5; vec3 dir=uV*.022; vec3 side=normalize(cross(dir,p+vec3(.001)))*.0055*(1.+length(p)*.09); vec3 w=p+dir*position.y+side*position.x; vQ=vec2(position.x,position.y); float l=length(p); vF=smoothstep(.8,2.2,l)*smoothstep(17.,11.,l); gl_Position=projectionMatrix*viewMatrix*vec4(uC+w,1.); }', fragmentShader: 'uniform vec3 uCol; uniform float uA; varying vec2 vQ; varying float vF; void main(){ float a=(1.-vQ.x*vQ.x)*smoothstep(0.,.3,vQ.y)*smoothstep(1.,.7,vQ.y); gl_FragColor=vec4(uCol,a*vF*uA); }' }));
    this.m.frustumCulled = false; this.m.renderOrder = 8; scene.add(this.m); this.off = new THREE.Vector3();
  }
  update(dt, cam, vel, k, light) { this.m.visible = k > 0.02; if (!this.m.visible) return; const V = this.u.uV.value.set(1.6 - vel.x, -9.2, 0.9 - vel.z); this.off.addScaledVector(V, dt); this.off.x %= 34; this.off.y %= 22; this.off.z %= 34; const o = this.u.uOff.value, c = cam.position; const md = (a, b) => ((a % b) + b) % b; o.set(md(this.off.x + vel.x * 0, 34), md(this.off.y, 22), md(this.off.z, 34)); this.u.uC.value.copy(c); this.u.uCol.value.copy(light); this.u.uA.value = 0.34 * Math.min(1, k * 1.3); this.g.instanceCount = Math.round(this.n * clamp01(k)); }
}

const ON = { R: [[3, [26, 1.2, 0.6]]], Y: [[1, [24, 12, 0.8]]], YY: [[1, [24, 12, 0.8]], [0, [24, 12, 0.8]]], G: [[2, [1.2, 20, 8]]] };
export class SignalView {
  constructor(scene) {
    this.pool = []; const b = new SolidB(); b.c(0x9aa0a0); b.cyl(0, -0.4, 0, 0.085, 4.6, 0.075, 12); b.c(0x74797a); b.box(-0.22, -0.6, -0.22, 0.22, 0.15, 0.22); b.c(0x101213); b.box(-0.1, 3.5, -0.24, 0.06, 5.35, 0.24); b.c(0x0b0c0d); b.box(0.06, 3.4, -0.34, 0.075, 5.45, 0.34); for (let i = 0; i < 4; i++) for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI - Math.PI / 2 + Math.PI / 2, e = ((k + 1) / 7) * Math.PI; b.quad(0.07, 5.1 - i * 0.43 + Math.sin(a) * 0.14, Math.cos(a) * 0.14, 0.07, 5.1 - i * 0.43 + Math.sin(e) * 0.14, Math.cos(e) * 0.14, 0.3, 5.1 - i * 0.43 + Math.sin(e) * 0.15, Math.cos(e) * 0.15, 0.3, 5.1 - i * 0.43 + Math.sin(a) * 0.15, Math.cos(a) * 0.15); } b.c(0xb8bcbc); for (let i = 0; i < 9; i++) b.beam(-0.16, 0.5 + i * 0.36, -0.16, -0.16, 0.5 + i * 0.36, 0.16, 0.025); b.beam(-0.16, 0.2, -0.16, -0.16, 3.6, -0.16, 0.025); b.beam(-0.16, 0.2, 0.16, -0.16, 3.6, 0.16, 0.025); b.c(0xf0f0ec); b.box(0.08, 2.75, -0.15, 0.09, 3.15, 0.15);
    const g = b.geometry(), disc = new THREE.CircleGeometry(0.115, 20); disc.rotateY(Math.PI / 2); const hg = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 7; i++) { const G = new THREE.Group(), m = new THREE.Mesh(g, M.matte); m.castShadow = true; m.receiveShadow = true; G.add(m); const L = [0, 1, 2, 3].map((k) => { const d = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: 0x0a0a0a })); d.position.set(0.09, 5.1 - k * 0.43, 0); G.add(d); return d; }); const halos = [0, 1].map(() => { const h = new THREE.Mesh(hg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color() } }, vertexShader: 'varying vec2 v; void main(){ v=uv-.5; vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.); float s=.9+min(-c.z*.011,3.2); c.xy+=position.xy*s; c.z+=.25; gl_Position=projectionMatrix*c; }', fragmentShader: 'uniform vec3 c; varying vec2 v; void main(){ float r=length(v)*2.; float a=exp(-r*r*9.)*.5+max(0.,1.-r)*.05; gl_FragColor=vec4(c*a*smoothstep(1.,.8,r),1.); }' })); h.renderOrder = 7; G.add(h); return h; }); G.visible = false; scene.add(G); this.pool.push({ G, L, halos }); } this.o = {};
  }
  update(list, cam, night) {
    const near = this.near || (this.near = []); near.length = 0; for (const x of list) { if (!x.pos) { const d = -TRACK_D * x.dir, o = x.P.at(x.s, d - x.dir * 2.35, {}); x.pos = [o.x, o.y, o.z, Math.atan2(o.tz * x.dir, o.tx * x.dir)]; } const q = (x.pos[0] - cam.x) ** 2 + (x.pos[2] - cam.z) ** 2; if (q < 1300 * 1300) near.push([q, x]); } near.sort((a, b) => a[0] - b[0]);
    this.pool.forEach((p, i) => { const e = near[i]; p.G.visible = !!e; if (!e) return; const x = e[1]; p.G.position.set(x.pos[0], x.pos[1], x.pos[2]); p.G.rotation.y = Math.PI - x.pos[3]; for (const d of p.L) d.material.color.setRGB(0.01, 0.01, 0.01); p.halos.forEach((h) => (h.visible = false)); (ON[x.aspect] || []).forEach(([k, c], j) => { p.L[k].material.color.setRGB(...c).multiplyScalar(0.5); const h = p.halos[j]; h.visible = true; h.position.copy(p.L[k].position); h.material.uniforms.c.value.setRGB(...c).multiplyScalar(0.10 + 0.05 * night); }); });
  }
}
