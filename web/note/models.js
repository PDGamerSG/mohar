// Everything on the note, built from simple solids. No model files to load.
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const hex = (h) => { const c = new T.Color(); c.setRGB(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255); return [c.r, c.g, c.b]; };
export const C = { green: 0x1f9e78, rose: 0xe0417a, marigold: 0xf7b22c, violet: 0x6a45c9, sky: 0x7fb6e8, skin: 0xc98f63, white: 0xffffff, brass: 0xe9b64a, leaf: 0x7cc58c, brick: 0xefae9a };
/** One solid. at: position, r: rotation, tint: underprint colour, k: its strength, tone: how dark, dir: line direction, part: what it is to the shader. */
export function solid(geo, { at = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], tint = C.white, k = 0.5, tone = 0.2, dir = 0, part = 0 } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo; const n = g.attributes.position.count, t = new Float32Array(n * 3), l = new Float32Array(n * 4), c = hex(tint);
  g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(new T.Euler(...r)), new T.Vector3(...s)));
  for (let i = 0; i < n; i++) { t.set(c, i * 3); l.set([k, tone, dir, part], i * 4); }
  for (const a of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(a)) g.deleteAttribute(a);
  g.setAttribute("aTint", new T.BufferAttribute(t, 3)); g.setAttribute("aLook", new T.BufferAttribute(l, 4)); return g;
}
export const merge = (list) => mergeGeometries(list, false);
const box = (x, y, z) => new T.BoxGeometry(x, y, z), rod = (r, h, n = 10) => new T.CylinderGeometry(r, r, h, n), ball = (r) => new T.SphereGeometry(r, 28, 18), pill = (r, h) => new T.CapsuleGeometry(r, h, 6, 18);
/** A side view pushed out to a width, with soft edges. */
function side(points, width, bevel = 0.03, holes = []) {
  const s = new T.Shape(); points.forEach((p, i) => (p.length === 2 ? (i ? s.lineTo(...p) : s.moveTo(...p)) : p.length === 4 ? s.quadraticCurveTo(...p) : s.bezierCurveTo(...p))); s.holes.push(...holes);
  const g = new T.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 18 }); g.translate(0, 0, -(width - bevel * 2) / 2); return g;
}
/** A limb between two points. */
function limb(a, b, r, look) { const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), g = pill(r, d.length()); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize())); const m = A.add(B).multiplyScalar(0.5); g.translate(m.x, m.y, m.z); return solid(g, look); }

