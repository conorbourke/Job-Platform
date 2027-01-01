// Renderer, cameras, lights and the per-frame render graph.
import { DUB_C, BEL_C } from '../world/geo.js';
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightShadow } from './SunShadow.js';
import { installAtmosphere, Sky, atmoUniforms } from '../world/atmosphere.js';
import { FarShadow } from './FarShadow.js';
import { Clouds } from '../world/clouds.js';
import { Post } from '../fx/post.js';
import { GpuTimer } from './pace.js';

export class Engine {
  constructor(canvas, q) {
    installAtmosphere();
    this.q = q; const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: false, reversedDepthBuffer: true, powerPreference: 'high-performance', stencil: false }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; r.setPixelRatio(1);
    this.rev = r.state.buffers.depth.getReversed();
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xffffff, 1, 2);      // only flips USE_FOG on; atmosphere.js supplies the maths
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.5, 400000); this.scene.add(this.cam);
    this.ckScene = new THREE.Scene(); this.ckCam = new THREE.PerspectiveCamera(70, 1, 0.03, 40);
    this.sky = new Sky(r); this.scene.add(this.sky.mesh); this.sky.onEnv = (t) => { this.ckScene.environment = t; };
    this.sun = new SunLight(0xffffff, 3); this.sun.shadow.dispose?.(); this.sun.shadow = new SunLightShadow(); this.sun.castShadow = true; this.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = q.shadowFar; this.sun.shadow.bias = 0; this.sun.shadow.normalBias = 0.16; this.scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0); this.scene.add(this.hemi);
    this.ckSun = new THREE.DirectionalLight(0xffffff, 3); this.ckSun.castShadow = true; this.ckSun.shadow.mapSize.set(1024, 1024); const sc = this.ckSun.shadow.camera; sc.left = sc.bottom = -2.2; sc.right = sc.top = 2.2; sc.near = .1; sc.far = 12; this.ckSun.shadow.normalBias = .012; this.ckSun.shadow.radius = 2; this.ckScene.add(this.ckSun, this.ckSun.target);
    this.ckAmb = new THREE.HemisphereLight(0xffffff, 0x555555, 0); this.ckScene.add(this.ckAmb);
    this.far = new FarShadow(); this.far.hide.push(this.sky.mesh); this.far.set(q.farShadow, q.farHalf); this.clouds = new Clouds(q, r); this.post = new Post(r, this.rev); this.gpu = new GpuTimer(r.getContext()); this.scale = 1; this.cockpitOn = false; this.wet = 0; this.black = 0; this.flash = 0; this.v = new THREE.Vector3();
    this.resize();
  }
  setQuality(q) { this.q = q; this.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sun.shadow.camera.far = q.shadowFar; this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.clouds.setQuality(q); this.far.set(q.farShadow, q.farHalf); this.resize(); }
  /** The canvas and the flight deck stay at screen resolution; only the world scales when the frame rate needs it */
  resize() {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.maxPR), k = pr * this.q.rtScale * this.scale, W = Math.max(64, Math.round(w * k)), Hh = Math.max(64, Math.round(h * k)), nw = Math.max(64, Math.round(w * pr)), nh = Math.max(64, Math.round(h * pr));
    if (W === this.W && Hh === this.Hh && nw === this.nw && nh === this.nh && this.sm === this.q.msaa) return; this.W = W; this.Hh = Hh; this.sm = this.q.msaa; if (nw !== this.nw || nh !== this.nh) { this.nw = nw; this.nh = nh; this.r.setSize(nw, nh, false); }
    this.post.build(W, Hh, this.q.msaa, nw, nh); this.clouds.resize(W, Hh, this.q.cloudScale); for (const c of [this.cam, this.ckCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }
  render(time, hours, wx, dt) {
    const r = this.r, cam = this.cam; r.info.reset(); this.gpu.begin(); cam.updateMatrixWorld();
    this.sky.update(hours, wx, cam.position.y, this.scene); const s = this.sky;
    this.sun.position.copy(s.lightDir).multiplyScalar(1000); this.sun.color.copy(s.lightColor); this.sun.intensity = s.lightI;
    const g = atmoUniforms.uGrey.value; this.hemi.intensity = 1; this.hemi.color.setRGB(g.r, g.g, g.b).multiplyScalar(wx.overcast * 1.5 + .05); this.hemi.groundColor.copy(this.hemi.color).multiplyScalar(.5);
    atmoUniforms.uCldOff.value.z = time; for (const [u, C, k] of [[atmoUniforms.uCityA.value, DUB_C, 1], [atmoUniforms.uCityB.value, BEL_C, .75]]) { const dx = C[0] - cam.position.x, dz = -C[1] - cam.position.z, d = Math.hypot(dx, dz) || 1, n = Math.min(1, d / 5000); u.set(dx / d, dz / d, k * n * 9000 / (9000 + d), k * (1 - n) * .6); }   // skyglow over the two cities
    if (wx.overcast < .7 && !this.noFar) this.far.update(r, this.scene, cam, s.lightDir, this.q.shadowFar, dt, this.forceFar); else atmoUniforms.uFarP.value.z = 0;
    if (this.cockpitOn) { this.ckSun.color.copy(s.lightColor); this.ckSun.intensity = s.lightI * (this.ckShade ?? 1); this.ckAmb.intensity = .75 * (1 - s.night) + .045; this.ckScene.environmentIntensity = 1.15; const k = this.ckCam; k.fov = cam.fov; k.updateProjectionMatrix(); r.setRenderTarget(this.post.cockpit); r.setClearColor(0, 0); r.clear(); r.render(this.ckScene, k); }
    r.setRenderTarget(this.post.scene); r.setClearColor(0, 0); r.clear(); if (this.cockpitOn) this.post.mask(this.wet); { const a = r.autoClear; r.autoClear = false; r.setRenderTarget(this.post.scene); r.render(this.scene, cam); r.autoClear = a; }
    if (this.q.ao) this.post.ao(cam);
    const useCl = wx.cover > .02; if (useCl) this.clouds.render(r, cam, this.post.scene.depthTexture, s, wx, time, this.rev, this.flash);
    const p = this.v.copy(s.sunDir).multiplyScalar(1e5).add(cam.position).project(cam); const front = s.sunDir.dot(cam.getWorldDirection(new THREE.Vector3())) > 0; const vis = front && s.sunEl > -.01 ? (1 - wx.overcast) * (this.sunVis ?? 1) : 0;
    this.post.composite(useCl ? this.clouds.rt : null, { cockpit: this.cockpitOn, near: cam.near, far: cam.far, time, wet: this.wet, exposure: s.exposure * (this.expMul || 1), sun: this._s = (this._s || new THREE.Vector3()).set(p.x, p.y, vis), sunCol: s.sunColor, black: this.black }); this.gpu.end();
  }
  /** Compile every shader and upload every texture now, while the loading screen is up, instead of the first time something comes into view */
  async warmUp(wx) {
    const r = this.r, keep = []; for (const S of [this.scene, this.ckScene]) S.traverse((o) => { keep.push([o, o.visible, o.frustumCulled, o.isInstancedMesh ? o.count : 0]); o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh && !o.count) o.count = 1; });
    r.setRenderTarget(this.post.scene); const jobs = [r.compileAsync(this.scene, this.cam), r.compileAsync(this.ckScene, this.ckCam)]; r.setRenderTarget(null); await Promise.race([Promise.all(jobs), new Promise((ok) => setTimeout(ok, 20000))]);
    const w = { ...wx, overcast: .3, cover: .5, rain: .5 }; for (const [ck, h] of [[false, 12], [true, 22]]) { this.cockpitOn = ck; this.wet = .5; this.forceFar = true; this.render(1, h, w, .016); } this.forceFar = false; this.cockpitOn = false; this.wet = 0; this.clouds.n = 0;
    for (const [o, v, f, c] of keep) { o.visible = v; o.frustumCulled = f; if (o.isInstancedMesh) o.count = c; }
  }
}
