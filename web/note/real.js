// The real things that stand on the note: painted metal, brass, glass and cloth, modelled in Blender (see web/note/blender).
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { WHEELS } from "./models.js";

/** How each material is engraved when the power is gone: underprint colour, its strength, darkness, line direction, part. */
const LOOK = {
  rose: [0xe0417a, 0.95, 0.14, 0, 0], green: [0x1f9e78, 0.95, 0.18, 2, 0], marigold: [0xf7b22c, 1, 0.06, 0, 7], violet: [0x6a45c9, 0.8, 0.3, 1, 0], ivory: [0xffffff, 0.7, 0.02, 0, 0], chrome: [0xffffff, 0.6, 0.12, 0, 0], steel: [0x8b90a0, 0.4, 0.4, 0, 0], dark: [0x2b1463, 0.4, 0.75, 0, 0], rubber: [0x2b1463, 0.4, 0.78, 2, 0],
  copper: [0xf7b22c, 0.9, 0.2, 0, 0], lens: [0xfff2b0, 0.9, 0.25, 0, 9], skin: [0xc98f63, 0.8, 0.2, 0, 0], skin2: [0xc98f63, 0.8, 0.16, 0, 0], hair: [0x2b1463, 0.6, 0.85, 0, 0], ink: [0x24105c, 1, 1, 0, 0], white: [0xffffff, 0.6, 0.05, 0, 0], sky: [0x7fb6e8, 0.75, 0.12, 0, 0], cloth: [0xe0417a, 0.75, 0.12, 0, 0], scarf: [0xf7b22c, 0.85, 0.08, 0, 0], trouser: [0x59617f, 0.5, 0.45, 0, 0], red: [0xe0417a, 1, 0.3, 0, 0], led: [0xffffff, 0.6, 0, 0, 0], brass: [0xe9b64a, 1, 0.15, 0, 0],
};
const rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
/** One plain geometry for the engraver, from a model with many materials. */
export function engrave(root) {
  root.updateMatrixWorld(true); const list = [];
  root.traverse((m) => { if (!m.isMesh) return; const [tint, k, tone, dir, part] = LOOK[m.material.name] ?? [0xffffff, 0.5, 0.2, 0, 0]; const p = m.geometry.attributes.position, q = m.geometry.attributes.normal, n = p.count, g = new T.BufferGeometry(), P = new Float32Array(n * 3), N = new Float32Array(n * 3), t = new Float32Array(n * 3), l = new Float32Array(n * 4), v = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(m.matrixWorld), c = rgb(tint);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(P, i * 3); v.fromBufferAttribute(q, i).applyNormalMatrix(nm).toArray(N, i * 3); t.set(c, i * 3); l.set([k, tone, dir, part], i * 4); }
    g.setAttribute("position", new T.BufferAttribute(P, 3)); g.setAttribute("normal", new T.BufferAttribute(N, 3)); g.setAttribute("aTint", new T.BufferAttribute(t, 3)); g.setAttribute("aLook", new T.BufferAttribute(l, 4)); g.setIndex(new T.BufferAttribute(Uint32Array.from(m.geometry.index.array), 1)); list.push(g); });
  return mergeGeometries(list, false);
}
/** Soft boxes in the colours of the paper, so chrome and paint reflect the note they stand on. */
export function surroundings(gl) {
  const s = new T.Scene(), add = (color, power, size, at) => { const m = new T.Mesh(new T.PlaneGeometry(...size), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide })); m.position.set(...at); m.lookAt(0, 0, 0); s.add(m); };
  const sky = new T.Mesh(new T.SphereGeometry(30, 32, 20), new T.ShaderMaterial({ side: T.BackSide, vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec3 p; void main(){ vec3 top = vec3(0.80, 0.77, 1.0), mid = vec3(1.0, 0.86, 0.80), low = vec3(0.30, 0.25, 0.48); gl_FragColor = vec4((p.y > 0.0 ? mix(mid, top, smoothstep(0.0, 0.7, p.y)) : mix(mid * 0.7, low, smoothstep(0.0, -0.35, p.y))) * 0.72, 1.0); }" })); s.add(sky);
  add(0xffffff, 7, [9, 4], [3, 10, 6]); add(0xfff0dc, 5, [3, 9], [12, 4, 5]); add(0xd8ccff, 4, [3, 10], [-12, 4, 6]); add(0xffd6e6, 2.5, [12, 3], [0, 5, -13]);
  add(0xffe6bd, 2.6, [10, 4], [0, -5, 10]);
  const p = new T.PMREMGenerator(gl), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
}
/** The models come in two parts: what the first picture needs, and what later chapters need.
 *  A phone, or a visitor who saves data, gets the small e-rickshaw everywhere. It has a tenth of the triangles, and on a small screen nobody sees the difference. */
export function models(light) {
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); const get = (n) => l.loadAsync(`/models/${n}.glb`), part = (g, n) => g.scene.getObjectByName(n), cast = (g) => { g.scene.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); return g.scene; };
  const vehicle = (g, ao) => { const body = part(g, "body"), glass = part(g, "body_clear"), wheel = part(g, "wheel"); for (const x of [body, glass, wheel]) x.traverse((m) => { if (!m.isMesh) return; m.castShadow = x !== glass; m.receiveShadow = x !== glass; m.frustumCulled = false; if (ao && x === body) { m.material.aoMap = ao; m.material.aoMapIntensity = 1.15; } if (m.material.name === "lens") { m.material.emissive.set(0xffdf9a); m.material.userData.lamp = true; } }); return { body, glass, wheel }; };
  let small; const tiny = () => (small ??= get("small"));
  return {
    async first() { const [rick, sign, ao] = await Promise.all([light ? tiny() : get("rickshaw"), get("sign"), light ? null : new T.TextureLoader().loadAsync("/models/ao.webp")]); if (ao) { ao.flipY = false; ao.channel = 0; } return { rick: vehicle(rick, ao), sign: cast(sign) }; },
    async later() { const [seal, copy] = await Promise.all([get("seal"), tiny()]); return { seal: cast(seal), small: light ? null : vehicle(copy, null) }; },
  };
}
/** Many copies of one vehicle, one draw per material. */
export function many(v, n, scale) {
  const g = new T.Group(), out = []; const add = (root, at) => { root.updateMatrixWorld(true); root.traverse((m) => { if (!m.isMesh) return; const geo = m.geometry.clone(), P = geo.attributes.position, A = new Float32Array(P.count * 3), N = new Float32Array(P.count * 3), q = geo.attributes.normal, x = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(m.matrixWorld); for (let i = 0; i < P.count; i++) { x.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); x.x += at[0]; x.y += at[1]; x.z += at[2]; x.multiplyScalar(scale).toArray(A, i * 3); x.fromBufferAttribute(q, i).applyNormalMatrix(nm).toArray(N, i * 3); } const f = new T.BufferGeometry(); f.setAttribute("position", new T.BufferAttribute(A, 3)); f.setAttribute("normal", new T.BufferAttribute(N, 3)); f.setIndex(geo.index);
    const o = m.material, mat = new T.MeshStandardMaterial({ color: o.color, metalness: o.metalness, roughness: o.roughness, transparent: o.transparent, opacity: o.opacity, emissive: o.emissive, emissiveIntensity: 0.3 }); const i = new T.InstancedMesh(f, mat, n); i.frustumCulled = false; i.castShadow = !o.transparent; i.receiveShadow = true; out.push(i); g.add(i); }); };
  add(v.body, [0, 0, 0]); add(v.glass, [0, 0, 0]); for (const w of WHEELS) add(v.wheel, w); return { group: g, set(i, m) { for (const x of out) x.setMatrixAt(i, m); }, done() { for (const x of out) x.instanceMatrix.needsUpdate = true; } };
}
