// The street, as a painted scale model. Everything is built from simple solids here, so there is nothing to download.
// Metres. x runs along the street, y is up, z comes towards the viewer. The front wall of the house stands at z = 1.
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const PAINT = { wall: 0x7fbfb4, trim: 0xf4f1ea, plain: 0xe6e8ea, stone: 0xcfd4d8, road: 0x8a93a5, door: 0x4f2ca3, dark: 0x23263d, tank: 0x2a2d44, wood: 0xa8764e, leaf: 0x5f9a6b, leaf2: 0x7bb07c, marigold: 0xf6b319, rose: 0xd8577d, steel: 0x9aa3b3, glass: 0x5c7f9c, figure: 0xf7f5f0, ink: 0x23263d, panel: 0x29407a, earth: 0xb58a68 };

/** Collects painted solids and turns them into one mesh. */
export class Kit {
  list = [];
  add(geo, colour, at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), n = g.attributes.position.count, c = new T.Color(colour), a = new Float32Array(n * 3);
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(new T.Euler(...turn)), new T.Vector3(...size)));
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute("color", new T.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    this.list.push(g); return this;
  }
  /** A box with softened edges, given by its centre on the ground plane and the height of its foot. */
  box(colour, [w, h, d], [x, foot, z], turn, r = 0.035) { return this.add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), colour, [x, foot + h / 2, z], turn); }
  rod(colour, r, h, [x, foot, z], turn, n = 16) { return this.add(new T.CylinderGeometry(r, r, h, n), colour, [x, foot + h / 2, z], turn); }
  ball(colour, r, at, size) { return this.add(new T.SphereGeometry(r, 20, 14), colour, at, undefined, size); }
  /** A rod between two points. */
  bar(colour, r, a, b) { const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), g = new T.CapsuleGeometry(r, d.length(), 4, 10); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())); return this.add(g, colour, A.add(B).multiplyScalar(0.5).toArray()); }
  mesh(material) { const m = new T.Mesh(mergeGeometries(this.list, false), material); m.castShadow = m.receiveShadow = true; for (const g of this.list) g.dispose(); this.list = []; return m; }
}

/** Matte paint. A little darker near the ground, where a real model gathers shade. */
export function paint(more = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, ...more });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vFoot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFoot = (modelMatrix * vec4(position, 1.0)).y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vFoot;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 1.1, vFoot));");
  };
  return m;
}

/** A person of a scale model: one colour, no face. */
export function person(k, colour, [x, y, z], { sit = false, facing = 0, reach = false } = {}) {
  const c = Math.cos(facing), s = Math.sin(facing), p = (f, u, r) => [x + f * c + r * s, y + u, z - f * s + r * c]; // forward, up, right
  const hip = sit ? 0.5 : 0.88; k.bar(colour, 0.135, p(0, hip + 0.08, 0), p(sit ? 0.04 : 0, hip + 0.42, 0)).ball(colour, 0.125, p(0.05, hip + 0.76, 0), [0.94, 1.12, 0.94]).bar(colour, 0.05, p(0, hip + 0.5, 0), p(0.03, hip + 0.66, 0));
  for (const q of [-1, 1]) {
    if (sit) k.bar(colour, 0.075, p(0, hip, 0.09 * q), p(0.4, hip, 0.11 * q)).bar(colour, 0.055, p(0.42, hip - 0.04, 0.11 * q), p(0.42, 0.06, 0.11 * q)); else k.bar(colour, 0.07, p(0, hip, 0.08 * q), p(0.02 + 0.08 * q, 0.06, 0.09 * q));
    if (reach) k.bar(colour, 0.045, p(0.02, hip + 0.42, 0.18 * q), p(0.16, hip + 0.2, 0.2 * q)).bar(colour, 0.036, p(0.16, hip + 0.2, 0.2 * q), p(0.42, hip + 0.26, 0.1 * q)); else k.bar(colour, 0.045, p(0, hip + 0.42, 0.18 * q), p(0.04, hip + 0.02, 0.22 * q));
  }
}