function person({ x, z, facing = 1, shirt, wrap = false, reach = null }) {
  const cloth = { tint: shirt, k: 0.75, tone: 0.12, dir: 0 }, skin = { tint: C.skin, k: 0.8, tone: 0.22, dir: 0 }, hair = { tint: 0x2b1463, k: 0.6, tone: 0.85 }, f = facing, y = 0.86;
  const g = [solid(pill(0.135, 0.3), { ...cloth, at: [x, y + 0.2, z], s: [0.85, 1, 1.12] }), solid(ball(0.105), { ...skin, at: [x + 0.02 * f, y + 0.62, z], s: [0.95, 1.12, 0.9] }), solid(rod(0.045, 0.12), { ...skin, at: [x, y + 0.48, z] }),
    solid(new T.SphereGeometry(0.117, 28, 16, 0, 6.2832, 0, 1.72), { ...hair, at: [x - 0.004 * f, y + 0.63, z], s: [1, 1.14, 0.95], r: [0, 0, 0.62 * f] }), solid(new T.ConeGeometry(0.02, 0.05, 10), { ...skin, at: [x + 0.123 * f, y + 0.61, z], r: [0, 0, -0.5 * f] }), ...[-1, 1].map((q) => solid(ball(0.022), { ...skin, at: [x + 0.005 * f, y + 0.61, z + 0.093 * q], s: [0.8, 1.2, 0.5] }))];
  for (const q of [-1, 1]) {
    g.push(limb([x, y + 0.02, z + 0.08 * q], [x + 0.36 * f, y + 0.0, z + 0.1 * q], 0.075, { tint: 0x59617f, k: 0.5, tone: 0.45 }), limb([x + 0.37 * f, y - 0.03, z + 0.1 * q], [x + 0.4 * f, y - 0.36, z + 0.1 * q], 0.058, { tint: 0x59617f, k: 0.5, tone: 0.45 }));
    if (reach) g.push(limb([x, y + 0.36, z + 0.16 * q], [x + 0.17, y + 0.16, z + 0.2 * q], 0.05, cloth), limb([x + 0.17, y + 0.16, z + 0.2 * q], [reach[0], reach[1], z + 0.2 * q], 0.038, skin));
    else g.push(limb([x, y + 0.36, z + 0.16 * q], [x + 0.08 * f, y + 0.12, z + 0.18 * q], 0.05, cloth), limb([x + 0.08 * f, y + 0.12, z + 0.18 * q], [x + 0.28 * f, y + 0.1, z + 0.08 * q], 0.036, skin));
  }
  if (wrap) g.push(solid(new T.SphereGeometry(0.15, 24, 16, 0, 6.2832, 0, 1.9), { ...cloth, tint: C.marigold, at: [x - 0.03 * f, y + 0.61, z], r: [0, 0, 0.55 * f] }), solid(new T.ConeGeometry(0.22, 0.42, 24, 1, true), { ...cloth, tint: C.marigold, at: [x - 0.03 * f, y + 0.32, z] }));
  return g;
}

