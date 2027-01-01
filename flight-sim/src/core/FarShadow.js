// Long-range sun shadow: one big orthographic depth map around the aircraft, refreshed only when the sun or the viewer has moved enough.
import * as THREE from 'three';
import { atmoUniforms } from '../world/atmosphere.js';
export class FarShadow {
  constructor() { this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 16000); this.c = new THREE.Vector3(1e9, 0, 0); this.l = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.hide = []; this.size = 0; this.age = 99; this.dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.dummy.needsUpdate = true; atmoUniforms.uFarMap.value = this.dummy; }
  set(size, half) { if (size === this.size && half === this.half) return; this.rt?.depthTexture.dispose(); this.rt?.dispose(); this.size = size; this.half = half; this.rt = null; this.c.x = 1e9; atmoUniforms.uFarP.value.z = 0; if (!size) return;
    const d = new THREE.DepthTexture(size, size, THREE.FloatType); d.minFilter = d.magFilter = THREE.NearestFilter; this.rt = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
  update(r, scene, cam, L, start, dt, force) {
    if (!this.rt) return; const U = atmoUniforms, f = this.v || (this.v = new THREE.Vector3()), h = this.half; U.uFarP.value.x = start; this.age += dt;
    cam.getWorldDirection(f); f.y = 0; const l = f.length(); if (l > .05) f.multiplyScalar(h * .55 / l); f.x += cam.position.x; f.z += cam.position.z; f.y = 40;
    const moved = f.distanceTo(this.c), turned = this.l.distanceTo(L); if (!force && moved < h * .12 && turned < .004 && this.age < 12) return; if (!force && this.age < .7 && moved < h * .5) return; this.age = 0; this.c.copy(f); this.l.copy(L);
    const c = this.cam; c.left = c.bottom = -h; c.right = c.top = h; c.position.copy(f).addScaledVector(L, 8000); c.up.set(0, 1, 0); if (Math.abs(L.y) > .99) c.up.set(0, 0, 1); c.lookAt(f); c.updateMatrixWorld(); // snap to texels
    const t = 2 * h / this.size, q = new THREE.Vector3(f.x, f.y, f.z).applyMatrix4(c.matrixWorldInverse); void q; c.updateProjectionMatrix();
    const vis = this.hide.map((o) => o.visible); this.hide.forEach((o) => { o.visible = false; }); const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; U.uDepthOnly.value = 1; U.uFarP.value.z = 0;
    U.uFarMap.value = this.dummy; r.setRenderTarget(this.rt); r.clear(); r.render(scene, c); r.setRenderTarget(null); U.uFarMap.value = this.rt.depthTexture; U.uDepthOnly.value = 0; r.shadowMap.autoUpdate = au; this.hide.forEach((o, i) => { o.visible = vis[i]; });
    U.uFarM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); const el = Math.max(.06, L.y); U.uFarP.value.set(start, this.size, 1, (t * 1.3 * Math.sqrt(1 - el * el) / el + 1.2) / (c.far - c.near)); this.rev = r.state.buffers.depth.getReversed(); U.uFarR.value = this.rev ? 1 : 0;
  }
}
