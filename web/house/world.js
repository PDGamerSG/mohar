// The picture behind the front page: one house, one day. It only draws. What it shows is decided in main.js, by the real code.
import * as T from "three";
import gsap from "gsap";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { WHEELS } from "../note/models.js";
import { BOX, charger, CHARGER, ENDS, Kit, paint, PAINT, PHONE, READER, street, town } from "./build.js";

/** The hours of the day. high: top of the sky, air: horizon and mist, sun: [colour, strength, x, y, z], fill: light from the sky, lamps: how far the lamps are on. */
const HOURS = {
  morning: { high: 0x8fb9de, air: 0xdbe7ef, ground: 0xc9d6dc, sun: [0xfff0d6, 3.9, 14, 17, 17], fill: 1.9, lamps: 0, near: 26, far: 88 },
  noon: { high: 0x86b7da, air: 0xe6ebe4, ground: 0xd3d8cf, sun: [0xfff6e4, 3.6, 9, 20, 22], fill: 2, lamps: 0, near: 18, far: 74 },
  dusk: { high: 0x5b5a9e, air: 0xf0a883, ground: 0xb98e8c, sun: [0xffa062, 2.7, 22, 7.5, 13], fill: 0.95, lamps: 0.55, near: 20, far: 76 },
  night: { high: 0x10143a, air: 0x2b3068, ground: 0x4a5190, sun: [0x93a6ff, 0.95, -10, 18, 16], fill: 0.5, lamps: 1, near: 20, far: 84 },
};
/** Where the camera stands for each chapter. at: place, to: what it looks at, side: how far the subject moves off the middle on a wide screen. */
const VIEWS = {
  hero: { at: [13.5, 5.6, 25.5], to: [1.6, 2.3, 3], fov: 30, hour: "morning", side: 0.17, tall: { at: [17, 8, 34], to: [2.4, 2.2, 3] } },
  charge: { at: [3.1, 2.0, 14.6], to: [4.3, 1.3, 6.2], fov: 32, hour: "morning", side: 0.19, tall: { at: [3.6, 2.4, 19], to: [4.3, 1.1, 6.2] } },
  wifi: { at: [-8.0, 2.1, 22.6], to: [-8.8, 1.72, 13], fov: 30, hour: "noon", side: 0.185, tall: { at: [-8.3, 2.4, 27.5], to: [-8.8, 1.7, 13] } },
  letter: { at: [3.5, 2.35, 10.2], to: [1.75, 2.62, 4.6], fov: 32, hour: "dusk", side: 0.18, tall: { at: [3.2, 2.6, 12.4], to: [1.75, 2.6, 4.6] } },
  door: { at: [1.05, 1.95, 6.5], to: [0.25, 1.72, 1], fov: 38, hour: "night", side: 0.17, tall: { at: [0.7, 2, 7.4], to: [0.25, 1.75, 1] } },
  all: { at: [16.5, 11, 29], to: [-3.4, 2.7, 0], fov: 32, hour: "night", side: 0.18, tall: { at: [9, 13, 46], to: [-3.8, 2.4, 0] } },
};
export const ORDER = Object.keys(VIEWS), CHARGE = ORDER.indexOf("charge"), LETTER = ORDER.indexOf("letter");
const IDS = Object.keys(ENDS), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t), v3 = (a) => new T.Vector3(...a);