export function rickshaw() {
  const g = [], post = { tint: 0x59617f, k: 0.4, tone: 0.5, dir: 0 };
  g.push(solid(box(2.35, 0.09, 1.0), { at: [-0.12, 0.42, 0], tint: 0x59617f, k: 0.4, tone: 0.5 }));
  // canopy: a shallow arch with a scalloped fringe
  g.push(solid(side([[-1.36, 0], [-1.4, 0.13, -1.22, 0.16], [0, 0.25, 0.92, 0.15], [1.1, 0.12, 1.14, 0], [-1.36, 0]], 1.2, 0.035), { at: [-0.12, 1.84, 0], tint: C.green, k: 0.95, tone: 0.18, dir: 2 }));
  for (const z of [-0.585, 0.585]) { const s = new T.Shape(); s.moveTo(-1.36, 0.02); s.lineTo(1.13, 0.02); const n = 17, w = 2.49 / n; for (let i = 0; i < n; i++) s.quadraticCurveTo(1.13 - w * (i + 0.5), -0.19, 1.13 - w * (i + 1), -0.02); g.push(solid(new T.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false, curveSegments: 6 }), { at: [-0.12, 1.83, z], tint: C.marigold, k: 1, tone: 0.06, dir: 1 })); }
  for (const z of [-0.5, 0.5]) { for (const x of [-1.32, -0.28, 0.42]) g.push(solid(rod(0.022, 1.42), { ...post, at: [x, 1.14, z] })); g.push(limb([0.98, 0.98, z * 0.86], [0.86, 1.82, z], 0.02, post), limb([-1.32, 1.12, z], [-0.28, 1.12, z], 0.017, post)); }
  // front: a rounded cowl, a windscreen frame and the lamp
  g.push(solid(side([[0.62, 0.36], [1.24, 0.35], [1.37, 0.37, 1.35, 0.56], [1.3, 0.8, 1.14, 1.02], [1.08, 1.1, 0.98, 1.07], [0.93, 1.04, 0.94, 0.94], [0.92, 0.62, 0.62, 0.57], [0.62, 0.36]], 0.9, 0.06), { tint: C.rose, k: 0.95, tone: 0.16, dir: 0 }));
  g.push(solid(new T.TorusGeometry(0.105, 0.022, 10, 30), { at: [1.335, 0.77, 0], r: [0, 1.5708, 0.36], tint: C.brass, k: 1, tone: 0.15 }), solid(ball(0.098), { at: [1.32, 0.77, 0], s: [0.5, 1, 1], tint: 0xfff2b0, k: 0.9, tone: 0.3, part: 9 }));
  for (const z of [-0.33, 0.33]) g.push(solid(ball(0.05), { at: [1.31, 0.8, z], s: [0.6, 1, 1], tint: C.marigold, k: 1, tone: 0.1 }));
  g.push(limb([0.93, 1.02, -0.3], [0.93, 1.02, 0.3], 0.02, post), limb([1.02, 0.86, 0], [0.92, 1.02, 0], 0.025, post), limb([0.93, 1.02, 0.3], [0.88, 1.1, 0.33], 0.026, post), limb([0.93, 1.02, -0.3], [0.88, 1.1, -0.33], 0.026, post));
  // body side: painted panels, a stripe, and the window where the battery sits
  for (const z of [-0.5, 0.5]) {
    g.push(solid(side([[-1.38, 0.36], [-1.42, 0.8], [-1.38, 0.88, -1.2, 0.88], [-1.12, 0.86, -1.08, 0.72], [-1.05, 0.64, -0.95, 0.64], [-0.86, 0.64], [-0.86, 0.36], [-1.38, 0.36]], 0.06, 0.012), { at: [0, 0, z], tint: C.rose, k: 0.95, tone: 0.14 }));
    g.push(solid(side([[-0.02, 0.36], [-0.02, 0.62], [0.66, 0.62], [0.66, 0.36], [-0.02, 0.36]], 0.06, 0.012), { at: [0, 0, z], tint: C.rose, k: 0.95, tone: 0.14 }));
    g.push(solid(box(2.02, 0.045, 0.03), { at: [-0.36, 0.365, z * 1.06], tint: C.marigold, k: 1, tone: 0.04 }));
    for (const x of [-1.2, 0.32]) g.push(solid(new T.TorusGeometry(0.065, 0.012, 8, 28), { at: [x, x < 0 ? 0.62 : 0.5, z * 1.075], tint: C.marigold, k: 1, tone: 0.1 }));
  }
  g.push(solid(box(0.05, 0.62, 0.98), { at: [-1.38, 0.68, 0], tint: C.rose, k: 0.95, tone: 0.15 }), solid(box(0.05, 0.5, 0.96), { at: [-1.24, 1.02, 0], r: [0, 0, 0.12], tint: C.violet, k: 0.8, tone: 0.3 }));
  g.push(solid(box(0.44, 0.13, 0.94), { at: [-1.02, 0.79, 0], tint: C.violet, k: 0.8, tone: 0.3 }), solid(box(0.4, 0.12, 0.9), { at: [0.3, 0.78, 0], tint: C.violet, k: 0.8, tone: 0.3 }), solid(box(0.34, 0.24, 0.86), { at: [0.3, 0.6, 0], tint: 0x59617f, k: 0.4, tone: 0.5 }), solid(box(0.05, 0.36, 0.86), { at: [0.09, 1.0, 0], tint: C.violet, k: 0.8, tone: 0.3 }));
  // the battery, in the open between the panels
  g.push(solid(box(0.74, 0.34, 0.98), { at: [-0.44, 0.585, 0], tint: C.marigold, k: 1, tone: 0.05, part: 7 })); for (const x of [-0.7, -0.18]) g.push(solid(box(0.05, 0.36, 1.0), { at: [x, 0.585, 0], tint: 0x59617f, k: 0.5, tone: 0.6 }));
  { const b = new T.Shape(); [[0.03, 0.13], [-0.075, -0.02], [-0.01, -0.02], [-0.035, -0.13], [0.075, 0.03], [0.01, 0.03]].forEach((p, i) => (i ? b.lineTo(...p) : b.moveTo(...p))); for (const z of [0.492, -0.504]) g.push(solid(new T.ExtrudeGeometry(b, { depth: 0.012, bevelEnabled: false }), { at: [-0.44, 0.59, z], tint: 0x2b1463, k: 1, tone: 1 })); }
  // mudguards
  for (const [x, z] of [[1.08, 0], [-0.98, 0.42], [-0.98, -0.42]]) g.push(solid(new T.TorusGeometry(0.31, 0.055, 10, 28, 2.5), { at: [x, 0.3, z], r: [0, 0, 0.33], s: [1, 1, 1.5], tint: C.green, k: 0.95, tone: 0.2 }));
  g.push(...person({ x: 0.28, z: 0.02, shirt: C.white, reach: [0.88, 1.1] }), ...person({ x: -1.0, z: 0.24, shirt: C.sky }), ...person({ x: -1.0, z: -0.22, shirt: C.rose, wrap: true }));
  return merge(g);
}
export const WHEELS = [[1.08, 0.29, 0], [-0.98, 0.29, 0.46], [-0.98, 0.29, -0.46]];
export function wheel() {
  const g = [solid(new T.TorusGeometry(0.232, 0.058, 14, 40), { tint: 0x2b1463, k: 0.35, tone: 0.72, dir: 2 }), solid(new T.TorusGeometry(0.165, 0.014, 8, 36), { tint: C.white, k: 0.5, tone: 0.1 }), solid(rod(0.05, 0.12, 20), { r: [1.5708, 0, 0], tint: C.brass, k: 1, tone: 0.15 })];
  for (let i = 0; i < 10; i++) g.push(solid(rod(0.0085, 0.33, 6), { r: [0, 0, (i * Math.PI) / 10], tint: C.white, k: 0.4, tone: 0.45 }));
  return merge(g);
}

