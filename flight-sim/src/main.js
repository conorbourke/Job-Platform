// Entry point: boots the world behind a loading screen, then runs the frame loop.
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { QUALITY } from './core/quality.js';
import { clamp, damp, DEG, FT, FPM } from './core/math.js';
import { AIRPORTS, heightAt } from './world/geo.js';
import { World } from './game/world.js';
import { Session } from './game/session.js';
import { Input } from './game/input.js';
import { Cameras, CAMS } from './game/cameras.js';
import { HUD } from './ui/hud.js';
import { Menu, loader } from './ui/menu.js';
import { Audio } from './audio/audio.js';
import { Clock, Governor, LEVELS } from './core/pace.js';
import { WEATHER } from './world/weather.js';

const params = new URLSearchParams(location.search), DEV = params.has('dev');
const store = { get() { try { return JSON.parse(localStorage.getItem('dub-bfs') || '{}'); } catch { return {}; } }, set(v) { try { localStorage.setItem('dub-bfs', JSON.stringify(v)); } catch { /* storage blocked on some file:// setups */ } } };
const canvas = document.getElementById('gl'), ui = document.getElementById('ui');
const tick = () => new Promise((r) => setTimeout(r, 0));

function gpuGuess() { try { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return null; const x = c.getExtension('WEBGL_debug_renderer_info'), n = x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; c.getExtension('WEBGL_lose_context')?.loseContext(); return /swiftshader|llvmpipe|software|basic render/i.test(n) ? 'low' : /intel|mali|adreno|powervr|radeon\(tm\) graphics/i.test(n) ? 'medium' : 'high'; } catch { return 'high'; } }

