// Keyboard, mouse, gamepad and touch, reduced to a few analogue axes plus named actions.
import { clamp, damp } from '../core/math.js';

export const KEYS = {
  KeyG: 'gear', KeyF: 'flapsDown', KeyB: 'parking', KeyT: 'auto', KeyV: 'cockpit', KeyC: 'camera', KeyH: 'guides', KeyJ: 'hud', KeyM: 'map', KeyN: 'skip', KeyP: 'action', Enter: 'action',
  KeyL: 'lights', KeyX: 'spoiler', KeyK: 'copilot', KeyZ: 'warp', KeyO: 'nextDest', Escape: 'pause', Tab: 'map',
  Digit1: 'cam0', Digit2: 'cam1', Digit3: 'cam2', Digit4: 'cam3', Digit5: 'cam4', Digit6: 'cam5',
};
export class Input {
  constructor(el, onAction) {
    this.el = el; this.on = onAction; this.down = new Set(); this.ax = { pitch: 0, roll: 0, yaw: 0, thr: 0, brake: 0, rev: 0 }; this.look = { dx: 0, dy: 0, wheel: 0, t: -9, drag: false }; this.pad = {}; this.touch = { x: 0, y: 0, thr: 0, brake: 0 }; this.invert = false; this.enabled = false; this.ptr = new Map(); this.click = null; this.mouse = { x: 0, y: 0 };
    addEventListener('keydown', (e) => {
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') && e.code !== 'Escape') return; if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'PageUp', 'PageDown'].includes(e.code) && this.enabled) e.preventDefault(); if (e.repeat) return; this.down.add(e.code); this.lastKey = performance.now();
      const a = e.code === 'KeyF' && e.shiftKey ? 'flapsUp' : KEYS[e.code]; if (a) this.on(a);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    el.addEventListener('pointerdown', (e) => { this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() }); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } this.look.drag = true; });
    el.addEventListener('pointermove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; const p = this.ptr.get(e.pointerId); if (!p) return; if (this.ptr.size > 1) { const o = [...this.ptr.values()].find((q) => q !== p), d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y); this.look.wheel -= (d1 - d0) * 2.2; } else { this.look.dx += e.clientX - p.x; this.look.dy += e.clientY - p.y; } p.x = e.clientX; p.y = e.clientY; });
    const up = (e) => { const p = this.ptr.get(e.pointerId); if (p && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 5 && performance.now() - p.t < 400) this.click = { x: e.clientX, y: e.clientY }; this.ptr.delete(e.pointerId); this.look.drag = this.ptr.size > 0; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('wheel', (e) => { e.preventDefault(); this.look.wheel += clamp(e.deltaY, -160, 160); }, { passive: false }); el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  k(...c) { return c.some((x) => this.down.has(x)) ? 1 : 0; }
  /** Read devices into smoothed axes. pitch + = nose up, roll + = right */
  poll(dt) {
    const k = (...c) => this.k(...c), inv = this.invert ? -1 : 1, a = this.ax; let pitch = (k('ArrowDown', 'Numpad5', 'Numpad2') - k('ArrowUp', 'Numpad8')) * inv, roll = k('KeyD', 'ArrowRight', 'Numpad6') - k('KeyA', 'ArrowLeft', 'Numpad4'), yaw = k('KeyE') - k('KeyQ'), thr = k('KeyW', 'PageUp') - k('KeyS', 'PageDown'), brake = k('Space'), rev = k('KeyR'); this.keyPitch = pitch;
    const gp = (navigator.getGamepads?.() || []).find((g) => g?.connected); if (gp) { const d = (v) => (Math.abs(v) < .14 ? 0 : (v - Math.sign(v) * .14) / .86), b = (i) => gp.buttons[i]?.value || 0; roll += d(gp.axes[0] || 0); pitch += d(gp.axes[1] || 0) * inv; this.look.dx += d(gp.axes[2] || 0) * 620 * dt; this.look.dy += d(gp.axes[3] || 0) * 420 * dt; thr += b(7) - b(6); yaw += b(5) - b(4); brake = Math.max(brake, b(6) * .6); const map = { 0: 'action', 1: 'gear', 2: 'auto', 3: 'camera', 8: 'map', 9: 'pause', 10: 'guides', 11: 'cockpit', 12: 'flapsUp', 13: 'flapsDown', 14: 'lights', 15: 'skip' }; for (const i in map) { const p = b(i) > .5; if (p && !this.pad[i]) this.on(map[i]); this.pad[i] = p; } }
    const t = this.touch; roll += t.x; pitch += t.y * inv; thr += t.thr; brake = Math.max(brake, t.brake); const q = (n, v, r) => { a[n] = damp(a[n], clamp(v, -1, 1), v === 0 ? r * 1.5 : r, dt); if (Math.abs(a[n]) < .004) a[n] = 0; }; q('pitch', pitch, 7); q('roll', roll, 7); q('yaw', yaw, 7); a.thr = clamp(thr, -1, 1); a.brake = brake; a.rev = rev; return a;
  }
  takeLook() { const l = this.look, o = { dx: l.dx, dy: l.dy, wheel: l.wheel, drag: l.drag }; l.dx = l.dy = l.wheel = 0; return o; }
}