function crown(seed) {
  const g = new T.IcosahedronGeometry(1, 12), p = g.attributes.position, v = new T.Vector3(); g.deleteAttribute("uv"); g.deleteAttribute("normal");
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 3.7 + seed * 2) * Math.sin(v.z * 3.3 + seed * 3), m = Math.sin(v.x * 7.9 + seed * 5) * Math.sin(v.y * 7.1) * Math.sin(v.z * 8.3 + seed); v.multiplyScalar(1 + n * 0.3 + m * 0.13); p.setXYZ(i, v.x, v.y, v.z); }
  const w = mergeVertices(g, 1e-4); w.computeVertexNormals(); return w;
}
function tree(k, [x, z], size, tone) { k.rod(PAINT.earth, 0.14 * size, 2.4 * size, [x, 0, z]).add(crown(x), tone, [x, 3.5 * size, z], [0, x, 0], [1.75 * size, 1.45 * size, 1.7 * size]).add(crown(z + 2), PAINT.leaf2, [x + 0.8 * size, 4.5 * size, z - 0.3 * size], [0, z, 0], [1.05 * size, 0.95 * size, 1.05 * size]); }

/** Where each thing's wire ends. The names are the files in charters/. */
export const ENDS = {
  "front-door": [0.78, 1.25, 1.2], "electricity-meter": [2.05, 1.75, 1.2], "gas-stove": [-2.9, 1.8, 1.15], "oxygen-machine": [-2.5, 4.9, 1.15], thermostat: [3.95, 4.75, 1.45], "solar-home": [-1.9, 7.35, -1.5],
  "ev-charger": [5.05, 1.35, 1.2], car: [6.7, 1.3, 1.6], "water-pump": [-6.1, 0.95, 2.9], "cold-room": [-14.5, 2.3, 1.12], "robot-arm": [-11.2, 2.0, 1.9], wheelchair: [-0.9, 0.75, 2.4],
};
/** The tea stall across the street with its two tables, and the letterbox at the gate. */
export const CHARGER = [3.3, 0.14, 5.5], STALL = { x: -8.6, z: 12.2 }, PHONE = [-7.15, 0.96, 13.3], READER = [-10.35, 1.05, 13.5], BOX = [1.75, 1.6, 4.62];

const windowsAt = []; // filled while building: [id, x, y, z, width, height]
function opening(k, id, [x, y, z], [w, h]) {
  k.box(PAINT.trim, [w + 0.26, h + 0.26, 0.12], [x, y - 0.13, z + 0.02]).box(PAINT.trim, [w + 0.7, 0.09, 0.62], [x, y + h + 0.18, z + 0.28]);
  for (let i = 1; i < 5; i++) k.box(PAINT.dark, [0.025, h, 0.025], [x - w / 2 + (w * i) / 5, y, z + 0.13]); k.box(PAINT.dark, [w, 0.025, 0.025], [x, y + h / 2, z + 0.13]);
  windowsAt.push([id, x, y + h / 2, z + 0.095, w, h]);
}