class Game {
  constructor(cfg) { this.cfg = cfg; this.state = 'load'; this.time = 0; this.black = 1; this.blackTo = 0; this.hudOn = true; this.clock = new Clock(); this.gov = new Governor(); this.co = {}; this.lastAgl = 1e9; }
  async boot(load) {
    const q = QUALITY[this.cfg.quality]; this.e = new Engine(canvas, q); await tick(); this.w = new World(); for (const [f, t] of this.w.build(this.e, q)) { load.set(f * .94, t); await tick(); }
    load.set(.95, 'Warming up the engines'); await tick(); this.e.cam.position.set(AIRPORTS.EIDW.x, 200, -AIRPORTS.EIDW.N); this.w.ter.update(this.e.cam.position, 60); this.w.ag.update(this.e.cam.position, 200); if (params.get('warm') !== '0') { const done = this.w.traffic.prime(); this.w.traffic.populate(); await tick(); await this.e.warmUp(WEATHER.fair); done(); } load.set(.98, 'Checking the view'); await tick();
    const w = this.w; this.audio = new Audio(); this.audio.setVol(this.cfg.vol); this.audio.voice = this.cfg.voice; this.hud = new HUD(ui, (a) => this.action(a)); this.input = new Input(canvas, (a) => this.action(a)); this.input.invert = this.cfg.invert; this.cam = new Cameras(this.e); this.sim = new Session({ atc: (from, text, atc, cap) => { this.hud.caption(from, cap || text); this.audio.say(text, { atc: from === 'twr', crew: from === 'crew' }); }, say: (t, o) => this.audio.say(t, o), toast: (t, k) => this.hud.toast(t, k), sound: (n) => this.audio[n]?.(), event: (n, d) => this.event(n, d) }, { turnaround: w.turnaround, pushback: w.pushback, traffic: w.traffic });
    this.menu = new Menu(ui, this.cfg, { fly: () => this.fly(), resume: () => this.pause(false), restart: () => { this.menu.hide(); this.fly(); }, quit: () => this.title(), retry: () => this.cut(() => { this.menu.hide(); this.sim.retry(); this.state = 'play'; this.input.enabled = true; this.cam.snap = true; }), change: (k, v) => this.change(k, v) });
    this.hits = new THREE.Raycaster(); this.touchUI(); const first = () => this.audio.init(); addEventListener('pointerdown', first); addEventListener('keydown', first); addEventListener('resize', () => { this.e.resize(); this.hud.mini.resize(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play' && !DEV) this.pause(true); }); canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.hud.toast('The graphics card reset. Reload the page to carry on.', 'bad'); });
  }
  save() { store.set(this.cfg); }
  change(k, v) {
    const c = this.cfg; this.save(); if (k === 'quality') { c.manualQ = true; this.setQuality(v); } if (k === 'vol') this.audio.setVol(v); if (k === 'voice') { this.audio.voice = v; if (!v) this.audio.hush(); } if (k === 'invert') this.input.invert = v; if (k === 'flow') this.sim.flow = +v; if (k === 'wx') this.sim.setWeather(v, this.state === 'title'); if (k === 'hours') this.sim.hours = v; if (this.state === 'title' && (k === 'from' || k === 'to')) { clearTimeout(this.rt); this.rt = setTimeout(() => this.attract(), 250); }
  }
  setQuality(n) { const q = QUALITY[n]; this.cfg.quality = n; this.gov.level = 0; this.gov.reset(); this.e.scale = 1; this.e.setQuality(q); this.w.ter.lod = q.terrainLod; this.w.ag.q = q; this.w.ag.key = null; }
  cut(fn) { this.pendingCut = fn; this.blackTo = 1; if (DEV) { fn(); this.pendingCut = null; this.blackTo = 0; this.settle(); } }
  /** after a teleport: rebuild scenery around the camera before fading back in */
  settle() { const f = this.sim.f; this.w.pose(f, .016); this.cam.snap = true; this.cam.mix = 0; this.cam.update(.016, f, this.w.jet, { dx: 0, dy: 0, wheel: 0 }, AIRPORTS); this.w.warm(this.e.cam.position); this.e.forceFar = true; }
  attract() { const at = () => { this.sim.begin({ ...this.cfg, start: 'gate' }); this.sim.time = 0; this.cam.set(5); this.cam.att = -2.15; this.cam.t = 26; this.cam.od = 66; this.cam.op = .13; }; this.audio.hush(); this.cut(at); }
  title() { this.state = 'title'; this.hud.show(false); this.hud.toggleMap(false); this.input.enabled = false; this.attract(); this.menu.title(); document.body.classList.remove('touch'); }
  fly() { this.audio.init(); this.save(); this.cut(() => { this.menu.hide(); this.sim.flow = +this.cfg.flow; this.sim.begin({ ...this.cfg }); this.cam.att = 0; this.cam.set(1); this.cam.yaw = this.cfg.start === 'gate' ? .9 : 0; this.cam.pitch = .2; this.cam.dist = 47; this.cam.head = null; this.state = 'play'; this.input.enabled = true; this.hud.show(this.hudOn); if (this.isTouch) document.body.classList.add('touch'); if (!this.cfg.tips) { this.cfg.tips = 1; this.save(); setTimeout(() => this.hud.toast(this.isTouch ? 'Drag the picture to look around. Auto flies it for you.' : 'V switches between cockpit and outside. M opens the route map.'), 2500); } }); }
  pause(on) { if (on && this.state === 'play') { this.state = 'pause'; this.cfg.wx = this.sim.wxName; this.cfg.hours = Math.round(this.sim.hours * 4) / 4; this.menu.pause(); this.audio.hush(); } else if (!on && this.state === 'pause') { this.state = 'play'; this.menu.hide(); this.last = 0; } }
  action(a) {
    if (a === 'pause') { if (this.hud.mapOpen) return this.hud.toggleMap(false); if (this.state === 'play') this.pause(true); else if (this.state === 'pause') this.pause(false); return; } if (this.state !== 'play') return; const c = this.cam; if (/^cam\d/.test(a)) { c.set(+a[3]); this.hud.toast(CAMS[+a[3]]); return; }
    switch (a) { case 'cockpit': c.toggleCockpit(); this.hud.toast(c.name); break; case 'camera': c.set((c.mode + 1) % CAMS.length); this.hud.toast(c.name); break; case 'map': this.hud.toggleMap(); break; case 'hud': this.hudOn = !this.hudOn; this.hud.show(this.hudOn); break; case 'lights': this.w.lightsOn = !this.w.lightsOn; this.audio.click(); this.hud.toast(this.w.lightsOn ? 'Lights on' : 'Lights off'); break; case 'nextDest': this.sim.nextDest(); break; default: this.sim.action(a); }
  }
  event(n, d) {
    if (n === 'cut') this.cut(d); else if (n === 'touchdown') { this.w.touchdown(this.sim.f, d); this.audio.touchdown(clamp(d.fpm / 500, 0, 1)); this.cam.shake = clamp(d.fpm / 420, .1, 1.4); } else if (n === 'landed') this.hud.toast(`${d.grade}: ${d.fpm} ft/min`, d.fpm > 520 ? 'warn' : ''); else if (n === 'report') this.hud.report(d);
    else if (n === 'crash') { const f = this.sim.f; this.w.parts.boom(f.x, f.y - 2, f.z); this.audio.hush(); this.audio.crash(); this.cam.shake = 2; if (this.cam.mode === 0 || this.cam.mode === 2) this.cam.set(1); this.input.enabled = false; clearTimeout(this.cr); this.cr = setTimeout(() => { if (this.sim.crash) { this.state = 'crash'; this.menu.crash(d, this.tip(d)); } }, DEV ? 0 : 2600); }
  }
  tip(w) { return /water|Ditched/.test(w) ? 'The sea is not on the route. Keep the altitude marker on the map in the green.' : /ground at|strike/.test(w) ? 'Slow down and flatten the descent in the last 50 feet, or press T and let autoland show you how.' : /airfield/.test(w) ? 'Line up with the centre of the cone on the map, and keep the altitude arrow beside it in the green.' : /Collided|building/.test(w) ? 'Hold S to stop. Stay on the green route on the map and you will be clear of everything else on the ground.' : 'You restart from the last safe point.'; }

  /** simulation only, used by the loop and by tests */
  step(dt) { const ax = this.input.enabled ? this.input.poll(dt) : { pitch: 0, roll: 0, yaw: 0, thr: 0, brake: 0, rev: 0 }, n = Math.max(1, this.sim.warp | 0); for (let i = 0; i < n; i++) { this.time += dt; this.sim.step(dt, this.test || ax); this.w.traffic.update(dt, this.sim.pl, this.e.cam.position); } this.callouts(); }
  frame(dt) {
    const s = this.sim, f = s.f, e = this.e, play = this.state !== 'pause'; if (this.state === 'load') return; if (this.pendingCut && this.black > .97) { const fn = this.pendingCut; this.pendingCut = null; fn(); this.settle(); this.blackTo = 0; } if (play) this.step(dt); const sdt = play ? dt : 0;
    this.black = this.blackTo > this.black ? Math.min(1, this.black + dt * 4.5) : Math.max(0, this.black - dt * 1.9); e.black = this.black;
    this.w.pose(f, sdt); if (s.crash) this.w.jet.group.rotation.z += .0; this.cam.update(dt, f, this.w.jet, this.input.takeLook(), AIRPORTS); const n = (this.n = s.nav()), d = (this.d = s.deck(n)); this.clicks(); if (e.cockpitOn) { this.w.cockpit.update(d, { pitch: f.inPitch, roll: f.inRoll, yaw: f.inYaw, thr: f.throttle, spoiler: f.spoilerPos, gear: f.gearDown }, e.sky.night, null, dt); e.ckSun.position.copy(e.sky.lightDir).applyQuaternion((this._q ||= new THREE.Quaternion()).copy(this.w.jet.group.quaternion).invert()).multiplyScalar(6); }
    this.w.update(sdt, this.time, s, n, (delay) => this.audio.thunder(delay)); e.render(this.time, s.hours, s.wx, dt); e.forceFar = false; if (this.state !== 'title') this.hud.update(dt, { s, n, d, cockpit: e.cockpitOn, inv: this.cfg.invert });
    const moving = (a, b) => a !== b; this.audio.update({ paused: !play, n1: (f.n1[0] + f.n1[1]) / 2, ias: f.iasKt, onGround: f.onGround, gs: f.gs, gearMove: f.gearPos > .01 && f.gearPos < .99, flapMove: moving(Math.round((this.pf ?? f.flapPos) * 100), Math.round(f.flapPos * 100)), rain: s.wx.rain, inside: e.cockpitOn, dist: e.cam.position.distanceTo(this.w.jet.group.position), stall: f.stall, reverse: f.reverse, drag: f.gearPos + f.flapPos / 40 + f.spoilerPos, rough: f.slipT }); this.pf = f.flapPos;
  }
  clicks() { const c = this.input.click, e = this.e; if (!e.cockpitOn) { this.input.click = null; canvas.classList.remove('hot'); return; } this.hk = (this.hk || 0) + 1; if (!c && this.hk % 8) return; const p = c || this.input.mouse, v = (this._m ||= new THREE.Vector2()).set(p.x / innerWidth * 2 - 1, 1 - p.y / innerHeight * 2); this.hits.setFromCamera(v, e.ckCam); const h = this.hits.intersectObjects(this.w.cockpit.hot, false)[0]; canvas.classList.toggle('hot', !!h); canvas.title = h ? h.object.userData.tip : ''; if (c) { this.input.click = null; if (h) { const a = h.object.userData.act; this.action({ ap: 'auto', flapDn: 'flapsDown', flapUp: 'flapsUp' }[a] || a); } } }
  /** radio-altimeter callouts and ground-proximity warnings */
  callouts() {
    const s = this.sim, f = s.f, a = f.agl / FT, A = this.audio, fpm = f.vy / FPM; if (this.state !== 'play') { this.lastAgl = a; return; } if (!f.onGround && a < this.lastAgl) { for (const h of [1000, 500, 100, 50, 40, 30, 20, 10]) if (this.lastAgl > h && a <= h && (s.phase === 'approach' || h > 400)) A.say(h === 1000 ? 'one thousand' : h === 500 ? 'five hundred' : h === 100 ? 'one hundred' : String(h), { pri: h <= 50, rate: 1.35 }); if (this.lastAgl > 200 && a <= 200 && s.phase === 'approach') A.say('minimums', { rate: 1.3 }); } this.lastAgl = a; s.gp = null; if (f.onGround || s.crash) return;
    if (a < 2400 && a > 35 && fpm < -(1450 + a * .95)) { s.gp = 'PULL UP'; A.say(fpm < -(2400 + a * 1.1) ? 'pull up' : 'sink rate', { key: 'sink', gap: 2600, pri: 1, rate: 1.25 }); } if (Math.abs(f.roll) > 38 * DEG) A.say('bank angle', { key: 'bank', gap: 4200, rate: 1.25 }); if (s.gp === null && a < 1900 && a > 60 && f.airborneT > 25 && !s.g?.final) { for (const t of [5, 10, 15]) { const x = f.x + f.vx * t, z = f.z + f.vz * t; if (heightAt(x, z) + 45 > f.y + f.vy * t && heightAt(x, z) > 60) { s.gp = 'TERRAIN'; A.say('terrain. pull up', { key: 'terr', gap: 2800, pri: 1, rate: 1.25 }); break; } } } if (a < 480 && a > 30 && f.gearPos < .9 && fpm < -150 && s.phase === 'approach') A.say('too low. gear', { key: 'gear', gap: 3600, pri: 1, rate: 1.2 });
  }
  /** keep the frame rate up by trading resolution, then quality */
  adapt(ms, now) {
    if (this.state !== 'play' && this.state !== 'title') return; const G = this.gov, r = G.step(ms, now, this.e.gpu.ms); if (!r) return;
    if (r === 'quality') { const o = ['low', 'medium', 'high', 'ultra'], i = o.indexOf(this.cfg.quality); if (i > 0 && !this.cfg.manualQ) { this.setQuality(o[i - 1]); this.hud.toast(`Graphics set to ${QUALITY[o[i - 1]].name} for smoother flying`); } return; } this.e.scale = LEVELS[G.level]; this.e.resize();
  }
  /** time the real scene behind the loading screen, so the first minute is not spent finding the right settings */
  async tune() {
    const gl = this.e.r.getContext(), px = new Uint8Array(4), run = () => { const t = performance.now(); this.e.render(1, this.sim.hours, this.sim.wx, .016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; }, time = () => { run(); run(); return Math.min(run(), run(), run(), run()); };
    let ms = time(); await tick(); for (const q of ['medium', 'low']) if (ms > 26 && !this.cfg.manualQ && QUALITY[this.cfg.quality].rank > QUALITY[q].rank) { this.setQuality(q); this.settle(); ms = time(); await tick(); }
    let i = 0; while (i < LEVELS.length - 1 && ms * LEVELS[i] ** 2 > 12.5) i++; this.gov.level = i; this.e.scale = LEVELS[i]; this.e.resize();
  }
  loop(t) { requestAnimationFrame((q) => this.loop(q)); const ms = this.last ? t - this.last : 16.7; this.last = t; if (this.state === 'load' || ms < 2) return; this.adapt(Math.min(ms, 200), t); this.frame(this.clock.next(ms)); }
  touchUI() {
    this.isTouch = matchMedia('(pointer: coarse)').matches; if (!this.isTouch) return; this.hud.touch = true; const p = document.createElement('div'); p.className = 'pads'; p.innerHTML = '<div class="top"><button data-a="auto">Auto</button><button data-a="cockpit">View</button><button data-a="gear">Gear</button><button data-a="map">Map</button><button data-a="pause">Menu</button></div><div class="col"><button data-t="1">Faster</button><button data-t="-1">Slower</button></div><div class="stick"><i></i></div>'; this.hud.root.append(p); const T = this.input.touch, st = p.querySelector('.stick'), k = st.firstChild; p.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => this.action(b.dataset.a))); p.querySelectorAll('[data-t]').forEach((b) => { b.addEventListener('pointerdown', () => { T.thr = +b.dataset.t; }); for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, () => { T.thr = 0; }); }); const mv = (e) => { const r = st.getBoundingClientRect(), x = clamp((e.clientX - r.left - 75) / 55, -1, 1), y = clamp((e.clientY - r.top - 75) / 55, -1, 1); T.x = x; T.y = y; k.style.transform = `translate(${x * 45}px,${y * 45}px)`; }; st.addEventListener('pointerdown', (e) => { st.setPointerCapture(e.pointerId); mv(e); }); st.addEventListener('pointermove', (e) => { if (e.buttons) mv(e); }); for (const e of ['pointerup', 'pointercancel']) st.addEventListener(e, () => { T.x = T.y = 0; k.style.transform = ''; });
  }
}

async function main() {
  const load = loader(ui); load.set(0, 'Starting'); await tick(); const guess = gpuGuess(); if (!guess) return load.fail('This browser has no WebGL 2, which the game needs. Use a current Chrome, Edge, Firefox or Safari with hardware acceleration turned on.');
  const cfg = { from: 'EIDW', to: 'EGAA', start: 'gate', hours: 17.5, wx: 'fair', quality: guess, easy: true, flow: 12, vol: .8, voice: true, invert: false, ...store.get() }; if (params.get('q')) cfg.quality = params.get('q'); if (!QUALITY[cfg.quality]) cfg.quality = 'high';
  const g = new Game(cfg); window.SIM = g; try { await g.boot(load); } catch (err) { console.error(err); return load.fail(`Something went wrong while building the world: ${err.message}`); }
  g.title(); if (DEV) { load.done(); g.black = g.blackTo = 0; window.ready = true; return; } { const fn = g.pendingCut; g.pendingCut = null; fn?.(); g.settle(); await g.tune(); } g.blackTo = 0; g.last = 0; requestAnimationFrame((t) => g.loop(t)); setTimeout(() => load.done(), 350);
}
void damp; main();