// ---- Delhi, far away and light in ink ----
const dome = (r, look) => new T.LatheGeometry([[0.001, 1.62], [0.03, 1.5], [0.05, 1.38], [0.16, 1.26], [0.55, 1.05], [0.88, 0.72], [1, 0.36], [0.93, 0.08], [0.96, 0]].map(([x, y]) => new T.Vector2(x * r, y * r)), 40);
function minaret(x, z, h) { const g = [solid(new T.CylinderGeometry(0.2, 0.34, h, 20), { at: [x, h / 2, z], tint: C.brick, k: 0.55, tone: 0.1 })]; for (const y of [0.45, 0.72, 0.97]) g.push(solid(rod(0.42 - y * 0.12, 0.14, 24), { at: [x, h * y, z], tint: C.brick, k: 0.55, tone: 0.3 })); g.push(solid(dome(0.27), { at: [x, h, z], tint: C.white, k: 0.6, tone: 0.05 })); return g; }
export function mosque() {
  const g = [solid(box(7, 2.6, 3), { at: [0, 1.3, 0], tint: C.brick, k: 0.55, tone: 0.1 }), solid(box(2.3, 3.6, 0.5), { at: [0, 1.8, 1.5], tint: C.brick, k: 0.7, tone: 0.06 }), solid(box(7.3, 0.18, 3.2), { at: [0, 2.68, 0], tint: C.white, k: 0.5, tone: 0.1 })];
  const arch = (x, w, h, z) => { const s = new T.Shape(); s.moveTo(-w, 0); s.lineTo(-w, h * 0.6); s.quadraticCurveTo(-w, h * 0.86, 0, h); s.quadraticCurveTo(w, h * 0.86, w, h * 0.6); s.lineTo(w, 0); return solid(new T.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }), { at: [x, 0, z], tint: C.violet, k: 0.4, tone: 0.85, dir: 1 }); };
  g.push(arch(0, 0.72, 2.7, 1.73)); for (const x of [-2.9, -1.9, 1.9, 2.9]) g.push(arch(x, 0.34, 1.7, 1.49));
  g.push(solid(dome(1.25), { at: [0, 2.9, -0.3], tint: C.white, k: 0.6, tone: 0.04 }), solid(dome(0.85), { at: [-2.4, 2.8, -0.2], tint: C.white, k: 0.6, tone: 0.04 }), solid(dome(0.85), { at: [2.4, 2.8, -0.2], tint: C.white, k: 0.6, tone: 0.04 }), ...minaret(-4.1, 1, 6.6), ...minaret(4.1, 1, 6.6)); return merge(g);
}
export function gate() {
  const hole = new T.Path(); hole.moveTo(-1.05, 0); hole.lineTo(-1.05, 3.1); hole.absarc(0, 3.1, 1.05, Math.PI, 0, true); hole.lineTo(1.05, 0);
  const s = new T.Shape(); [[-2.6, 0], [-2.6, 5.4], [2.6, 5.4], [2.6, 0], [1.05, 0], [1.05, 3.1]].forEach((p, i) => (i ? s.lineTo(...p) : s.moveTo(...p))); s.absarc(0, 3.1, 1.05, 0, Math.PI, false); s.lineTo(-1.05, 0); s.lineTo(-2.6, 0);
  const l = { tint: C.brick, k: 0.55, tone: 0.1 }; return merge([solid(new T.ExtrudeGeometry(s, { depth: 1.7, bevelEnabled: false, curveSegments: 24 }), { ...l, at: [0, 0, -0.85] }), solid(box(5.6, 0.24, 2.1), { ...l, at: [0, 4.5, 0], tone: 0.3 }), solid(box(5.7, 0.2, 2.2), { ...l, at: [0, 5.45, 0], tone: 0.3 }), solid(box(3.6, 0.55, 1.5), { ...l, at: [0, 5.8, 0] }), solid(box(2.3, 0.4, 1.1), { ...l, at: [0, 6.25, 0] })]);
}
export function houses(seed) {
  let q = seed; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647), g = [], tints = [C.sky, C.marigold, C.rose, C.leaf, C.white]; let x = -6;
  while (x < 6) { const w = 1.5 + rnd() * 1.4, h = 2 + rnd() * 2.6, t = tints[Math.floor(rnd() * 5)]; g.push(solid(box(w, h, 2), { at: [x + w / 2, h / 2, 0], tint: t, k: 0.4, tone: 0.1 }), solid(box(w + 0.12, 0.1, 2.12), { at: [x + w / 2, h, 0], tint: t, k: 0.4, tone: 0.35 }));
    for (let i = 0; i < Math.floor(h / 1.15); i++) for (let j = 0; j < Math.floor(w / 0.75); j++) g.push(solid(box(0.36, 0.58, 0.05), { at: [x + 0.42 + j * 0.74, 0.75 + i * 1.12, 1.02], tint: C.violet, k: 0.3, tone: 0.8, dir: 1 }));
    if (rnd() > 0.5) g.push(solid(rod(0.3, 0.55, 18), { at: [x + w * 0.6, h + 0.32, -0.2], tint: C.sky, k: 0.4, tone: 0.45 })); x += w + 0.04 + rnd() * 0.3; }
  return merge(g);
}
export const tree = () => merge([solid(rod(0.1, 1.7), { at: [0, 0.85, 0], tint: C.brick, k: 0.5, tone: 0.5 }), ...[[0, 2.5, 0, 0.95], [0.65, 2.1, 0.2, 0.65], [-0.62, 2.15, -0.1, 0.7], [0.2, 3.1, 0, 0.6]].map(([x, y, z, r]) => solid(new T.IcosahedronGeometry(r, 3), { at: [x, y, z], tint: C.leaf, k: 0.7, tone: 0.22 }))]);
export const lampPost = () => merge([solid(new T.CylinderGeometry(0.035, 0.06, 3.9, 12), { at: [0, 1.95, 0], tint: 0x59617f, k: 0.3, tone: 0.6 }), limb([0, 3.88, 0], [0, 3.98, 0.7], 0.028, { tint: 0x59617f, k: 0.3, tone: 0.6 }), solid(ball(0.13), { at: [0, 3.92, 0.76], s: [1, 0.6, 1.4], tint: C.marigold, k: 0.9, tone: 0.05 })]);
export function road() {
  const g = [solid(new T.PlaneGeometry(160, 9, 1, 1), { at: [0, 0, 0.4], r: [-1.5708, 0, 0], tint: 0xa79fd6, k: 0.42, tone: 0.24, dir: 2, part: 5 }), solid(new T.PlaneGeometry(160, 40, 1, 1), { at: [0, 0.02, -24.4], r: [-1.5708, 0, 0], tint: C.leaf, k: 0.28, tone: 0.16, dir: 2 }), solid(new T.PlaneGeometry(160, 12), { at: [0, 0.0, 10.9], r: [-1.5708, 0, 0], tint: 0xa79fd6, k: 0.25, tone: 0.12, dir: 2, part: 5 })];
  return merge(g);
}
/** Parts of the street that slide past and repeat every 4 metres: the painted kerb and the lane marks. */
export function markings() {
  const g = []; for (let x = -48; x < 48; x += 2) g.push(solid(box(0.98, 0.2, 0.26), { at: [x, 0.1, -4.1], tint: C.marigold, k: 1, tone: 0.03 }), solid(box(0.98, 0.2, 0.26), { at: [x + 1, 0.1, -4.1], tint: 0x2b1463, k: 0.7, tone: 0.95 }));
  for (let x = -48; x < 48; x += 4) g.push(solid(box(1.9, 0.012, 0.13), { at: [x, 0.008, -1.55], tint: C.white, k: 0.95, tone: 0 }), solid(box(1.9, 0.012, 0.13), { at: [x + 1, 0.008, 1.9], tint: C.white, k: 0.95, tone: 0 }));
  return merge(g);
}
/** The hand seal itself: a turned handle over an engraved brass face. The face looks down, along minus y. */
export function handSeal(tint) {
  const v = (a) => a.map(([x, y]) => new T.Vector2(x, y));
  return merge([solid(new T.LatheGeometry(v([[0.001, 0], [0.98, 0], [1.02, 0.05], [1.02, 0.24], [0.96, 0.32], [0.8, 0.36], [0.74, 0.44], [0.8, 0.5], [0.72, 0.58], [0.42, 0.68], [0.3, 0.86]]), 72), { tint: C.brass, k: 1, tone: 0.12 }), solid(new T.LatheGeometry(v([[0.3, 0.86], [0.36, 0.92], [0.27, 1.02], [0.24, 1.2], [0.34, 1.52], [0.44, 1.86], [0.43, 2.16], [0.3, 2.4], [0.12, 2.5], [0.001, 2.52]]), 64), { tint, k: 0.95, tone: 0.2 })]);
}
/** One note of the uncut sheet, with a perforated edge. */
export function tile(w, h) {
  const s = new T.Shape(), n = 12, m = 9, r = 0.075; const pts = []; const run = (x0, y0, x1, y1, k) => { for (let i = 0; i < k; i++) { const a = (i + 0.5) / k, dx = (x1 - x0), dy = (y1 - y0), L = Math.hypot(dx, dy); for (let j = 0; j <= 6; j++) { const t = (j / 6) * Math.PI, along = -Math.cos(t) * r, inn = Math.sin(t) * r; pts.push([x0 + dx * a + (dx / L) * along - (dy / L) * inn, y0 + dy * a + (dy / L) * along + (dx / L) * inn]); } } };
  run(-w / 2, -h / 2, w / 2, -h / 2, n); run(w / 2, -h / 2, w / 2, h / 2, m); run(w / 2, h / 2, -w / 2, h / 2, n); run(-w / 2, h / 2, -w / 2, -h / 2, m); pts.forEach((p, i) => (i ? s.lineTo(...p) : s.moveTo(...p)));
  const g = new T.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, -0.05, 0); return solid(g, { tint: C.white, k: 0.85, tone: 0.0, part: 6, dir: 2 });
}
