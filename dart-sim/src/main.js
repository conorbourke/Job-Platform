import * as THREE from 'three';
import { buildSurfaceArrays, buildCutArrays, buildWaterNormals, buildNoiseTexture } from './textures.js';
import { U, M, buildMaterials, buildWater } from './materials.js';
import { Sky } from './sky.js';
import { Terrain } from './terrain.js';
import { Post, DEPTH_SPLIT } from './post.js';
import { PATHS } from './geo.js';
import { buildSigns } from './signs.js';
import { Trees } from './trees.js';
import { World } from './scenery.js';
import { registerStations } from './stations.js';
import { registerLandmarks, Ambience } from './landmarks.js';
import { TrainRenderer, placeCars, TRAIN_L } from './train.js';
import { People, Platform, Riders } from './people.js';
import { Traffic } from './traffic.js';
const q = { msaa: 4, skyW: 1024, skyH: 512, skyStrips: 32, ao: true, rays: true, tex: 512, treeR: 130, grassR: 75, view: 1300, fill: 1300 };
const cv = document.createElement('canvas'); cv.id = 'gl'; document.getElementById('app').append(cv);
const r = new THREE.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance' });
r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
const T = {}; const t0 = performance.now(); const lap = (n) => { T[n] = Math.round(performance.now() - t0); };
(async () => {
  const tick = async () => {};
  const s = await buildSurfaceArrays(q.tex, 8, tick); U.uAlb.value = s.albedo; U.uNrm.value = s.normal; lap('surf');
  const c = await buildCutArrays(q.tex, 8, tick); U.uCutA.value = c.albedo; U.uCutN.value = c.normal; lap('cut');
  U.uNoise.value = buildNoiseTexture(); buildMaterials(q); buildSigns(8); lap('mat');
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0, 1); scene.matrixWorldAutoUpdate = true;
  const sky = new Sky(r, q); lap('sky'); scene.add(sky.dome);
  const l0 = new THREE.DirectionalLight(0xffffff, 1); l0.castShadow = true; l0.shadow.mapSize.set(2048, 2048); const l1 = l0.clone(); l1.castShadow = true; l1.shadow.mapSize.set(2048, 2048);
  scene.add(l0, l0.target, l1, l1.target);
  const terr = new Terrain(scene); await terr.init(tick); lap('terr');
  scene.add(buildWater(buildWaterNormals())); lap('water');
  const cam = new THREE.PerspectiveCamera(55, 1, 0.5, 40000); const post = new Post(r, q);
  const trees = new Trees(scene, r, q); lap('trees'); const world = new World(scene, trees, terr, q); registerStations(world); registerLandmarks(world); lap('reg'); const tr = new TrainRenderer(scene); lap('train'); const people = new People(scene); const traffic = new Traffic(scene, world); const amb = new Ambience(scene); lap('rest');
  const plats = new Map(), riders = new Riders(4, 6);
  window.SIM = { world, trees, THREE, scene, cam, terr, sky, r, post, U, T, M,
    shot(w, h, s, d, up, yaw, pitch, hour, wx = {}) {
      wx = { cov: 0.42, dens: 1, grey: 0, haze: 9e-6, top: 1500, sun: 1, ...wx };
      r.setPixelRatio(1); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); post.size(w, h);
      const o = PATHS[window.PATH || 'H'].at(s, d); cam.position.set(o.x, o.y + up, o.z); const a = Math.atan2(o.tz, o.tx) + yaw; cam.lookAt(o.x + Math.cos(a) * 100, o.y + up + Math.tan(pitch) * 100, o.z + Math.sin(a) * 100); cam.updateMatrixWorld();
      const tb = performance.now(); let guard = 0; while (world.work(cam.position, 50) && guard++ < 3000); const tbb = performance.now() - tb; trees.update(cam); for (const c of world.chunks.values()) if (c.grassMesh) c.grassMesh.visible = Math.hypot(c.o[0] - cam.position.x, c.o[2] - cam.position.z) < 190; const v = cam.position; U.uTime.value += 3;
      { const P = PATHS[window.PATH || 'H']; const st = P.stations.reduce((a, b) => Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a); const T = (window.TRAIN ?? [st.s + 64.5, 1]), t = { id: 1, P, s: T[0], dir: T[1], v: 0, len: TRAIN_L, livery: window.LIV || 'dart', dest: 'Howth', doors: window.DOORS || 0, cars: placeCars(P, T[0], T[1], 6) };
        tr.begin(v); tr.draw(t, v); tr.end(); people.begin(v); for (const side of [-1, 1]) { const k = st.id + side; let p = plats.get(k); if (!p) plats.set(k, p = new Platform(st, side)); p.seed(34); if (window.SERVE && side < 0 && !p.job) { p.serve({ doors: [5.1,-5.1].flatMap((x) => [0,1,2,3,4,5].map((i) => 64.5 - 10.2 - i * 20.82 + x)), A: 40, B: 40, open: true }); } for (let i = 0; i < (window.PSTEPS || 1); i++) p.update(0.05, people, i === (window.PSTEPS || 1) - 1); } riders.draw(people, t, 160, v); people.end();
        for (let i = 0; i < 40; i++) traffic.update(0.1, v, [t]); amb.update(0.1, v, 1, new THREE.Color(0.8, 0.8, 0.8)); }
      M.wire.uniforms.uRes.value.set(w, h);
      sky.refreshAll(hour, wx, scene); const L = sky.liveUpdate(hour, wx); U.uSunDir.value.copy(L.dir); U.uNight.value = sky.params.night; U.uSunCol.value.copy(L.col).multiplyScalar(L.int);
      for (const [l, R, F] of [[l0, 45, 400], [l1, 320, 1500]]) { l.color.copy(L.col); l.intensity = L.int; l.target.position.copy(cam.position); l.target.updateMatrixWorld(); l.position.copy(cam.position).addScaledVector(L.dir, F / 2); const c = l.shadow.camera; c.left = c.bottom = -R; c.right = c.top = R; c.near = 1; c.far = F; c.updateProjectionMatrix(); l.shadow.bias = -0.0004; l.shadow.normalBias = R / 400; }
      const gl = r.getContext(); r.setRenderTarget(post.main); r.autoClear = true; gl.depthRange(DEPTH_SPLIT, 1); r.render(scene, cam); gl.depthRange(0, 1);
      const sn = L.dir.clone().multiplyScalar(1e4).add(cam.position).project(cam);
      post.render(cam, { ndc: sn, k: sn.z < 1 && Math.abs(sn.x) < 1.3 && Math.abs(sn.y) < 1.3 ? 0.25 : 0 }, window.EXP ?? 0.8);
      r.info.autoReset = false; r.info.reset(); r.setRenderTarget(post.main); r.render(scene, cam); const q2 = r.info.render.calls + ' calls ' + r.info.render.triangles + ' tris'; r.info.autoReset = true; return 'gen ' + Math.round(tbb) + 'ms ' + world.chunks.size + 'ch ' + world.fills.size + 'f ' + q2;
    } };
  lap('done'); window.READY = true;
})().catch((e) => { console.error(e.stack); window.READY = 'err'; });