export function street() {
  const k = new Kit(), P = PAINT;
  // ground, road and the painted kerb
  k.box(P.stone, [120, 0.16, 5.2], [0, -0.02, 11.8]).box(P.stone, [120, 0.16, 1.1], [0, -0.02, 5.55]);
  for (let i = -46; i < 46; i++) for (const z of [6.14, 9.16]) k.box(i % 2 ? P.marigold : P.dark, [1, 0.19, 0.16], [i + 0.5, -0.02, z], undefined, 0.02);
  for (let i = -15; i < 15; i++) k.box(P.trim, [1.5, 0.02, 0.09], [i * 3, 0.005, 7.65], undefined, 0.01);

  // the house: two floors, a terrace, a stair room and a water tank
  k.box(P.stone, [9.7, 0.42, 7.8], [0, 0, -2.6]).box(P.wall, [9, 3.1, 7], [0, 0.4, -2.5]).box(P.trim, [9.35, 0.2, 7.35], [0, 3.45, -2.5]).box(P.wall, [9, 2.85, 7], [0, 3.6, -2.5]).box(P.trim, [9.5, 0.18, 7.5], [0, 6.42, -2.5]);
  for (const [w, d, x, z] of [[9.2, 0.16, 0, 0.98], [9.2, 0.16, 0, -5.98], [0.16, 7, 4.52, -2.5], [0.16, 7, -4.52, -2.5]]) k.box(P.wall, [w, 0.62, d], [x, 6.55, z]).box(P.trim, [w + 0.12, 0.08, d + 0.12], [x, 7.15, z]);
  k.box(P.wall, [2.9, 2.3, 2.7], [2.5, 6.55, -4.1]).box(P.trim, [3.3, 0.14, 3.1], [2.5, 8.8, -4.1]).box(P.door, [0.95, 1.8, 0.08], [2.1, 6.6, -2.74]);
  for (const x of [2.0, 3.0]) k.box(P.dark, [0.08, 0.35, 1], [x, 8.92, -4.1]); k.rod(P.tank, 0.78, 1.25, [2.5, 9.22, -4.1], undefined, 28).ball(P.tank, 0.78, [2.5, 10.47, -4.1], [1, 0.34, 1]).rod(P.tank, 0.2, 0.16, [2.5, 10.68, -4.1]); for (let i = 0; i < 4; i++) k.add(new T.TorusGeometry(0.785, 0.03, 6, 30), P.tank, [2.5, 9.42 + i * 0.29, -4.1], [Math.PI / 2, 0, 0]);
  for (const x of [-3.1, -1.75, -0.4]) { k.box(P.steel, [1.24, 0.06, 2], [x, 7.3, -2.1], [0.42, 0, 0]).box(P.panel, [1.16, 0.07, 1.92], [x, 7.32, -2.09], [0.42, 0, 0], 0.01); for (const q of [-0.5, 0.5]) k.box(P.steel, [0.05, 1.1, 0.05], [x + q, 6.6, -2.95]); }
  // the porch and the door frame (the door itself moves, so it is not here)
  k.box(P.stone, [4.4, 0.4, 2.2], [0.3, 0, 2.1]).box(P.stone, [2.4, 0.2, 0.5], [0.3, 0, 3.4]).box(P.trim, [4.7, 0.2, 2.6], [0.3, 3.3, 2.2]).box(P.wall, [4.5, 0.42, 0.1], [0.3, 3.5, 3.4]);
  for (const x of [-1.6, 2.2]) k.rod(P.trim, 0.13, 2.9, [x, 0.4, 3.1], undefined, 20).box(P.trim, [0.42, 0.16, 0.42], [x, 0.4, 3.1]).box(P.trim, [0.42, 0.16, 0.42], [x, 3.15, 3.1]);
  for (const x of [-0.46, 0.86]) k.box(P.trim, [0.16, 2.3, 0.16], [x, 0.4, 1.06]); k.box(P.trim, [1.48, 0.18, 0.16], [0.2, 2.64, 1.06]);
  opening(k, "gas-stove", [-3, 1.25, 1], [1.5, 1.35]); opening(k, "hall", [3.2, 1.25, 1], [1.5, 1.35]); opening(k, "oxygen-machine", [-2.7, 4.3, 1], [1.9, 1.45]); opening(k, "landing", [0.3, 4.3, 1], [0.95, 1.45]); opening(k, "thermostat", [2.9, 4.3, 1], [1.5, 1.45]);
  for (const [y, z] of [[1.25, -1], [1.25, -4], [4.3, -1], [4.3, -4]]) { k.box(P.trim, [0.12, 1.6, 1.6], [4.5, y - 0.13, z]).box(P.trim, [0.62, 0.09, 1.9], [4.8, y + 1.55, z]); windowsAt.push(["side", 4.575, y + 0.67, z, 1.3, 1.34, 1]); }
  // meter, air conditioner, charger
  k.box(P.trim, [0.42, 0.62, 0.2], [2.05, 1.42, 1.1]).box(P.dark, [0.28, 0.14, 0.04], [2.05, 1.8, 1.21]).box(P.trim, [1, 0.66, 0.42], [4.1, 4.0 + 0.42, 1.24]).add(new T.TorusGeometry(0.22, 0.03, 8, 28), P.steel, [3.98, 4.75, 1.46]).rod(P.steel, 0.09, 0.04, [3.98, 4.73, 1.46], [Math.PI / 2, 0, 0]);
  k.box(P.trim, [0.42, 0.62, 0.18], [5.05, 1.05, 1.1]).box(P.stone, [0.16, 1.2, 0.12], [5.05, 0, 1.08]).bar(P.dark, 0.03, [5.05, 1.05, 1.25], [5.3, 0.45, 1.6]).bar(P.dark, 0.03, [5.3, 0.45, 1.6], [5.75, 0.75, 1.75]);

  // garden wall and gate, a car, a pump, plants
  for (const [w, x] of [[7.9, -4.7], [6.3, 5.55]]) k.box(P.trim, [w, 1.25, 0.18], [x, 0, 4.6]).box(P.wall, [w + 0.1, 0.1, 0.32], [x, 1.25, 4.6]);
  for (const x of [-0.62, 1.75, 8.7, -8.65]) k.box(P.wall, [0.42, 1.6, 0.42], [x, 0, 4.6]).box(P.trim, [0.58, 0.12, 0.58], [x, 1.6, 4.6]);
  for (const [x, z, d] of [[8.7, 0.5, 8.2], [-8.65, 0.5, 8.2]]) k.box(P.trim, [0.18, 1.25, d], [x, 0, z]);
  for (let i = 0; i < 7; i++) k.box(P.dark, [0.035, 1.15, 0.035], [-0.75 - i * 0.19, 0.1, 4.4]); for (const y of [0.25, 1.1]) k.bar(P.dark, 0.025, [-0.7, y, 4.4], [-1.95, y, 4.4]);
  k.box(P.stone, [1.9, 0.06, 1.9], [0.4, 0, 4]).box(P.rose, [0.5, 0.36, 0.3], [BOX[0], BOX[1] + 0.14, BOX[2]]).box(P.dark, [0.34, 0.04, 0.02], [BOX[0], BOX[1] + 0.36, BOX[2] + 0.155]);
  const car = new T.Shape([[-1.95, 0.32], [-1.98, 0.78], [-1.35, 0.92], [-0.75, 1.42], [0.75, 1.44], [1.4, 0.95], [1.95, 0.82], [2, 0.32]].map((p) => new T.Vector2(...p)));
  const body = new T.ExtrudeGeometry(car, { depth: 1.4, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 4 }); body.translate(0, 0, -0.7); k.add(body, P.trim, [6.9, 0.02, 1.9], [0, -Math.PI / 2, 0]);
  k.box(P.glass, [1.3, 0.42, 0.06], [6.9, 0.98, 2.98], [-0.72, 0, 0]); for (const q of [-1, 1]) { k.box(P.glass, [0.06, 0.36, 1.7], [6.9 + 0.815 * q, 0.99, 1.9]).box(P.marigold, [0.3, 0.12, 0.06], [6.9 + 0.5 * q, 0.62, 3.98]); for (const z of [0.7, 3.1]) k.rod(P.dark, 0.34, 0.24, [6.9 + 0.76 * q, 0.22, z], [0, 0, Math.PI / 2], 24); }
  k.box(P.stone, [1.3, 0.16, 1.1], [-6.1, 0, 2.8]).rod(P.panel, 0.24, 0.75, [-6.15, 0.16, 2.8], [0, 0, Math.PI / 2], 24).rod(P.steel, 0.09, 0.9, [-5.6, 0.16, 2.8]).bar(P.steel, 0.08, [-5.6, 1.0, 2.8], [-4.9, 1.0, 2.8]); for (let i = 0; i < 5; i++) k.box(P.earth, [2.2, 0.12, 0.34], [-6.3, 0, -0.9 - i * 0.7]).box(P.leaf, [2, 0.2, 0.16], [-6.3, 0.1, -0.9 - i * 0.7], undefined, 0.07);
  k.add(new T.TorusGeometry(0.27, 0.035, 8, 26), P.dark, [-1.0, 0.7, 2.75]).add(new T.TorusGeometry(0.27, 0.035, 8, 26), P.dark, [-1.0, 0.7, 2.25]).box(P.door, [0.46, 0.08, 0.44], [-0.95, 0.78, 2.5]).box(P.door, [0.07, 0.55, 0.44], [-1.2, 0.8, 2.5]);
  tree(k, [-7.3, -4.6], 1.25, P.leaf); tree(k, [11.8, -1.6], 1.5, P.leaf); tree(k, [-18.6, 4.2], 1.3, P.leaf); tree(k, [-14.6, 14.6], 1.15, P.leaf); for (const x of [-3.9, -3.1, 3.0, 3.8]) k.rod(P.earth, 0.17, 0.3, [x, 0, 3.9]).ball(x > 0 ? P.leaf2 : P.leaf, 0.32, [x, 0.55, 3.9]);

  // the workshop next door: a robot arm and a cold room
  k.box(P.plain, [6.4, 3.9, 6], [-12.7, 0, -2]).box(P.trim, [6.8, 0.2, 6.4], [-12.7, 3.9, -2]).box(P.dark, [3.2, 2.7, 0.06], [-11.4, 0.1, 1]).box(P.steel, [3.3, 0.34, 0.34], [-11.4, 2.75, 1.1]).box(P.trim, [1.7, 2.4, 0.16], [-14.6, 0.1, 1.02]).box(P.steel, [0.08, 0.7, 0.12], [-14, 0.95, 1.14]).box(P.stone, [6.6, 0.14, 2.6], [-12.7, 0, 2.2]);
  k.rod(P.marigold, 0.34, 0.3, [-11.6, 0.14, 1.9]).bar(P.marigold, 0.15, [-11.6, 0.5, 1.9], [-12.15, 1.45, 1.9]).bar(P.marigold, 0.12, [-12.15, 1.45, 1.9], [-11.25, 1.95, 1.9]).bar(P.dark, 0.07, [-11.25, 1.95, 1.9], [-11.0, 1.5, 1.9]).ball(P.dark, 0.19, [-12.15, 1.45, 1.9]).ball(P.dark, 0.15, [-11.25, 1.95, 1.9]).box(P.wood, [0.55, 0.45, 0.5], [-10.6, 0.14, 1.9]);

  // the tea stall
  const { x: sx, z: sz } = STALL, cz = sz - 1.05; k.box(P.wood, [2.7, 0.95, 0.7], [sx - 0.15, 0.14, cz]).box(P.trim, [2.9, 0.07, 0.85], [sx - 0.15, 1.09, cz]); for (const [a, b, h] of [[-2.55, -1.9, 3.05], [2.35, -1.9, 3.05], [-2.55, 0.9, 2.55], [2.35, 0.9, 2.55]]) k.rod(P.dark, 0.045, h, [sx + a, 0.14, sz + b]);
  for (let i = 0; i < 10; i++) k.box(i % 2 ? P.trim : P.rose, [0.53, 0.05, 3.3], [sx - 2.48 + i * 0.53, 2.92, sz - 0.5], [0.18, 0, 0], 0.02).box(i % 2 ? P.trim : P.rose, [0.53, 0.26, 0.04], [sx - 2.48 + i * 0.53, 2.42, sz + 1.12], undefined, 0.015);
  k.rod(P.steel, 0.2, 0.3, [sx - 1, 1.16, cz]).bar(P.steel, 0.035, [sx - 0.82, 1.32, cz], [sx - 0.6, 1.46, cz]).rod(P.rose, 0.13, 0.32, [sx + 0.45, 1.16, cz]).rod(P.marigold, 0.13, 0.32, [sx + 0.8, 1.16, cz]).box(P.dark, [0.42, 0.08, 0.28], [sx + 2.35, 1.9, sz + 1.05]); for (const q of [-0.14, 0.14]) k.rod(P.dark, 0.014, 0.34, [sx + 2.35 + q, 1.96, sz + 1.05]);
  for (const [tx, tz] of [[PHONE[0] - 0.05, PHONE[2]], [READER[0] - 0.02, READER[2]]]) { k.rod(P.wood, 0.52, 0.05, [tx, 0.86, tz], undefined, 30).rod(P.dark, 0.045, 0.74, [tx, 0.14, tz]).rod(P.dark, 0.26, 0.05, [tx, 0.15, tz], undefined, 24).rod(P.trim, 0.05, 0.11, [tx + 0.2, 0.91, tz + 0.3]); }
  person(k, P.figure, [PHONE[0] + 0.76, 0.14, PHONE[2]], { sit: true, facing: Math.PI, reach: true }); person(k, P.ink, [READER[0] - 0.78, 0.14, READER[2]], { sit: true, facing: 0, reach: true }); for (const p of [[PHONE[0] + 0.76, PHONE[2]], [READER[0] - 0.78, READER[2]]]) k.box(P.wood, [0.44, 0.44, 0.44], [p[0], 0.14, p[1]]);
  k.box(P.steel, [0.34, 0.02, 0.46], [READER[0] - 0.12, 0.92, READER[2]]).box(P.steel, [0.02, 0.32, 0.46], [READER[0] + 0.08, 0.92, READER[2]], [0, 0, -0.25]);
  person(k, P.figure, [sx - 0.1, 0.14, cz - 0.65], { facing: -Math.PI / 2 }); person(k, P.figure, [9.9, 0.05, 5.5], { facing: Math.PI }); person(k, P.figure, [-3.4, 0.05, 11.2], { facing: 0.4 });
  // poles
  for (const x of [-20.5, 11.4, 32]) { k.rod(P.stone, 0.13, 8.4, [x, 0, 5.5]).box(P.dark, [0.12, 0.12, 2], [x, 7.6, 5.5]).box(P.dark, [0.12, 0.12, 1.5], [x, 6.9, 5.5]); for (const q of [-0.85, -0.4, 0.4, 0.85]) k.rod(P.trim, 0.06, 0.18, [x, 7.72, 5.5 + q]); } k.rod(P.steel, 0.36, 0.95, [11.4, 5.3, 5.05], undefined, 24);
  return { mesh: k.mesh(paint()), windows: windowsAt };
}

