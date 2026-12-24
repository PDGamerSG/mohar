// The picture behind the front page: one street, one day, one e-rickshaw. It only draws. What it shows is decided in main.js, by the real code.
import * as T from "three";
import gsap from "gsap";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { WHEELS } from "../note/models.js";
import { charger, CHARGER, Kit, paint, PAINT, person, street, town } from "./build.js";

/** The hours of the day. high: top of the sky, air: horizon and mist, sun: [colour, strength, x, y, z], fill: light from the sky, lamps: how far the lamps are on. */
const HOURS = {
  morning: { high: 0x8fb9de, air: 0xdbe7ef, ground: 0xc9d6dc, sun: [0xfff0d6, 3.9, 14, 17, 17], fill: 1.9, lamps: 0, near: 26, far: 88 },
  noon: { high: 0x86b7da, air: 0xe6ebe4, ground: 0xd3d8cf, sun: [0xfff6e4, 3.6, 9, 20, 22], fill: 2, lamps: 0, near: 20, far: 80 },
  afternoon: { high: 0x7ea3cf, air: 0xf3ddb0, ground: 0xd2c3a2, sun: [0xffdca2, 3.3, 19, 13, 19], fill: 1.6, lamps: 0, near: 20, far: 78 },
  dusk: { high: 0x5b5a9e, air: 0xf0a883, ground: 0xb98e8c, sun: [0xffa062, 2.7, 22, 7.5, 13], fill: 0.95, lamps: 0.55, near: 20, far: 76 },
  night: { high: 0x10143a, air: 0x2b3068, ground: 0x4a5190, sun: [0x93a6ff, 0.95, -10, 18, 16], fill: 0.5, lamps: 1, near: 20, far: 84 },
  dawn: { high: 0x9db5e6, air: 0xf4e0e2, ground: 0xd5c8cf, sun: [0xffe2c6, 3.4, 13, 12, 20], fill: 1.7, lamps: 0, near: 22, far: 82 },
};
/** Where the camera stands for each chapter. at: place, to: what it looks at, side: how far the subject moves off the middle on a wide screen. */
const VIEWS = {
  hero: { at: [13.5, 5.6, 25.5], to: [1.6, 2.3, 3], fov: 30, hour: "morning", side: 0.17, tall: { at: [17, 8, 34], to: [2.4, 2.2, 3] } },
  charge: { at: [3.1, 2.0, 14.6], to: [4.3, 1.3, 6.2], fov: 32, hour: "morning", side: 0.19, tall: { at: [3.6, 2.4, 19], to: [4.3, 1.1, 6.2] } },
  drive: { at: [2.6, 2.6, 18.6], to: [4.6, 1.15, 7.6], fov: 32, hour: "noon", side: 0.18, tall: { at: [2.4, 3.2, 23], to: [3.2, 1.0, 7.6] } },
  stop: { at: [-0.9, 2.5, 17.4], to: [-3.2, 1.2, 7.2], fov: 33, hour: "afternoon", side: 0.18, tall: { at: [-1.4, 3, 22], to: [-3.6, 0.9, 7.2] } },
  pay: { at: [-1.9, 1.9, 13.4], to: [-3.6, 1.15, 6.6], fov: 34, hour: "dusk", side: 0.18, tall: { at: [-2.4, 2.4, 17.5], to: [-4.2, 1.0, 6.6] } },
  swap: { at: [2.2, 1.9, 13.2], to: [3.9, 1.3, 6], fov: 32, hour: "night", side: 0.18, tall: { at: [2.8, 2.3, 17], to: [4.0, 1.1, 6] } },
  // The next morning: the same rickshaw at the same charger, and the camera goes to its battery.
  battery: { at: [5.1, 1.5, 12.7], to: [5.75, 0.95, 7.2], fov: 30, hour: "dawn", side: 0.23, tall: { at: [5.0, 1.5, 13.4], to: [5.7, 0.62, 7.2] } },
};
export const ORDER = Object.keys(VIEWS), [HERO, CHARGE, DRIVE, STOP, PAY, SWAP, BATTERY] = ORDER.keys();
/** Everybody who reaches for one EV. The places are around its battery. */
const IDS = ["charger", "stranger", "lender", "thief", "seller"], BAY = CHARGER[0] + 2.55, HOME = -4.4, LANE = 7.1, START = -9, mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t), v3 = (a) => new T.Vector3(...a);

