// Vegetation: a handful of generated species, instanced near the camera, with impostors baked from the same meshes further out.
import * as THREE from 'three';
import { MB } from './build.js';
import { M, U, enhance } from './materials.js';
import { Rng, clamp } from './util.js';
import { CUT } from './textures.js';

export const SP = { SYC: 0, ASH: 1, OAK: 2, PINE: 3, CYP: 4, PALM: 5, BUSH: 6, GORSE: 7, POPLAR: 8 };
const SPEC = [
  { h: 11, r: 4.3, trunk: 0.28, tr: 0.3, leaf: 'leafA', n: 430, card: 2.1, tint: 0xffffff, sy: 0.95 },
  { h: 9.5, r: 3.2, trunk: 0.2, tr: 0.34, leaf: 'leafC', n: 340, card: 1.75, tint: 0xffffff, sy: 1.15 },
  { h: 10, r: 4.6, trunk: 0.36, tr: 0.26, leaf: 'leafB', n: 470, card: 2.1, tint: 0xffffff, sy: 0.82 },
  { h: 14, r: 4.2, trunk: 0.34, tr: 0.58, leaf: 'pine', n: 260, card: 2.4, tint: 0xffffff, sy: 0.55 },
  { h: 9, r: 1.5, trunk: 0.18, tr: 0.1, leaf: 'leafB', n: 260, card: 1.25, tint: 0xd0e0c8, sy: 2.7 },
  { h: 4.6, r: 1.3, trunk: 0.13, tr: 0.62, leaf: 'palm', n: 34, card: 1.9, tint: 0xffffff, sy: 1 },
  { h: 2.2, r: 1.5, trunk: 0.05, tr: 0.02, leaf: 'leafB', n: 110, card: 1.05, tint: 0xffffff, sy: 0.72 },
  { h: 1.9, r: 1.3, trunk: 0.04, tr: 0.02, leaf: 'leafC', n: 100, card: 0.95, tint: 0xfff0c0, sy: 0.72 },
  { h: 15, r: 1.9, trunk: 0.24, tr: 0.14, leaf: 'leafA', n: 340, card: 1.45, tint: 0xf0f4d8, sy: 3.3 },
];

function buildSpecies(i) {
  const o = SPEC[i], R = new Rng(i * 97 + 13), b = new MB(0, 0, 0, true), cy = o.h * o.tr + o.r * o.sy, top = o.h;
  b.ta = 0; b.m('bark', 0xffffff, 0, 0.8); b.seed = 0;
  if (o.trunk > 0.06) {
    b.cyl(0, -0.4, 0, o.trunk * 1.25, o.h * o.tr, o.trunk * 0.72, 7, false); b.cyl(0, o.h * o.tr, 0, o.trunk * 0.72, Math.min(top * 0.9, cy + o.r * o.sy * 0.5), o.trunk * 0.22, 5, false);
    if (i !== SP.PALM) for (let k = 0; k < 7; k++) { const a = k * 2.4 + R.range(-0.3, 0.3), y = o.h * (o.tr + R.range(-0.04, 0.26)), l = o.r * R.range(0.5, 0.85); b.beam(0, y, 0, Math.cos(a) * l, y + l * R.range(0.5, 0.95), Math.sin(a) * l, o.trunk * 0.5); }
  }
  b.ta = 255; b.m(o.leaf, o.tint);
  const L = b.layer;
  for (let k = 0; k < o.n; k++) {
    let x, y, z, sz = o.card * R.range(0.75, 1.2);
    if (i === SP.PALM) { const a = (k / o.n) * 6.283 * 5, e = R.range(-0.3, 1.25), c = Math.cos(e), s = Math.sin(e), dx = Math.cos(a) * c, dz = Math.sin(a) * c, px = -Math.sin(a) * sz * 0.36, pz = Math.cos(a) * sz * 0.36, y0 = o.h * 0.66; b.ao0 = 130; b.ao1 = 255; b.seed = 60; b.quad(-px, y0, -pz, px, y0, pz, px + dx * sz, y0 + s * sz, pz + dz * sz, -px + dx * sz, y0 + s * sz, -pz + dz * sz, 0, 0, 1, 1); continue; }
    // shell-weighted points in an ellipsoid
    const u = R.range(-1, 1), a = R.range(0, 6.283), q = Math.sqrt(1 - u * u), rr = Math.pow(R.range(0.18, 1), 0.42);
    x = Math.cos(a) * q * rr * o.r; z = Math.sin(a) * q * rr * o.r; y = cy + u * rr * o.r * o.sy; if (y < 0.3 && o.tr < 0.1) y = 0.3 + R.range(0, 0.4);
    const lump = 1 + 0.16 * Math.sin(a * 3 + u * 4 + i); x *= lump; z *= lump;
    const nx = x / o.r, ny = (y - cy) / (o.r * o.sy) + 0.35, nz = z / o.r, yaw = R.range(0, 6.283), pit = R.range(-0.9, 0.9), c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit);
    const ax = (c * sz) / 2, az = (s * sz) / 2, bx = (-s * sp * sz) / 2, by = (cp * sz) / 2, bz = (c * sp * sz) / 2;
    const depth = clamp(rr, 0, 1), ao = 0.34 + 0.66 * depth * (0.62 + 0.38 * clamp(ny * 0.5 + 0.5, 0, 1)); b.ao0 = ao * 215; b.ao1 = ao * 255; b.seed = 50 + 170 * depth * (y / o.h); b.layer = L;
    const f = R.chance(0.5) ? 1 : 0, v = b.v.bind(b);
    b.tri(v(x - ax - bx, y - by, z - az - bz, nx, ny, nz, f, 0), v(x + ax - bx, y - by, z + az - bz, nx, ny, nz, 1 - f, 0), v(x + ax + bx, y + by, z + az + bz, nx, ny, nz, 1 - f, 1, 1));
    b.tri(b.nv - 3, b.nv - 1, v(x - ax + bx, y + by, z - az + bz, nx, ny, nz, f, 1, 1));
  }
  return b.geometry();
}