/** The public charger at the kerb. It stands apart from the street, so that it can leave the picture at dusk. */
export function charger() { const k = new Kit(), P = PAINT; k.box(P.stone, [1.1, 0.1, 0.7], [CHARGER[0], 0.12, CHARGER[2]]).box(P.trim, [0.86, 2.0, 0.44], [CHARGER[0], 0.2, CHARGER[2]], undefined, 0.07).box(P.door, [0.9, 0.2, 0.48], [CHARGER[0], 2.1, CHARGER[2]], undefined, 0.05).box(P.dark, [0.1, 0.34, 0.24], [CHARGER[0] + 0.46, 0.94, CHARGER[2]]); return k.mesh(paint()); }

/** The rest of the town: plain blocks that fade into the air. */
export function town() {
  const k = new Kit(), lit = []; let s = 7; const r = () => ((s = (s * 16807) % 2147483647), s / 2147483647);
  const block = (x, z, w, h, d) => { k.box(PAINT.plain, [w, h, d], [x, 0, z]).box(PAINT.trim, [w + 0.3, 0.16, d + 0.3], [x, h, z]); if (r() > 0.35) k.box(PAINT.plain, [w * 0.34, 1.9, d * 0.36], [x + w * 0.2, h, z - d * 0.18]); if (r() > 0.4) k.rod(PAINT.steel, 0.55, 1.1, [x - w * 0.22, h + 0.1, z], undefined, 18); for (let f = 0; f < Math.floor(h / 3); f++) for (let i = 0; i < Math.floor(w / 2.4); i++) if (r() > 0.25) lit.push([x - w / 2 + 1.3 + i * 2.4, 1.7 + f * 3, z + d / 2 + 0.03, r()]); };
  for (let row = 0; row < 4; row++) for (let i = -6; i <= 6; i++) { const x = i * 11.5 + (row % 2) * 5 + r() * 2, z = -14 - row * 11 - r() * 2; if (row === 0 && Math.abs(x) < 5) continue; block(x, z, 6.5 + r() * 3, 3.4 + Math.floor(r() * (2 + row)) * 3, 6 + r() * 2); }
  for (const [x, w, h] of [[17.5, 8, 6.6], [28, 8.5, 9.6], [39, 8, 6.6], [-25, 8.5, 6.6], [-36, 8, 9.6], [-47, 9, 6.6]]) block(x, -2.4, w, h, 7);
  return { mesh: k.mesh(paint()), lit };
}
