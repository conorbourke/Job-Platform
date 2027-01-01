// Long-range sun shadow: one big orthographic depth map around the aircraft. It is refreshed a strip at a time into a
// spare map and swapped in when complete, so the refresh never shows up as a dropped frame.
import * as THREE from 'three';
import { atmoUniforms } from '../world/atmosphere.js';
const N = 6;
export class FarShadow {
  constructor() {
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 16000); this.c = new THREE.Vector3(1e9, 0, 0); this.l = new THREE.Vector3(); this.nc = new THREE.Vector3(); this.hide = []; this.size = 0; this.age = 99; this.step = -1; this.v = new THREE.Vector3();
    this.dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.dummy.needsUpdate = true; atmoUniforms.uFarMap.value = this.dummy;
  }
  set(size, half) {
    if (size === this.size && half === this.half) return; for (const t of [this.front, this.back]) { t?.depthTexture.dispose(); t?.dispose(); } this.size = size; this.half = half; this.front = this.back = null; this.step = -1; this.c.x = 1e9; atmoUniforms.uFarP.value.z = 0; atmoUniforms.uFarMap.value = this.dummy; if (!size) return;
    const mk = () => { const d = new THREE.DepthTexture(size, size, THREE.UnsignedShortType); d.minFilter = d.magFilter = THREE.NearestFilter; return new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }; this.front = mk(); this.back = mk();
  }
  update(r, scene, cam, L, start, dt, force) {
    if (!this.front) return; const U = atmoUniforms, f = this.v, h = this.half; U.uFarP.value.x = start; this.age += dt;
    if (this.step < 0 || force) {
      cam.getWorldDirection(f); f.y = 0; const l = f.length(); if (l > .05) f.multiplyScalar(h * .55 / l); f.x += cam.position.x; f.z += cam.position.z; f.y = 40;
      const moved = f.distanceTo(this.c), turned = this.l.distanceTo(L); if (!force && moved < h * .12 && turned < .004 && this.age < 12) return; if (!force && this.age < .7 && moved < h * .5) return;
      const c = this.cam; c.left = c.bottom = -h; c.right = c.top = h; c.position.copy(f).addScaledVector(L, 8000); c.up.set(0, 1, 0); if (Math.abs(L.y) > .99) c.up.set(0, 0, 1); c.lookAt(f); c.updateMatrixWorld(); this.nc.copy(f); this.l.copy(L); this.step = 0;
    }
    for (let n = force ? N : 1; n > 0; n--) this.strip(r, scene); if (this.step >= N) this.finish(r);
  }
  strip(r, scene) {
    const U = atmoUniforms, c = this.cam, S = this.size, y = Math.round(this.step * S / N), e = Math.round((this.step + 1) * S / N), t = this.back; this.step++;
    c.setViewOffset(S, S, 0, S - e, S, e - y); c.updateProjectionMatrix(); t.viewport.set(0, y, S, e - y); t.scissor.set(0, y, S, e - y); t.scissorTest = true;
    const vis = this.hide.map((o) => o.visible); this.hide.forEach((o) => { o.visible = false; }); const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; U.uDepthOnly.value = 1;
    r.setRenderTarget(t); r.clear(); r.render(scene, c); r.setRenderTarget(null); U.uDepthOnly.value = 0; r.shadowMap.autoUpdate = au; this.hide.forEach((o, i) => { o.visible = vis[i]; });
  }
  finish(r) {
    const U = atmoUniforms, c = this.cam, t = this.back; c.clearViewOffset(); c.updateProjectionMatrix(); t.viewport.set(0, 0, this.size, this.size); t.scissor.copy(t.viewport); this.back = this.front; this.front = t; this.step = -1; this.age = 0; this.c.copy(this.nc);
    U.uFarMap.value = t.depthTexture; U.uFarM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); const el = Math.max(.06, this.l.y), px = 2 * this.half / this.size; U.uFarP.value.set(U.uFarP.value.x, this.size, 1, (px * 1.3 * Math.sqrt(1 - el * el) / el + 1.6) / (c.far - c.near)); U.uFarR.value = r.state.buffers.depth.getReversed() ? 1 : 0;
  }
}