export function makeWorld(canvas, { still }) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.toneMapping = T.NeutralToneMapping;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.5, 260), wide = () => canvas.clientWidth > 820; scene.fog = new T.Fog(0xffffff, 20, 90);
  const live = { p: 0, lamps: 0, px: 0, py: 0, head: 0, alarm: 0 }; let dirty = true;

  const sky = new T.Mesh(new T.SphereGeometry(200, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { high: { value: new T.Color() }, air: { value: new T.Color() } }, vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "uniform vec3 high, air; varying vec3 d; void main(){ gl_FragColor = vec4(mix(air, high, smoothstep(0.02, 0.62, d.y)), 1.0);\n#include <colorspace_fragment>\n}" })); sky.frustumCulled = false; scene.add(sky);
  const soil = new T.MeshStandardMaterial({ roughness: 1 }), ground = new T.Mesh(new T.CircleGeometry(190, 48), soil); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.03; ground.receiveShadow = true; scene.add(ground);
  const road = new T.Mesh(new T.PlaneGeometry(190, 3), new T.MeshStandardMaterial({ color: PAINT.road, roughness: 1 })); road.rotation.x = -Math.PI / 2; road.position.set(0, 0, 7.65); road.receiveShadow = true; scene.add(road);
  const sun = new T.DirectionalLight(0xffffff, 3), fill = new T.HemisphereLight(0xffffff, 0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; Object.assign(sun.shadow.camera, { left: -24, right: 20, top: 18, bottom: -16, near: 1, far: 70 }); sun.target.position.set(-2, 0, 4); scene.add(sun, sun.target, fill);

  const st = street(), tw = town(); tw.mesh.castShadow = false; scene.add(st.mesh, tw.mesh);
  // windows: one material each, so that a single room can go dark
  const rooms = {}; for (const [id, x, y, z, w, h, side] of st.windows) { const m = (rooms[id] ??= { on: 1, mat: new T.MeshStandardMaterial({ color: 0x4e6f8c, roughness: 0.25, emissive: 0xffc56b, emissiveIntensity: 0 }) }), q = new T.Mesh(new T.PlaneGeometry(w, h), m.mat); q.position.set(x, y, z); if (side) q.rotation.y = Math.PI / 2; scene.add(q); }
  const far = new T.InstancedMesh(new T.PlaneGeometry(0.95, 1.15), new T.MeshBasicMaterial({ color: 0xffffff }), tw.lit.length), mat4 = new T.Matrix4(); tw.lit.forEach(([x, y, z], i) => far.setMatrixAt(i, mat4.makeTranslation(x, y, z))); scene.add(far); const tint = new T.Color(), pane = new T.Color(0xaebfcb), glow = new T.Color(0xffc873);

  const page = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const bulb = new T.Mesh(new T.SphereGeometry(0.11, 18, 12), new T.MeshBasicMaterial({ color: 0xfff1cf, toneMapped: false })), porch = new T.PointLight(0xffe0c4, 0, 9, 1.5); bulb.position.set(1.3, 2.55, 1.18); porch.position.set(1.3, 2.6, 2.7); scene.add(bulb, porch);

  // the wires. All of them reach for the battery of one EV. Parcels run along them as swellings
  // None is there at first. Each one grows towards the battery when the EV is NEAR[i] metres from its place, and its end then follows the EV.
  const N = IDS.length, state = IDS.map(() => 0), hot = IDS.map(() => -1), grown = IDS.map(() => (still ? 1 : 0)), NEAR = [11, 8.5, 6, 3.5, 1.2], GAP = 0.65, GROW = 1.3, wires = { grown: { value: grown }, shift: { value: 0 }, time: { value: 0 }, state: { value: state }, hot: { value: hot }, night: { value: 0 }, fogColor: { value: new T.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 } };
  const wireMat = new T.ShaderMaterial({ uniforms: wires,
    vertexShader: `attribute vec2 aWire; uniform float time; uniform float hot[${N}]; uniform float state[${N}]; uniform float grown[${N}]; uniform float shift; varying float vP, vS, vH, vFog, vLeft; varying vec3 vN;
      void main(){ int i = int(aWire.x + 0.5); float u = uv.x; float a = fract(u * 3.0 - time * 0.09 - aWire.y); float p = smoothstep(0.045, 0.0, abs(a - 0.5)); float g = grown[i]; vLeft = g - u; float n = max(smoothstep(0.93, 0.985, u), smoothstep(0.05, 0.0, vLeft) * step(g, 0.999)); /* thin at its end, and where it meets the battery */ float h = hot[i] < 0.0 ? 0.0 : smoothstep(0.05, 0.0, abs(u - hot[i]));
        vP = p; vH = h; vS = state[i]; vN = normalize(normalMatrix * normal); vec4 m = modelViewMatrix * vec4(position + normal * (p * 0.055 * (1.0 - n) + h * 0.13 - n * 0.02) + vec3(shift * smoothstep(0.3, 0.95, u), 0.0, 0.0), 1.0); vFog = -m.z; gl_Position = projectionMatrix * m; }`,
    fragmentShader: `uniform vec3 fogColor; uniform float fogNear, fogFar, night; varying float vP, vS, vH, vFog, vLeft; varying vec3 vN;
      void main(){ if (vLeft < 0.0) discard; vec3 c = vec3(0.92, 0.42, 0.012); c = mix(c, vec3(0.55, 0.022, 0.016), clamp(vS, 0.0, 1.0)); c = mix(c, vec3(0.08, 0.025, 0.38), clamp(-vS, 0.0, 1.0)); float l = 0.62 + 0.38 * clamp(vN.y * 0.6 + vN.z * 0.5 + 0.2, 0.0, 1.0); c *= mix(l, 1.0, night * 0.8); c = mix(c, vec3(1.0, 0.86, 0.52), max(vP * 0.55, vH));
        gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vFog)), 1.0);\n#include <colorspace_fragment>\n}` });
  const reach = new T.Group(); scene.add(reach);
  IDS.forEach((id, i) => {
    const e = new T.Vector3(BAY - 0.25 + (i - 2) * 0.1, 0.72, LANE + 0.22 + (i % 2) * 0.08), a = [2.5, 0.35, 1.1, 5.6, 2.0][i], away = new T.Vector3(BAY + Math.cos(a) * 52, 13 + i * 3, 1 - Math.sin(a) * 30), near = e.clone().add(new T.Vector3((i - 2) * 0.55, 2.3 + (i % 3) * 0.5, i === 3 ? 0.8 : 0.35)), mid = e.clone().lerp(away, 0.36); mid.y = 7.5 + i * 0.8;
    const g = new T.TubeGeometry(new T.CatmullRomCurve3([away, mid, near, e], false, "centripetal"), 420, 0.034, 8), w = new Float32Array(g.attributes.position.count * 2); for (let j = 0; j < w.length; j += 2) { w[j] = i; w[j + 1] = i * 0.37; } g.setAttribute("aWire", new T.BufferAttribute(w, 2)); const m = new T.Mesh(g, wireMat); m.frustumCulled = false; reach.add(m);
  });

  // the e-rickshaw where it all began
  const make = () => { const g = new T.Group(); g.wheels = []; scene.add(g); return g; }, rick = make(), plain = make(); rick.position.set(still ? BAY : START, 0, LANE); plain.position.set(-9, 0, 8.45);
  let loaded = false; const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); loader.loadAsync("/models/small.glb").then((f) => { const part = (n) => f.scene.getObjectByName(n); for (const g of [rick, plain]) { g.add(part("body").clone(), part("body_clear").clone()); for (const at of WHEELS) { const c = part("wheel").clone(); c.position.set(...at); g.wheels.push(c); g.add(c); } g.traverse((m) => { if (m.isMesh) m.castShadow = m.material.name !== "glass"; }); } ordinary(); loaded = eye.visible = true; if (live.p > 0.5 && live.p < DRIVE) rick.position.x = BAY; dirty = true; gl.shadowMap.needsUpdate = true; }, () => {});
  /** The other rickshaw is a different one: other paint, and a plain grey battery without our seal. */
  const OTHER = { rose: 0x3f7f9d, violet: 0x55607a }, stop = new T.MeshBasicMaterial({ color: 0xff3a2a, toneMapped: false });
  function ordinary() {
    plain.traverse((m) => { const c = m.isMesh && OTHER[m.material.name]; if (c) { m.material = m.material.clone(); m.material.color.set(c); } });
    const k = new Kit(); k.box(0x7d8594, [0.68, 0.5, 1.12], [-0.29, 0.33, 0], undefined, 0.03).box(0x5f6777, [0.7, 0.06, 1.14], [-0.29, 0.79, 0], undefined, 0.02).box(PAINT.trim, [0.4, 0.2, 0.02], [-0.29, 0.48, 0.565], undefined, 0.01); plain.add(k.mesh(paint()));
    for (const x of [-1.5, 1.42]) { const l = new T.Mesh(new T.SphereGeometry(0.075, 14, 10), stop); l.position.set(x, 0.78, 0.5 - (x > 0 ? 0.28 : 0)); l.visible = false; l.name = "hazard"; plain.add(l); }
  }
  const roll = (g, d) => { g.position.x += d; for (const w of g.wheels) w.rotation.z -= d / 0.27; };
  // its headlamp: dark while the battery is off
  const eye = new T.Mesh(new T.SphereGeometry(0.07, 16, 12), new T.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false })), beam = new T.SpotLight(0xffe2a0, 0, 11, 0.5, 0.7, 1.1); eye.position.set(1.33, 0.86, 0); beam.position.set(1.45, 0.86, 0); beam.target.position.set(6, 0.1, 0.2); eye.visible = false; rick.add(eye, beam, beam.target);
  // a stranger with a phone, by day; at night a thief with a battery that is not his
  const figure = (draw) => { const k = new Kit(); draw(k); const m = k.mesh(paint()); scene.add(m); return m; };
  const stranger = figure((k) => { person(k, PAINT.ink, [6.7, 0.14, 10.6], { facing: Math.PI / 2 + 0.45, reach: true }); k.box(0xb9f09c, [0.09, 0.17, 0.02], [6.5, 1.12, 10.15], [-0.4, 0.2, 0]); });
  const thief = figure((k) => { person(k, PAINT.ink, [5.15, 0.05, 6.1], { facing: Math.PI - 0.2, reach: true }); k.box(PAINT.marigold, [0.62, 0.42, 0.42], [4.35, 0.1, 6.25], undefined, 0.05).box(PAINT.door, [0.64, 0.09, 0.44], [4.35, 0.52, 6.25], undefined, 0.03).rod(PAINT.dark, 0.035, 0.07, [4.2, 0.61, 6.25]).rod(PAINT.rose, 0.035, 0.07, [4.5, 0.61, 6.25]).bar(PAINT.dark, 0.022, [4.5, 0.64, 6.25], [3.95, 0.7, 5.75]).bar(PAINT.dark, 0.022, [3.95, 0.7, 5.75], [3.76, 1.08, 5.52]); });
  const siren = new T.PointLight(0xff3a2a, 0, 7, 1.4); siren.position.set(CHARGER[0], 2.6, 6.4); scene.add(siren);

  // the public charger: a screen that is redrawn, its own code, and a sticker that somebody put over it
  const post = new T.Group(); post.add(charger()); scene.add(post);
  const shown = page(512, 300, () => {}), glass = new T.Mesh(new T.PlaneGeometry(0.62, 0.36), new T.MeshBasicMaterial({ map: shown, toneMapped: false })); glass.position.set(CHARGER[0], 1.72, CHARGER[2] + 0.235); post.add(glass);
  // One screen plays two parts: the charger by day, the swap point at night. Each keeps its own text.
  const says = ["Ready", "Ready"]; let part = 0;
  function redraw() { const text = says[part], x = shown.image.getContext("2d"), bad = text === "STOLEN"; x.fillStyle = bad ? "#c42a22" : "#171b2e"; x.fillRect(0, 0, 512, 300); x.fillStyle = bad ? "#ffffff" : "#b9f09c"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 ${text.length > 4 ? 104 : 190}px Anek, sans-serif`; x.fillText(text, 256, 162); shown.needsUpdate = true; dirty = true; } redraw();
  const screen = (text, i = 0) => { says[i] = text; if (i === part) redraw(); };
  // The squares are only drawn. This code leads nowhere.
  const code = (seed, ink, back, words) => page(300, 360, (x) => { x.fillStyle = back; x.fillRect(0, 0, 300, 360); x.fillStyle = ink; let s = seed; for (let i = 0; i < 17; i++) for (let j = 0; j < 17; j++) { s = (s * 16807) % 2147483647; if (s % 100 < 48) x.fillRect(31 + i * 14, 24 + j * 14, 14, 14); } for (const [a, b] of [[31, 24], [171, 24], [31, 164]]) { x.fillStyle = back; x.fillRect(a, b, 98, 98); x.fillStyle = ink; x.fillRect(a, b, 84, 84); x.fillStyle = back; x.fillRect(a + 13, b + 13, 58, 58); x.fillStyle = ink; x.fillRect(a + 26, b + 26, 32, 32); } x.font = "700 42px Anek, sans-serif"; x.textAlign = "center"; x.fillText(words, 150, 328); });
  const plate = (map, z) => { const m = new T.Mesh(new T.PlaneGeometry(0.5, 0.6), new T.MeshBasicMaterial({ map, side: T.DoubleSide, toneMapped: false })); m.position.set(CHARGER[0], 1.08, z); post.add(m); return m; };
  plate(code(11, "#171b2e", "#ffffff", "Plug 2"), CHARGER[2] + 0.235); const sticker = plate(code(97, "#171b2e", "#f6b319", "Pay here"), CHARGER[2] + 0.25); sticker.rotation.z = 0.09; sticker.scale.setScalar(1.08);
  const cable = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[0.3, 1.1, 0.1], [0.62, 0.5, 0.45], [1.0, 0.36, 0.75], [1.5, 0.62, 0.95]].map(([x, y, z]) => new T.Vector3(CHARGER[0] + x, y, CHARGER[2] + z))), 40, 0.028, 8), new T.MeshStandardMaterial({ color: PAINT.dark, roughness: 0.7 })); cable.castShadow = true; cable.visible = false; post.add(cable);

  // hour and camera
  const A = new T.Color(), B = new T.Color(), blend = (out, a, b, t) => out.copy(A.set(a)).lerp(B.set(b), t), at = new T.Vector3(), to = new T.Vector3(); let lastP = -1, lastSize = "", side = 0;
  const pick = (v) => (wide() ? v : { ...v, ...v.tall });
  function place() {
    const i = Math.min(ORDER.length - 2, Math.floor(live.p)), t = ease(Math.min(1, Math.max(0, live.p - i))), a = VIEWS[ORDER[i]], b = VIEWS[ORDER[i + 1]], h1 = HOURS[a.hour], h2 = HOURS[b.hour], a1 = pick(a), b1 = pick(b);
    at.copy(v3(a1.at)).lerp(v3(b1.at), t); to.copy(v3(a1.to)).lerp(v3(b1.to), t); at.y += Math.sin(t * Math.PI) * 1.6; cam.fov = mix(a.fov, b.fov, t) * (wide() ? 1 : 1.12); side = mix(a.side, b.side, t);
    if (lastP !== live.p) {
      lastP = live.p; blend(sky.material.uniforms.high.value, h1.high, h2.high, t); blend(sky.material.uniforms.air.value, h1.air, h2.air, t); scene.fog.color.copy(sky.material.uniforms.air.value); scene.fog.near = mix(h1.near, h2.near, t); scene.fog.far = mix(h1.far, h2.far, t); blend(soil.color, h1.ground, h2.ground, t);
      wires.fogColor.value.copy(scene.fog.color); wires.fogNear.value = scene.fog.near; wires.fogFar.value = scene.fog.far; blend(sun.color, h1.sun[0], h2.sun[0], t); sun.intensity = mix(h1.sun[1], h2.sun[1], t); sun.position.set(...[2, 3, 4].map((k) => mix(h1.sun[k], h2.sun[k], t) * 1.3)); fill.color.copy(sky.material.uniforms.high.value).lerp(B.set(0xffffff), 0.45); fill.groundColor.copy(soil.color); fill.intensity = mix(h1.fill, h2.fill, t); live.lamps = mix(h1.lamps, h2.lamps, t); wires.night.value = live.lamps; gl.shadowMap.needsUpdate = true;
      const lum = scene.fog.color; document.documentElement.style.setProperty("--air", `#${lum.getHexString()}`);
    }
    cam.position.copy(at).add(v3([live.px * 0.035 * at.distanceTo(to), -live.py * 0.02 * at.distanceTo(to), 0])); cam.lookAt(to);
    const w = canvas.clientWidth, h = canvas.clientHeight; if (wide()) cam.setViewOffset(w, h, -w * side, 0, w, h); else cam.setViewOffset(w, h, 0, h * 0.2, w, h); cam.updateProjectionMatrix();
  }
  function lights() {
    const L = live.lamps; for (const [id, r] of Object.entries(rooms)) { r.mat.emissiveIntensity = L * 1.5 * (id === "side" ? 0.7 : 1); r.mat.color.set(L > 0.5 ? 0x1d2440 : 0x4e6f8c); }
    tw.lit.forEach((w, i) => far.setColorAt(i, tint.copy(pane).lerp(w[3] > 0.45 ? glow : B.set(0x1d2244), L))); far.instanceColor.needsUpdate = true;
    porch.intensity = L * 9; bulb.material.color.set(0xfff1cf).multiplyScalar(0.35 + 0.65 * L);
    const on = Math.abs(live.p - PAY) < 0.5 ? live.head : halted && Math.abs(live.p - STOP) <= 0.5 && Math.abs(rick.position.x - HOME) < 0.2 ? 0 : 1; eye.material.color.set(0xffe9b0).multiplyScalar(0.2 + 0.8 * on); beam.intensity = on * L * 60; siren.intensity = Math.abs(live.p - SWAP) < 0.6 ? live.alarm * 26 : 0;
  }
  /** What every figure does in the chapter that is open. */
  let cutOff = false, halted = false, speed = 3.2, clock = 0;
  const MOVE = 3.2, COME = 4.2, steer = (g, to, dt, MOVE = 3.2) => { const x = g.position.x; if (still) { g.position.x = to; return; } if (x > to + 0.3) { roll(g, MOVE * dt); if (g.position.x > 13) g.position.x = -13; } else if (x < to) roll(g, Math.min(MOVE * dt, (to - x) * Math.min(1, dt * 2.2))); };
  /** One wire after another, while the EV comes. Out of sight they all let go, so they come again the next time. */
  const birth = IDS.map(() => -1);
  function grow() {
    if (still) return; if (!reach.visible) { birth.fill(-1); grown.fill(0); return; }
    const off = rick.position.x - BAY, left = off > 0.3 ? Infinity : -off, i = birth.indexOf(-1); wires.shift.value = Math.min(0, off);
    if (loaded && i >= 0 && left < NEAR[i] && (!i || clock - birth[i - 1] >= GAP)) birth[i] = clock;
    birth.forEach((b, k) => { grown[k] = b < 0 ? 0 : 1 - (1 - Math.min(1, (clock - b) / GROW)) ** 2; });
  }
  function act(dt) {
    clock += dt; const was = rick.position.x, c = Math.round(live.p), day = Math.abs(live.p - DRIVE) < 0.75;
    if (c <= CHARGE) { if (loaded) steer(rick, BAY, dt, COME); } else if (c === BATTERY) { if (rick.position.x < BAY - 3) rick.position.x = BAY - 3; steer(rick, BAY, dt); } else if (c >= PAY) { if (rick.position.x > 3) rick.position.x = -8.5; steer(rick, HOME, dt); }
    else if (c === STOP) { if (halted) steer(rick, HOME, dt, 4.6); else if (still) rick.position.x = -1.6; else { const here = Math.abs(live.p - STOP) < 0.1; roll(rick, MOVE * dt); if (rick.position.x > (here ? (wide() ? 6.5 : 1.5) : 9)) rick.position.x = here && !wide() ? -8.5 : -11; } }
    else if (still) { rick.position.x = 6.2; plain.position.x = 3; }
    else { roll(rick, MOVE * dt); if (rick.position.x > (cutOff ? 10.5 : 13)) rick.position.x = cutOff ? -3.4 : -4; speed = cutOff && plain.position.x > 3.4 ? speed * Math.exp(-dt * 2.4) : cutOff ? MOVE : MOVE; roll(plain, speed * dt); if (plain.position.x > 13) plain.position.x = -4; }
    for (const l of plain.children) if (l.name === "hazard") l.visible = cutOff && speed < 1.5 && (still || Math.floor(clock * 2.2) % 2 === 0);
    plain.visible = day; stranger.visible = day; thief.visible = Math.abs(live.p - SWAP) < 0.55; reach.visible = live.p < CHARGE - 0.4 || live.p > BATTERY - 0.45; cable.visible = (c <= CHARGE || c === BATTERY) && Math.abs(rick.position.x - BAY) < 0.06; sticker.visible = live.p < DRIVE; grow();
    const now = live.p > DRIVE && live.p < BATTERY - 0.5 ? 1 : 0; if (now !== part) { part = now; redraw(); }
    if (rick.position.x !== was || day) gl.shadowMap.needsUpdate = true;
  }
  const tip = new T.Vector2(); let aim = null;
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight, s = `${w}x${h}`; if (s === lastSize) return; lastSize = s; gl.setPixelRatio(Math.min(devicePixelRatio, w > 820 ? 1.75 : 2)); gl.setSize(w, h, false); cam.aspect = w / h; dirty = true; };
  const world = {
    live, screen, wake: () => { dirty = true; },
    /** p counts chapters: 0 is the first view, 1 the second. */
    go(p) { const q = Math.max(0, Math.min(ORDER.length - 1, p)); if (q !== live.p) { live.p = q; dirty = true; } },
    pointer(x, y) { tip.set(x * 2 - 1, 1 - y * 2); aim = tip; },
    frame(t, dt) {
      size(); if (still && !dirty) return; dirty = false;
      if (!still) { wires.time.value = t; live.px += ((aim?.x ?? 0) - live.px) * Math.min(1, dt * 3); live.py += ((aim?.y ?? 0) - live.py) * Math.min(1, dt * 3); }
      act(dt); place(); lights();
      gl.render(scene, cam);
    },
    /** The false code comes off the charger and falls, or is stuck on again. */
    peel(off) { const d = still ? 0 : 0.9; if (off) gsap.timeline({ onUpdate: world.wake, onComplete: world.wake }).to(sticker.rotation, { x: -0.9, duration: d * 0.4, ease: "power2.in" }).to(sticker.position, { y: 0.2, z: CHARGER[2] + 0.62, duration: d * 0.6, ease: "power2.in" }).to(sticker.rotation, { x: -1.5, z: 0.5, duration: d * 0.6 }, "<"); else { sticker.rotation.set(0, 0, 0.09); sticker.position.set(CHARGER[0], 1.08, CHARGER[2] + 0.25); world.wake(); } },
    /** Both set off together. Afterwards cut() stops the ordinary one, as the real answer said. */
    race() { cutOff = false; speed = MOVE; rick.position.x = 0.2; plain.position.x = -1.6; world.wake(); },
    cut() { cutOff = true; world.wake(); },
    /** After the stop is due: he parks, and only then his lamp goes out. */
    halt(on) { halted = on; world.wake(); },
    /** Every wire that reaches for the battery gets the colour of the seal. */
    seal(on) { const s = { v: state[0] }; gsap.to(s, { v: on ? -1 : 0, duration: still ? 0 : 1.1, ease: "power2.out", onUpdate() { state.fill(s.v); world.wake(); }, onComplete() { state.fill(s.v); world.wake(); } }); },
    /** The headlamp of the parked rickshaw, 0 or 1. */
    lamp(on) { gsap.to(live, { head: on ? 1 : 0, duration: still ? 0 : 0.5, onUpdate: world.wake, onComplete: world.wake }); },
    alarm(on) { gsap.killTweensOf(live, "alarm"); if (!on || still) { live.alarm = on ? 0.8 : 0; world.wake(); } else gsap.fromTo(live, { alarm: 1 }, { alarm: 0.25, duration: 0.55, repeat: 7, yoyo: true, ease: "sine.inOut" }); },
    /** Where a rickshaw is on the screen, in pixels: just above its roof. */
    spot(id) { const g = id === "plain" ? plain : rick, p = new T.Vector3(g.position.x, 2.25, g.position.z).project(cam); return [((p.x + 1) / 2) * canvas.clientWidth, ((1 - p.y) / 2) * canvas.clientHeight]; },
  };
  return world;
}
