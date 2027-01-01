import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { QUALITY } from './core/quality.js';
import * as geo from './world/geo.js';
import { makeGroundTiles } from './world/groundtiles.js';
import { Terrain, makeTerrainMaterial } from './world/terrain.js';
import { Water } from './world/water.js';
import { Autogen } from './world/autogen.js';
import * as jm from './aircraft/model.js';
import * as ab from './airport/build.js';
import * as nv from './sim/nav.js';
import * as li from './world/lights.js';
import { WEATHER } from './world/weather.js';
const T = (n, f) => { const t = performance.now(); const r = f(); console.log(n, (performance.now() - t).toFixed(0)); return r; };
T('geo', () => geo.buildGeo());
const q = QUALITY[new URLSearchParams(location.search).get('q') || 'high'];
const gt = T('tiles', () => { const g = makeGroundTiles(1024); let r; while (!(r = g.next()).done); return r.value; });
const e = T('engine', () => new Engine(document.getElementById('gl'), q));
const mat = makeTerrainMaterial(gt.texture), ter = new Terrain(e.scene, mat, q), wat = new Water(e.scene), ag = new Autogen(e.scene, gt.layers, q);
window.shot = (x, y, z, hdg, pitch, hours, wx, fov = 60) => { const c = e.cam; c.fov = fov; c.updateProjectionMatrix(); c.position.set(x, y, z); c.rotation.order = 'YXZ'; c.rotation.set(pitch * Math.PI / 180, -hdg * Math.PI / 180, 0); T('terrain', () => { for (let i = 0; i < 12; i++) ter.update(c.position, 1000); }); T('autogen', () => ag.update(c.position, 1e9)); const w = WEATHER[wx]; wat.update(c.position, 10, { night: 0 , ...e.sky}, w); T('render', () => { e.forceFar = true; e.render(10, hours, w, .016); e.forceFar = false; wat.update(c.position, 10, e.sky, w); for (let i = 0; i < 3; i++) e.render(10, hours, w, .016); }); return JSON.stringify(e.r.info.render); };
for (const k in geo.AIRPORTS) { nv.buildTaxiGraph(geo.AIRPORTS[k]); T('airport ' + k, () => ab.buildAirport(geo.AIRPORTS[k], e.scene, q)); }
const j = T('jet', () => new jm.PlayerJet()); e.scene.add(j.group); window.J = j; j.s = { flapPos: 0, spoilerPos: 0, inRoll: 0, inPitch: 0, inYaw: 0, gearPos: 1, n1: [.2, .2], onGround: true };
const put = (o, g, h) => { o.position.set(g.x, g.airport.elev + h, g.z); o.rotation.y = -g.hdg * Math.PI / 180; }; put(j.group, geo.AIRPORTS.EIDW.gates[4], 3.35);
{ const fl = [['A320', 'EIN'], ['A320', 'EZY'], ['B738', 'RYR'], ['B738', 'EXS'], ['AT72', 'EAI'], ['A320', 'BAW'], ['B738', 'RYR']]; let n = 0; for (const k in geo.AIRPORTS) for (const g of geo.AIRPORTS[k].gates) { n++; if (g === geo.AIRPORTS.EIDW.gates[4] || n % 3 === 0) continue; const [t, c] = g.bridge ? (n % 2 ? ['A333', 'EIN'] : ['A320', 'DLH']) : g.ryr ? ['B738', 'RYR'] : fl[n % fl.length]; const o = jm.buildTraffic(t, c); put(o, g, o.userData.T.gear); e.scene.add(o); } }
window.jet = (dx, dy, dz, tx, ty, tz, hours, wx, st = {}, fov = 45) => { Object.assign(j.s, st); for (let i = 0; i < 60; i++) j.animate(j.s, .1); const p = j.group.position; return cam(p.x + dx, p.y + dy, p.z + dz, p.x + tx, p.y + ty, p.z + tz, hours, wx, fov); };
const cam = (x, y, z, tx, ty, tz, hours, wx, fov) => { const c = e.cam; c.fov = fov; c.updateProjectionMatrix(); c.position.set(x, y, z); c.rotation.set(0, 0, 0); c.lookAt(tx, ty, tz); for (let i = 0; i < 12; i++) ter.update(c.position, 1000); ag.update(c.position, 1e9); const w = WEATHER[wx]; wat.update(c.position, 10, e.sky, w); const lm = li.lightMaterial().uniforms; lm.uT.value = 10; lm.uPx.value = e.Hh / (2 * Math.tan(fov * Math.PI / 360)); ab.paveU.uWet.value = mat.userData.u.uWet.value = w.rain; for (const k in geo.AIRPORTS) geo.AIRPORTS[k].signMat.emissiveIntensity = e.sky.night * .5; e.forceFar = true; e.render(10, hours, w, .016); e.forceFar = false; for (let i = 0; i < 3; i++) e.render(10, hours, w, .016); return JSON.stringify(e.r.info.render); };
/** local airport coords camera */
window.ap = (k, en, h, n2, te, tn, th, hours, wx, fov = 55) => { const A = geo.AIRPORTS[k], a = A.toWorld(en, n2), b = A.toWorld(te, tn); return cam(a[0], A.elev + h, a[1], b[0], A.elev + th, b[1], hours, wx, fov); }; { const cnt = (o) => { let t = 0; o.traverse((m) => { if (m.isMesh) { const g = m.geometry; t += (g.index ? g.index.count : g.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); } }); return Math.round(t); }; console.log('tris jet', cnt(j.group), 'A320', cnt(jm.buildTraffic('A320', 'EIN')), 'A333', cnt(jm.buildTraffic('A333', 'EIN')), 'apt', cnt(geo.AIRPORTS.EIDW.root), 'cars', geo.AIRPORTS.EIDW.carChunks.length); }
window.ready2 = true;
e.far.hide.push(wat.mesh); window.G = geo; window.E = e; window.ready = true;
