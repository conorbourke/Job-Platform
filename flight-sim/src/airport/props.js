// Small shared meshes: cars and ground vehicles.
import * as THREE from 'three';
import { GB } from '../aircraft/geom.js';

const CAR = (() => { const g = new GB(); g.color(1, 1, 1); g.box(0, .62, 0, 1.78, .58, 4.3); g.color(.06, .07, .09); g.grid([[[-.82, .9, -1.35], [-.82, .9, 1.75], [.82, .9, 1.75], [.82, .9, -1.35]], [[-.66, 1.42, -.55], [-.66, 1.42, 1.25], [.66, 1.42, 1.25], [.66, 1.42, -.55]]], true, false); g.color(.95, .95, .95); g.box(0, 1.44, .35, 1.3, .06, 1.78); g.color(.05, .05, .05); for (const x of [-.8, .8]) for (const z of [-1.35, 1.35]) g.cyl([x - .1, .32, z], [x + .1, .32, z], .32, .32, 10); g.color(1, .96, .85); for (const x of [-.62, .62]) g.box(x, .68, -2.16, .34, .14, .05); g.color(.7, .04, .03); for (const x of [-.62, .62]) g.box(x, .72, 2.16, .34, .14, .05); return g.build(true); })();
const COLS = [0xd8dadc, 0xb9bcc0, 0x2a2c30, 0x3c4046, 0x8f1d1a, 0x23406e, 0xf2f2f2, 0x6c7076, 0x1f3d2c, 0x93877a].map((c) => new THREE.Color(c));
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
export function carMesh(n) { const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .2 }); const mesh = new THREE.InstancedMesh(CAR, mat, n); mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false; return { mesh, set(i, x, y, z, rot, r, pitch = 0) { Q.setFromAxisAngle(UP, rot); M.compose(V.set(x, y, z), Q, ONE); mesh.setMatrixAt(i, M); if (r) mesh.setColorAt(i, COLS[Math.floor(r() * COLS.length)]); } }; }