const ATL = { cols: 4, rows: 3, cell: 256 };
export class Trees {
  constructor(scene, renderer, q) {
    this.q = q; this.R = q.treeR; this.cap = 420; this.scene = scene; this.chunks = new Set(); this.last = new THREE.Vector3(1e9, 0, 0);
    M.leafInst = enhance(M.leaf.clone(), null, 'x'); // placeholder, replaced just below
    this.geo = SPEC.map((_, i) => buildSpecies(i));
    const mat = M.leaf.clone(); mat.onBeforeCompile = M.leaf.onBeforeCompile; mat.customProgramCacheKey = () => 'leafInst'; mat.defines = { ...M.leaf.defines, INST_TINT: '' }; M.leafInst = mat;
    this.near = this.geo.map((g0) => {
      const g = g0.clone(), tint = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3); tint.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iTint', tint);
      const m = new THREE.InstancedMesh(g, mat, this.cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = M.cutDepth; scene.add(m); return m;
    });
    this.bake(renderer);
  }
  bake(r) {
    const { cols, rows, cell } = ATL, rt = new THREE.WebGLRenderTarget(cols * cell, rows * cell, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
    const rn = rt.clone(); const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uCutA: U.uCutA, uN: { value: 0 } },
      vertexShader: 'attribute vec4 aTint; attribute vec4 aData; varying vec2 vT; flat varying float vL; varying vec3 vC; varying float vA; varying vec3 vN; void main(){ vN=normal; vT=uv; vL=aData.x; vC=aTint.rgb*aTint.rgb; vA=aData.z/255.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'precision highp float; uniform highp sampler2DArray uCutA; varying vec2 vT; flat varying float vL; varying vec3 vC; varying float vA; varying vec3 vN; uniform float uN; void main(){ vec4 t=texture(uCutA,vec3(vT,vL)); if(t.a<.45) discard; if(uN>.5){ vec3 n=normalize(vN); n.z=abs(n.z); gl_FragColor=vec4(n*.5+.5,1.); return; } gl_FragColor=vec4(sqrt(t.rgb*vC*mix(.45,1.0,vA)),1.); }' });
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100), mesh = new THREE.Mesh(this.geo[0], mat); sc.add(mesh); mesh.frustumCulled = false;
    r.setClearColor(0x000000, 0); for (const t of [rn, rt]) { r.setRenderTarget(t); r.clear(); } const ac = r.autoClear; r.autoClear = false;
    this.dim = SPEC.map((o, i) => { const g = this.geo[i]; const bb = g.boundingBox, w = Math.max(-bb.min.x, bb.max.x) * 1.02, h = bb.max.y * 1.01; cam.left = -w; cam.right = w; cam.bottom = 0; cam.top = h; cam.position.set(0, 0, 50); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); mesh.geometry = g; for (const t of [rt, rn]) { mat.uniforms.uN.value = t === rn ? 1 : 0; t.viewport.set((i % cols) * cell, Math.floor(i / cols) * cell, cell, cell); t.scissor.copy(t.viewport); t.scissorTest = true; r.setRenderTarget(t); r.render(sc, cam); } return [w * 2, h]; });
    rt.scissorTest = rn.scissorTest = false; r.setRenderTarget(null); r.autoClear = ac; r.setClearColor(0, 1);
    this.uNear = { value: this.R };
    this.impMat = enhance(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9, alphaToCoverage: M.leaf.alphaToCoverage }), (sh) => {
      sh.uniforms.uImp = { value: rt.texture }; sh.uniforms.uImpN = { value: rn.texture }; sh.uniforms.uNearR = this.uNear;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iPos; attribute vec4 iDim; attribute vec3 iTint; varying vec2 vTU; varying vec3 vTint; varying float vLeaf; varying vec3 vBF; varying float vFl; uniform float uNearR; uniform float uTime; uniform float uWind;')
        .replace('#include <begin_vertex>', `vec3 wp=(modelMatrix*vec4(iPos.xyz,1.)).xyz; float ds=distance(wp.xz,cameraPosition.xz); float k=ds<uNearR?0.:1.; vec3 bf=vec3(cameraPosition.x-wp.x,0.,cameraPosition.z-wp.z); bf/=max(length(bf),.001); vBF=bf; vFl=sin(iPos.w*3.)>0.?1.:-1.;
          vec3 transformed=iPos.xyz+(vec3(bf.z,0.,-bf.x)*position.x*iDim.x*vFl+vec3(0.,position.y*iDim.y,0.))*k; transformed.x+=sin(uTime*.9+wp.x*.1)*.12*uWind*position.y; vTU=(vec2(mod(iDim.z,4.),floor(iDim.z/4.))+uv*.992+.004)/vec2(4.,3.); vTint=iTint; vLeaf=1.;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uImp; uniform sampler2D uImpN; varying vec3 vBF; varying float vFl; varying vec2 vTU; varying vec3 vTint; varying float vLeaf;')
        .replace('#include <map_fragment>', 'vec4 ti=texture2D(uImp,vTU); float al=ti.a; \n#ifdef ALPHA_TO_COVERAGE\n diffuseColor.a=clamp((al-.4)/max(fwidth(al),.0001)+.5,0.,1.); if(diffuseColor.a<.05) discard;\n#else\n if(al<.4) discard;\n#endif\n vec3 tc=ti.rgb/max(al,.06); diffuseColor.rgb*=tc*tc*vTint; vec3 tnn=texture2D(uImpN,vTU).rgb/max(al,.06)*2.-1.;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal=normalize((viewMatrix*vec4(vec3(vBF.z,0.,-vBF.x)*tnn.x*vFl+vec3(0.,tnn.y,0.)+vBF*max(tnn.z,.15),0.)).xyz);');
    }, 'impostor');
    this.impMat.defines = { ...this.impMat.defines, LEAF: '', ...(M.leaf.alphaToCoverage ? { ALPHA_TO_COVERAGE: '' } : {}) };
    // one card that turns to the camera; real normals come from the baked normal atlas
    const g = new THREE.BufferGeometry(), P = [], N = [], T = [], I = [];
    for (const [ax, az] of [[1, 0]]) { const n = P.length / 3; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { P.push((u - 0.5) * ax, v, (u - 0.5) * az); N.push((u - 0.5) * 1.3 * ax + az * 0.2, 0.55 + v * 0.3, (u - 0.5) * 1.3 * az + ax * 0.2); T.push(u, v); } I.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); this.cross = g;
  }
  /** Static impostor batch for a chunk. list: [species, x, y, z, scale, rot, tint] */
  batch(list, o) {
    const n = list.length, g = new THREE.InstancedBufferGeometry(); for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, this.cross.getAttribute(k)); g.setIndex(this.cross.index);
    const P = new Float32Array(n * 4), D = new Float32Array(n * 4), C = new Float32Array(n * 3); let r = 0;
    list.forEach((t, i) => { const d = this.dim[t[0]]; P.set([t[1] - o[0], t[2] - o[1], t[3] - o[2], t[5]], i * 4); D.set([d[0] * t[4], d[1] * t[4], t[0], 0], i * 4); C.set([t[6], t[6] * (t[7] || 1), t[6]], i * 3); r = Math.max(r, Math.hypot(t[1] - o[0], t[3] - o[2]) + 15); });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iDim', new THREE.InstancedBufferAttribute(D, 4)); g.setAttribute('iTint', new THREE.InstancedBufferAttribute(C, 3)); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), r);
    const m = new THREE.Mesh(g, this.impMat); m.position.set(...o); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.receiveShadow = false; return m;
  }
  /** Dense ground cover. arr: flat [x,y,z,scale,layer,rot,tint,warm]* */
  grassBatch(arr, o) {
    const n = arr.length / 8;
    if (!this.tuft) {
      const P = [], N = [], T = [], I = []; for (const a of [0, 1.05, 2.1]) { const k = P.length / 3, c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5; for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { P.push(u * c, v, u * s); N.push(-s * 0.35, 1, c * 0.35); T.push(u * 0.5 + 0.5, v); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); this.tuft = g;
      const base = M.leaf.onBeforeCompile; const mat = M.leaf.clone(); mat.defines = { ...M.leaf.defines }; mat.customProgramCacheKey = () => 'grass'; this.uGrassR = { value: this.q.grassR };
      mat.onBeforeCompile = (sh) => { base(sh); sh.uniforms.uGrassR = this.uGrassR; sh.vertexShader = sh.vertexShader.replace('attribute vec4 aTint; attribute vec4 aData;', 'attribute vec4 iA; attribute vec4 iB; uniform float uGrassR;')
        .replace(/vTUv = uv;[\s\S]*?vLeaf = aTint\.a;/, 'vTUv = uv; vLayer = iB.x; vTint = vec3( iB.z, iB.z * iB.w, iB.z * .94 ) * 1.18; vMisc = vec3( 0., .66 + .34 * uv.y, 0. ); vLeaf = 1.;')
        .replace('#include <begin_vertex>', 'vec3 gp = ( modelMatrix * vec4( iA.xyz, 1. ) ).xyz; float gd = distance( gp, cameraPosition ); float gk = iA.w * ( 1. - smoothstep( uGrassR * .55, uGrassR, gd + fract( iB.y * 7.7 ) * uGrassR * .3 ) ); float gc = cos( iB.y ), gs = sin( iB.y ); vec3 transformed = iA.xyz + vec3( ( position.x * gc - position.z * gs ) * gk * 1.15, position.y * gk * .72, ( position.x * gs + position.z * gc ) * gk * 1.15 ); float gw = uWind * position.y * gk; transformed.x += gw * ( sin( uTime * 1.8 + gp.x * .35 + gp.z * .2 ) * .13 + sin( uTime * 5.3 + gp.z * 2.1 ) * .04 ); transformed.z += gw * cos( uTime * 1.5 + gp.z * .31 ) * .1;')
        .replace(/\{ float amt = aData\.w[\s\S]*?\* \.03 \); \}/, ''); };
      this.grassMat = mat;
    }
    const g = new THREE.InstancedBufferGeometry(); for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, this.tuft.getAttribute(k)); g.setIndex(this.tuft.index); const A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const k = i * 8; A[i * 4] = arr[k] - o[0]; A[i * 4 + 1] = arr[k + 1] - o[1]; A[i * 4 + 2] = arr[k + 2] - o[2]; A[i * 4 + 3] = arr[k + 3]; B[i * 4] = arr[k + 4]; B[i * 4 + 1] = arr[k + 5]; B[i * 4 + 2] = arr[k + 6]; B[i * 4 + 3] = arr[k + 7]; }
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 130);
    const m = new THREE.Mesh(g, this.grassMat); m.position.set(...o); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.receiveShadow = true; const self = this, r = m.onBeforeRender; m.userData.grass = true; return m;
  }
  add(list) { this.chunks.add(list); this.last.x = 1e9; }
  remove(list) { this.chunks.delete(list); this.last.x = 1e9; }
  update(cam) {
    const p = cam.position; if (this.last.distanceToSquared(p) < 64) return; this.last.copy(p);
    const R2 = this.R * this.R, cnt = SPEC.map(() => 0);
    for (const L of this.chunks) for (let i = 0; i < L.length; i++) {
      const t = L[i], dx = t[1] - p.x, dz = t[3] - p.z; if (dx * dx + dz * dz > R2) continue;
      const k = t[0], n = cnt[k]; if (n >= this.cap) continue; cnt[k]++;
      const a = this.near[k].instanceMatrix.array, o = n * 16, s = t[4], c = Math.cos(t[5]) * s, q = Math.sin(t[5]) * s;
      a[o] = c; a[o + 1] = 0; a[o + 2] = q; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = s; a[o + 6] = 0; a[o + 7] = 0; a[o + 8] = -q; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0; a[o + 12] = t[1]; a[o + 13] = t[2]; a[o + 14] = t[3]; a[o + 15] = 1;
      const C = this.near[k].geometry.attributes.iTint.array; C[n * 3] = t[6]; C[n * 3 + 1] = t[6] * (t[7] || 1); C[n * 3 + 2] = t[6];
    }
    this.near.forEach((m, i) => { m.count = cnt[i]; m.visible = cnt[i] > 0; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iTint.needsUpdate = true; });
  }
}