export function makeWorld(canvas, { still }) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.toneMapping = T.NeutralToneMapping;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.5, 260), wide = () => canvas.clientWidth > 820; scene.fog = new T.Fog(0xffffff, 20, 90);
  const live = { p: 0, lamps: 0, porch: 1, door: 0, inside: 0, lamp: 0, px: 0, py: 0, dark: 0 }; let dirty = true;

  const sky = new T.Mesh(new T.SphereGeometry(200, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { high: { value: new T.Color() }, air: { value: new T.Color() } }, vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "uniform vec3 high, air; varying vec3 d; void main(){ gl_FragColor = vec4(mix(air, high, smoothstep(0.02, 0.62, d.y)), 1.0);\n#include <colorspace_fragment>\n}" })); sky.frustumCulled = false; scene.add(sky);
  const soil = new T.MeshStandardMaterial({ roughness: 1 }), ground = new T.Mesh(new T.CircleGeometry(190, 48), soil); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.03; ground.receiveShadow = true; scene.add(ground);
  const road = new T.Mesh(new T.PlaneGeometry(190, 3), new T.MeshStandardMaterial({ color: PAINT.road, roughness: 1 })); road.rotation.x = -Math.PI / 2; road.position.set(0, 0, 7.65); road.receiveShadow = true; scene.add(road);
  const sun = new T.DirectionalLight(0xffffff, 3), fill = new T.HemisphereLight(0xffffff, 0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; Object.assign(sun.shadow.camera, { left: -24, right: 20, top: 18, bottom: -16, near: 1, far: 70 }); sun.target.position.set(-2, 0, 4); scene.add(sun, sun.target, fill);

  const st = street(), tw = town(); tw.mesh.castShadow = false; scene.add(st.mesh, tw.mesh);
  // windows: one material each, so that a single room can go dark
  const rooms = {}; for (const [id, x, y, z, w, h, side] of st.windows) { const m = (rooms[id] ??= { on: 1, mat: new T.MeshStandardMaterial({ color: 0x4e6f8c, roughness: 0.25, emissive: 0xffc56b, emissiveIntensity: 0 }) }), q = new T.Mesh(new T.PlaneGeometry(w, h), m.mat); q.position.set(x, y, z); if (side) q.rotation.y = Math.PI / 2; scene.add(q); }
  const far = new T.InstancedMesh(new T.PlaneGeometry(0.95, 1.15), new T.MeshBasicMaterial({ color: 0xffffff }), tw.lit.length), mat4 = new T.Matrix4(); tw.lit.forEach(([x, y, z], i) => far.setMatrixAt(i, mat4.makeTranslation(x, y, z))); scene.add(far); const tint = new T.Color(), pane = new T.Color(0xaebfcb), glow = new T.Color(0xffc873);

  // the door turns on its left edge. Behind it is a lit hall
  const hinge = new T.Group(); hinge.position.set(-0.36, 0.4, 1.03); { const k = new Kit(); k.box(PAINT.door, [1.14, 2.24, 0.08], [0.57, 0, 0]); for (const [y, h] of [[0.16, 0.8], [1.12, 0.96]]) for (const x of [0.31, 0.83]) k.box(0x6643bf, [0.4, h, 0.05], [x, y, 0.035]); k.ball(PAINT.marigold, 0.05, [1.02, 1.05, 0.09]); hinge.add(k.mesh(paint())); } scene.add(hinge);
  const page = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const room = page(512, 1000, (x, w, h) => { const g = x.createRadialGradient(w * 0.5, 300, 20, w * 0.5, 300, 760); g.addColorStop(0, "#fff0c4"); g.addColorStop(0.45, "#f6c274"); g.addColorStop(1, "#c87a3e"); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = "#a85c34"; x.beginPath(); x.moveTo(0, h); x.lineTo(110, 800); x.lineTo(w - 110, 800); x.lineTo(w, h); x.fill(); x.fillStyle = "#e0a05a"; x.fillRect(110, 780, w - 220, 20); x.strokeStyle = "#6b3a24"; x.lineWidth = 5; x.beginPath(); x.moveTo(256, 0); x.lineTo(256, 190); x.stroke(); x.fillStyle = "#6b3a24"; x.beginPath(); x.moveTo(256, 180); x.lineTo(330, 262); x.lineTo(182, 262); x.fill(); x.fillStyle = "#fffbe6"; x.beginPath(); x.arc(256, 266, 34, 0, Math.PI); x.fill(); x.fillStyle = "#4f2ca3"; x.fillRect(180, 640, 152, 16); x.fillRect(192, 656, 12, 130); x.fillRect(308, 656, 12, 130); x.fillStyle = "#d8577d"; x.fillRect(236, 584, 40, 56); x.fillStyle = "#5f9a6b"; for (const [a, b, r] of [[256, 556, 34], [230, 570, 24], [284, 566, 26]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } });
  const hall = new T.Mesh(new T.PlaneGeometry(1.16, 2.26), new T.MeshBasicMaterial({ map: room, toneMapped: false })); hall.position.set(0.2, 1.53, 1.012); scene.add(hall);
  const bulb = new T.Mesh(new T.SphereGeometry(0.11, 18, 12), new T.MeshBasicMaterial({ color: 0xfff1cf, toneMapped: false })); bulb.position.set(1.3, 2.55, 1.18); scene.add(bulb);
  const porch = new T.PointLight(0xffe0c4, 0, 9, 1.5), inner = new T.PointLight(0xffbe6a, 0, 10, 1.5), desk = new T.PointLight(0xffd7a0, 0, 8, 1.8); porch.position.set(1.3, 2.6, 2.7); inner.position.set(0.2, 1.6, 2.1); desk.position.set(BOX[0] + 0.5, 3.4, 6.6); scene.add(porch, inner, desk);

  // the wires. Every one ends at a thing. Parcels run along them as swellings
  const N = IDS.length, state = IDS.map(() => 0), hot = IDS.map(() => -1), wires = { time: { value: 0 }, state: { value: state }, hot: { value: hot }, night: { value: 0 }, fogColor: { value: new T.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 } };
  const wireMat = new T.ShaderMaterial({ uniforms: wires,
    vertexShader: `attribute vec2 aWire; uniform float time; uniform float hot[${N}]; uniform float state[${N}]; varying float vP, vS, vH, vFog; varying vec3 vN;
      void main(){ int i = int(aWire.x + 0.5); float u = uv.x; float a = fract(u * 3.0 - time * 0.09 - aWire.y); float p = smoothstep(0.045, 0.0, abs(a - 0.5)); float h = hot[i] < 0.0 ? 0.0 : smoothstep(0.05, 0.0, abs(u - hot[i]));
        vP = p; vH = h; vS = state[i]; vN = normalize(normalMatrix * normal); vec4 m = modelViewMatrix * vec4(position + normal * (p * 0.055 + h * 0.13), 1.0); vFog = -m.z; gl_Position = projectionMatrix * m; }`,
    fragmentShader: `uniform vec3 fogColor; uniform float fogNear, fogFar, night; varying float vP, vS, vH, vFog; varying vec3 vN;
      void main(){ vec3 c = vec3(0.92, 0.42, 0.012); c = mix(c, vec3(0.55, 0.022, 0.016), clamp(vS, 0.0, 1.0)); c = mix(c, vec3(0.08, 0.025, 0.38), clamp(-vS, 0.0, 1.0)); float l = 0.62 + 0.38 * clamp(vN.y * 0.6 + vN.z * 0.5 + 0.2, 0.0, 1.0); c *= mix(l, 1.0, night * 0.8); c = mix(c, vec3(1.0, 0.86, 0.52), max(vP * 0.55, vH));
        gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vFog)), 1.0);\n#include <colorspace_fragment>\n}` });
  IDS.forEach((id, i) => {
    const e = v3(ENDS[id]), a = i * 2.399 + 0.6, high = 9 + (i % 4) * 3.2, away = new T.Vector3(Math.cos(a) * 62, high + 5, Math.sin(a) * 34 - (Math.sin(a) > 0.2 ? 0 : 12)); if (away.z > 9) away.z = 9 - away.z * 0.35; if (Math.abs(away.x) < 26) away.x = Math.sign(away.x || 1) * (30 + i * 2);
    const front = id === "solar-home" ? 0.1 : 1.1, near = e.clone().add(new T.Vector3(Math.sign(away.x) * 1.1, 1.5 + (i % 3) * 0.35, front)), mid = e.clone().lerp(away, 0.42); mid.y = mix(e.y, high, 0.62) + 1; mid.z += 1.5;
    const g = new T.TubeGeometry(new T.CatmullRomCurve3([away, mid, near, e], false, "centripetal"), 420, 0.034, 8), w = new Float32Array(g.attributes.position.count * 2); for (let j = 0; j < w.length; j += 2) { w[j] = i; w[j + 1] = i * 0.37; } g.setAttribute("aWire", new T.BufferAttribute(w, 2)); const m = new T.Mesh(g, wireMat); m.frustumCulled = false; scene.add(m);
  });

  // slips with the names that leave the phone
  const slips = new T.Group(); scene.add(slips); const phone = new T.Mesh(new T.BoxGeometry(0.17, 0.018, 0.32), new T.MeshStandardMaterial({ color: 0x23263d, emissive: 0xffe2a8, emissiveIntensity: 0.4 })); phone.position.set(PHONE[0] - 0.12, PHONE[1], PHONE[2] - 0.02); phone.rotation.y = 0.5; scene.add(phone);
  const slipBack = page(640, 128, (x, w, h) => { x.fillStyle = "#4f2ca3"; x.fillRect(0, 0, w, h); x.strokeStyle = "#8f74d6"; x.lineWidth = 5; for (let i = -2; i < 14; i++) { x.beginPath(); x.arc(i * 54, h / 2, 46, 0, 7); x.stroke(); } });
  function names(list) {
    slips.clear(); list.forEach((name, i) => {
      const w = 640, front = page(w, 128, (x, cw, ch) => { x.fillStyle = "#f6b319"; x.fillRect(0, 0, cw, ch); x.fillStyle = "#1c2030"; let s = 54; do x.font = `700 ${s--}px Anek, sans-serif`; while (x.measureText(name).width > cw - 56); x.textBaseline = "middle"; x.fillText(name, 28, ch / 2 + 4); });
      const g = new T.Group(), geo = new T.PlaneGeometry(1.75, 0.35), a = new T.Mesh(geo, new T.MeshBasicMaterial({ map: front, fog: false, toneMapped: false })), b = new T.Mesh(geo, new T.MeshBasicMaterial({ map: slipBack, fog: false, toneMapped: false })); b.rotation.y = Math.PI; g.add(a, b);
      const t = i % 2 ? 0.25 : 0.75, from = v3(PHONE), to = v3(READER); g.userData = { x: mix(from.x, to.x, 0.5) + (i % 2 ? 0.94 : -0.94) + Math.sin(i * 2.1) * 0.05, y: 1.72 + Math.floor(i / 2) * 0.42 + (i % 2) * 0.1, z: mix(from.z, to.z, t) + 0.75, tilt: (i % 2 ? 1 : -1) * 0.035, i }; g.position.set(g.userData.x, g.userData.y, g.userData.z); g.rotation.z = g.userData.tilt; slips.add(g);
    }); dirty = true;
  }

  // the letter, with ink that only the lamp shows
  const lamp = { value: new T.Vector2(0.3, 0.45) }, reveal = { value: 0 }, blank = page(4, 4, (x) => { x.fillStyle = "#000"; x.fillRect(0, 0, 4, 4); }), letterMat = new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { seen: { value: blank }, unseen: { value: blank }, lamp, reveal, light: { value: 1 } }, vertexShader: "varying vec2 u; void main(){ u = uv; vec3 p = position; p.z += 0.05 * sin(uv.x * 3.1416) + 0.03 * uv.y * uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }",
    fragmentShader: "uniform sampler2D seen, unseen; uniform vec2 lamp; uniform float reveal, light; varying vec2 u; void main(){ vec3 paper = texture2D(seen, u).rgb; float d = distance(u * vec2(1.4, 1.0), lamp * vec2(1.4, 1.0)); float l = max(smoothstep(0.36, 0.10, d), reveal); float k = texture2D(unseen, u).r; vec3 c = paper * light * mix(vec3(1.0), vec3(0.74, 0.60, 1.0), l * 0.85); c = mix(c, vec3(0.42, 0.02, 0.05), k * l); float fold = smoothstep(0.004, 0.0, abs(u.y - 0.5)); c *= 1.0 - fold * 0.12; gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}" });
  const letter = new T.Mesh(new T.PlaneGeometry(2.1, 1.5, 24, 8), letterMat); letter.position.set(BOX[0] - 0.05, 3.0, BOX[2] + 0.45); letter.rotation.set(-0.04, 0.24, -0.03); scene.add(letter);
  function write(parts) {
    const W = 1120, H = 800, lines = parts.map((p) => ({ hidden: !!p.hidden, t: p.t.trim() })).filter((p) => p.t);
    const lay = (x, hidden) => { x.font = "600 62px Anek, sans-serif"; x.textBaseline = "alphabetic"; let y = 170; for (const p of lines) { const words = p.t.split(/\s+/); let l = ""; const put = () => { if (p.hidden === hidden) x.fillText(l, 90, y); y += 82; l = ""; }; for (const w of words) { if (x.measureText(`${l} ${w}`).width > W - 180 && l) put(); l = l ? `${l} ${w}` : w; } if (l) put(); y += 34; } };
    letterMat.uniforms.seen.value = page(W, H, (x) => { x.fillStyle = "#fbf6ea"; x.fillRect(0, 0, W, H); x.strokeStyle = "#d8577d"; x.lineWidth = 6; x.strokeRect(34, 34, W - 68, H - 68); x.fillStyle = "#23263d"; lay(x, false); x.font = "500 48px Anek, sans-serif"; x.fillText("Love, Meena", 90, H - 90); });
    letterMat.uniforms.unseen.value = page(W, H, (x) => { x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.fillStyle = "#fff"; lay(x, true); }); dirty = true;
  }

  // the e-rickshaw where it all began
  const rick = new T.Group(), wheels = []; rick.position.set(-3, 0, 7.1); scene.add(rick);
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); loader.loadAsync("/models/small.glb").then((g) => { const part = (n) => g.scene.getObjectByName(n); rick.add(part("body"), part("body_clear")); const w = part("wheel"); for (const at of WHEELS) { const c = w.clone(); c.position.set(...at); wheels.push(c); rick.add(c); } rick.traverse((m) => { if (m.isMesh) m.castShadow = m.material.name !== "glass"; }); dirty = true; gl.shadowMap.needsUpdate = true; }, () => {});

  // the public charger: a screen that is redrawn, its own code, and a sticker that somebody put over it
  const post = new T.Group(); post.add(charger()); scene.add(post);
  const BAY = CHARGER[0] + 2.55, shown = page(512, 300, () => {}), glass = new T.Mesh(new T.PlaneGeometry(0.62, 0.36), new T.MeshBasicMaterial({ map: shown, toneMapped: false })); glass.position.set(CHARGER[0], 1.72, CHARGER[2] + 0.235); post.add(glass);
  function screen(text) { const x = shown.image.getContext("2d"); x.fillStyle = "#171b2e"; x.fillRect(0, 0, 512, 300); x.fillStyle = "#b9f09c"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 ${text.length > 4 ? 104 : 190}px Anek, sans-serif`; x.fillText(text, 256, 162); shown.needsUpdate = true; dirty = true; } screen("Ready");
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
      const lum = scene.fog.color; document.documentElement.style.setProperty("--air", `#${lum.getHexString()}`); live.dark = live.p;
    }
    cam.position.copy(at).add(v3([live.px * 0.035 * at.distanceTo(to), -live.py * 0.02 * at.distanceTo(to), 0])); cam.lookAt(to);
    const w = canvas.clientWidth, h = canvas.clientHeight; if (wide()) cam.setViewOffset(w, h, -w * side, 0, w, h); else cam.setViewOffset(w, h, 0, h * 0.2, w, h); cam.updateProjectionMatrix();
  }
  function lights() {
    const L = live.lamps; for (const [id, r] of Object.entries(rooms)) { r.mat.emissiveIntensity = L * 1.5 * r.on * (id === "side" ? 0.7 : 1); r.mat.color.set(L > 0.5 ? 0x1d2440 : 0x4e6f8c); }
    tw.lit.forEach((w, i) => far.setColorAt(i, tint.copy(pane).lerp(w[3] > 0.45 ? glow : B.set(0x1d2244), L))); far.instanceColor.needsUpdate = true;
    porch.intensity = L * 9 * live.porch; bulb.material.color.set(0xfff1cf).multiplyScalar(0.35 + 0.65 * L * live.porch); hinge.rotation.y = -live.door * 1.75; hall.visible = live.door > 0.01; inner.intensity = live.door * 9 * L; desk.intensity = L * 5 * Math.max(0, 1 - Math.abs(live.p - LETTER)); letterMat.uniforms.light.value = mix(1, 0.86, L);
  }
  const ray = new T.Raycaster(), tip = new T.Vector2(); let aim = null, seen = 0;
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight, s = `${w}x${h}`; if (s === lastSize) return; lastSize = s; gl.setPixelRatio(Math.min(devicePixelRatio, w > 820 ? 1.75 : 2)); gl.setSize(w, h, false); cam.aspect = w / h; dirty = true; };
  const world = {
    live, names, write, screen, wake: () => { dirty = true; },
    /** p counts chapters: 0 is the first view, 1 the second. */
    go(p) { const q = Math.max(0, Math.min(ORDER.length - 1, p)); if (q !== live.p) { live.p = q; dirty = true; } },
    pointer(x, y) { tip.set(x * 2 - 1, 1 - y * 2); aim = tip; },
    frame(t, dt) {
      size(); if (still && !dirty) return; dirty = false; seen += dt;
      if (!still) { wires.time.value = t; live.px += ((aim?.x ?? 0) - live.px) * Math.min(1, dt * 3); live.py += ((aim?.y ?? 0) - live.py) * Math.min(1, dt * 3); for (const g of slips.children) { const u = g.userData; g.position.y = u.y + Math.sin(t * 0.9 + u.i * 1.7) * 0.025; }
        if (live.p < LETTER - 0.4) {
          // It drives through the street, and stands at the charger while that chapter is open.
          const x = rick.position.x, near = Math.abs(live.p - CHARGE) < 0.6, d = near ? (BAY - x) * Math.min(1, dt * 2.2) : 3.4 * dt; rick.position.x = !near && x > 46 ? -46 : x + d; for (const w of wheels) w.rotation.z -= d / 0.27; } }
      if (still) rick.position.x = Math.abs(live.p - CHARGE) < 0.6 ? BAY : 1; cable.visible = Math.abs(rick.position.x - BAY) < 0.05; post.visible = rick.visible = live.p < LETTER - 0.45; { const k = Math.max(0, 1 - Math.max(0, Math.abs(live.p - LETTER) - 0.25) / 0.4), e = ease(k); letter.visible = k > 0; letter.scale.setScalar(0.05 + 0.95 * e); letter.position.y = mix(BOX[1] + 0.36, 3, e) + (still ? 0 : Math.sin(t * 0.8) * 0.03 * e); } place(); lights();
      if (Math.abs(live.p - LETTER) < 0.6 && reveal.value < 1) { let hit = null; if (aim && matchMedia("(hover: hover)").matches) { ray.setFromCamera(aim, cam); hit = ray.intersectObject(letter)[0]; } if (hit) lamp.value.lerp(hit.uv, 0.25); else if (!still) lamp.value.lerp(tip2.set(0.5 + Math.sin(t * 0.5) * 0.36, 0.5 + Math.sin(t * 0.83) * 0.22), 0.05); }
      gl.render(scene, cam);
    },
    /** Turns a slip over when its name can no longer be read. */
    readable(flags) { slips.children.forEach((g, i) => gsap.to(g.rotation, { y: flags[i] ? 0 : Math.PI, duration: still ? 0 : 0.7, delay: still ? 0 : i * 0.05, ease: "power3.inOut", onUpdate: world.wake, onComplete: world.wake })); },
    reveal(on) { gsap.to(reveal, { value: on ? 1 : 0, duration: still ? 0 : 0.6, ease: "power2.out", onUpdate: world.wake, onComplete: world.wake }); },
    /** The false code comes off the charger and falls, or is stuck on again. */
    peel(off) { const d = still ? 0 : 0.9; if (off) gsap.timeline({ onUpdate: world.wake, onComplete: world.wake }).to(sticker.rotation, { x: -0.9, duration: d * 0.4, ease: "power2.in" }).to(sticker.position, { y: 0.2, z: CHARGER[2] + 0.62, duration: d * 0.6, ease: "power2.in" }).to(sticker.rotation, { x: -1.5, z: 0.5, duration: d * 0.6 }, "<"); else { sticker.rotation.set(0, 0, 0.09); sticker.position.set(CHARGER[0], 1.08, CHARGER[2] + 0.25); world.wake(); } },
    /** An order runs along the wire to a thing. */
    send(id, d = 1.5) { const i = IDS.indexOf(id); if (i < 0) return Promise.resolve(); if (still) return Promise.resolve(); hot[i] = 0.55; return new Promise((r) => gsap.to(hot, { [i]: 1, duration: d, ease: "power1.in", onComplete: () => { hot[i] = -1; r(); } })); },
    /** 1: refused, -1: sealed, 0: an ordinary wire. */
    mark(id, v) { const i = IDS.indexOf(id); if (i >= 0) gsap.to(state, { [i]: v, duration: still ? 0 : 0.4, onUpdate: world.wake, onComplete: world.wake }); },
    room(id, on) { if (rooms[id]) gsap.to(rooms[id], { on: on ? 1 : 0, duration: still ? 0 : 0.5, onUpdate: world.wake, onComplete: world.wake }); },
    door(open) { gsap.to(live, { door: open ? 1 : 0, duration: still ? 0 : open ? 1.5 : 0.7, ease: open ? "power2.inOut" : "power2.in", onUpdate: () => { dirty = true; gl.shadowMap.needsUpdate = true; }, onComplete: world.wake }); },
    /** Where a thing is on the screen, in pixels. */
    spot(id) { const p = v3(ENDS[id]).project(cam); return [((p.x + 1) / 2) * canvas.clientWidth, ((1 - p.y) / 2) * canvas.clientHeight]; },
  };
  const tip2 = new T.Vector2(); return world;
}
