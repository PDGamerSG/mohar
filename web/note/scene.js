// The note itself: one continuous picture. The scroll position chooses the view, and the story's actions move what is in it.
import * as T from "three";
import gsap from "gsap";
import { objectVertex, objectFragment, sheetFragment, printVertex, printFragment } from "./shaders.js";
import * as M from "./models.js";
import { engrave, many, models, surroundings } from "./real.js";
import { makePost, otherRide } from "./post.js";
import { makeWires } from "./wires.js";

const rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255], V = (a) => new T.Vector3(...a);
const VIOLET = rgb(0x24105c), SEAL = rgb(0x4f2ca3), GREEN = rgb(0x0c7355), PALE = rgb(0xd9ccff);
/** One view per chapter. Everything between two chapters is a blend of the two, so each value here must be a number or a list of numbers. */
const base = { paper0: rgb(0xd8cff5), paper1: rgb(0xf3d5e4), paper2: rgb(0xfbdc9d), ink: VIOLET, ros: rgb(0x7c5fd6), rosA: 0.8, rosR: 0.62, wave: 0.55, street: 1, letters: 0, order: 0, seal: 0, sheet: 0, neg: 0, uv: 0, fov: 26, at: [0, 0], quiet: [0.2, 0.42, 0.24, 0.9], frame: 1, fade: [0.3, 0.56, -1, -0.9], city: 0.8, post: -26, gone: 0, tall: [0, 0] }; // tall: on a phone, how far the picture moves to the right, and how much wider it gets
export const VIEWS = {
  hero: { ...base, cam: [1.7, 1.35, 12.9], look: [0.05, 1.6, 0], letters: 1, at: [0, 0.24], rosA: 0.75, rosR: 0.72, quiet: [0.5, 0.08, 0.3, 0.9], fade: [-1, -0.9, 0.2, 0.33], city: 0.42 },
  charge: { ...base, cam: [-3.0, 1.75, 10.6], look: [-0.7, 1.05, 0], at: [0.42, -0.02], post: -2.3, tall: [0.16, 0.42], fade: [0.36, 0.45, -1, -0.9], paper0: rgb(0xd3e6fb), paper1: rgb(0xd9efe6), paper2: rgb(0xfbe6b0), ros: rgb(0x2b8fb0), rosR: 0.56 },
  attack: { ...base, cam: [-5.4, 1.9, 7.9], look: [0, 0.98, 0], at: [0.4, -0.02], fade: [0.37, 0.58, -1, -0.9], paper0: rgb(0xf9cfc0), paper1: rgb(0xf6d6e6), paper2: rgb(0xd4cdf6), ros: rgb(0xd9607e), rosR: 0.5 },
  seal: { ...base, cam: [0.4, 11.4, 10.6], look: [0, 11.1, 0], at: [0.4, 0], street: 0, order: 1, seal: 1, fade: [-1, -0.9, -1, -0.9], paper0: rgb(0xc4ead7), paper1: rgb(0xdfe6fb), paper2: rgb(0xd9cdf7), ros: rgb(0x2b9c7c), rosR: 0.6, rosA: 0.85, wave: 0.35 },
  wait: { ...base, cam: [4.5, 0.95, 6.1], look: [0.05, 0.95, 0], at: [0.4, -0.04], fade: [0.38, 0.58, -1, -0.9], paper0: rgb(0xfde3a2), paper1: rgb(0xfbd3b9), paper2: rgb(0xe3c9f1), ros: rgb(0xe08a2c), rosR: 0.5, fov: 28 },
  pay: { ...base, cam: [-2.5, 1.2, 7.2], look: [0, 0.95, 0], at: [0.4, -0.04], fade: [0.37, 0.56, -1, -0.9], paper0: rgb(0xcfe4fb), paper1: rgb(0xd8d2f8), paper2: rgb(0xfad7e2), ros: rgb(0x5a77d8), rosR: 0.55, fov: 25 },
  swap: { ...base, cam: [-0.5, 1.75, 8.4], look: [0.1, 1.12, 0], at: [0.4, -0.02], post: -0.6, gone: 22, fade: [0.36, 0.46, -1, -0.9], ros: rgb(0x5a77d8), rosR: 0.55, city: 0.7 },
  proof: { ...base, cam: [-1.9, 3.4, 9], look: [-0.3, 3.2, 0], street: 0, uv: 1, at: [0.3, 0], rosR: 0.66, ink: PALE, frame: 1 },
  sheet: { ...base, cam: [8, 25, 21], look: [0, 0, 0.6], at: [0.42, 0.0], street: 0, sheet: 1, fade: [-1, -0.9, -1, -0.9], paper0: rgb(0xd8cff5), paper1: rgb(0xd3ebe4), paper2: rgb(0xfbe4b4), rosA: 0, wave: 0.6, fov: 34 },
  end: { ...base, cam: [7, 30, 20], look: [0, 0, 0.4], at: [0, 0], street: 0, fade: [-1, -0.9, -1, -0.9], sheet: 0, rosA: 0, wave: 0.7, fov: 34, quiet: [0.5, 0.5, 0.5, 0.6] },
};
const ORDER = Object.keys(VIEWS), smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => (Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * t) : a + (b - a) * t);

export function createNote(canvas, { still }) {
  const gl = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false }); gl.autoClear = false;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, 0.1, 200), light = V([0.42, 0.72, 0.62]).normalize();
  const shared = { uPeriod: { value: 5 }, uNeg: { value: 0 }, uLight: { value: light }, uFar: { value: 34 }, uShade: { value: 0 } };
  const live = { power: 1, colour: 1, speed: 1, night: 0, bob: 1, seed: [0.31, 0.62, 0.47, 0.2], intro: still ? 1 : 0, drive: still ? 0 : -9, press: 0, lamp: [0.3, 0], lampR: 0.24, lit: 0, waveHit: -1 };
  const inked = (o = {}, defines) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: objectVertex, fragmentShader: objectFragment, side: T.DoubleSide, defines: defines ?? {}, uniforms: { ...shared, uInk: { value: 1 }, uColour: { value: 1 }, uPower: { value: 1 }, ...o } });
  const sheetMat = (map, letters = 0) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: objectVertex, fragmentShader: sheetFragment, side: T.DoubleSide, uniforms: { ...shared, uMap: { value: map }, uInk: { value: 1 }, uLetters: { value: letters } } });
  const add = (geo, mat, parent = scene) => { const m = new T.Mesh(geo, mat); m.frustumCulled = false; parent.add(m); return m; };

  // ---- street ----
  const street = new T.Group(), rick = new T.Group(), city = inked(), far = inked(), rickMat = inked(); scene.add(street); street.add(rick);
  const wheels = [];
  add(M.road(), city, street); const marks = add(M.markings(), city, street);
  const passing = []; const pass = (geo, x, z, span, rate = 1, s = 1, ry = 0) => { const m = add(geo, far, street); m.position.set(x, 0, z); m.scale.setScalar(s); m.rotation.y = ry; passing.push({ m, x, span, rate }); };
  const houseA = M.houses(11), houseB = M.houses(77), houseC = M.houses(405), treeG = M.tree(), postG = M.lampPost();
  [houseA, houseB, houseC, houseA, houseB].forEach((g, i) => pass(g, -28 + i * 14, -11.5, 70, 0.8)); pass(M.mosque(), -13, -25, 78, 0.42, 1.55); pass(M.gate(), 17, -26, 78, 0.42, 1.5);
  for (let i = 0; i < 5; i++) pass(treeG, -30 + i * 14 + (i % 2) * 3, -6.6, 70, 1, 0.8 + (i % 3) * 0.14, i); for (let i = 0; i < 6; i++) pass(postG, -30 + i * 12, -4.6, 72, 1);
  const shade = new T.CanvasTexture(paint(256, 128, (c) => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, "rgba(36,16,92,.62)"); g.addColorStop(0.6, "rgba(36,16,92,.34)"); g.addColorStop(1, "rgba(36,16,92,0)"); c.scale(2, 1); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }));
  const flat = (w, h) => { const g = M.solid(new T.PlaneGeometry(w, h), { tint: 0xffffff }); return g; };

  // ---- the real things, lit like a small studio ----
  const real = new T.Scene(), sun = new T.DirectionalLight(0xfff1dc, 2.6), sky = new T.HemisphereLight(0xe6deff, 0x8d7fc0, 0.5); real.environment = surroundings(gl); real.environmentIntensity = 0.85; real.add(sun, sun.target, sky);
  gl.shadowMap.enabled = true; gl.shadowMap.autoUpdate = false; gl.shadowMap.type = T.PCFShadowMap; sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; const reach = (r) => { const c = sun.shadow.camera; if (c.right !== r) { c.left = c.bottom = -r; c.right = c.top = r; c.near = 0.5; c.far = 40; c.updateProjectionMatrix(); } };
  const station = makePost({ still, imprint }), SWAP = Object.keys(VIEWS).indexOf("swap"); real.add(station.post); const wires = makeWires({ still }); real.add(wires.group); let loaded = false, other = null, isOther = false;
  const solid = new T.Group(), rolling = [], lamps = []; real.add(solid); let sign = null, copies = null; const beam = new T.Mesh(new T.ConeGeometry(0.95, 4.6, 40, 1, true).translate(0, -2.3, 0).rotateZ(1.42), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { k: { value: 0 } }, vertexShader: "varying float d; void main(){ d = length(position) / 4.7; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "uniform float k; varying float d; void main(){ float a = k * 0.34 * pow(max(1.0 - d, 0.0), 1.6); gl_FragColor = vec4(vec3(1.0, 0.86, 0.5) * 1.6, a); }" })); beam.position.set(1.42, 0.755, 0); solid.add(beam);

  // ---- the name, behind the vehicle ----
  const letterTex = new T.CanvasTexture(paint(2048, 1024, (c) => { c.fillStyle = "#000"; c.fillRect(0, 0, 2048, 1024); c.font = '780px "Rozha One"'; c.textAlign = "center"; c.globalCompositeOperation = "lighter"; for (let i = 26; i > 0; i--) { c.fillStyle = "#0f0"; c.fillText("मोहर", 1024 + i, 800 + i * 0.8); } c.fillStyle = "#f00"; c.fillText("मोहर", 1024, 800); }));
  letterTex.anisotropy = 8; letterTex.generateMipmaps = true; const letterMat = sheetMat(letterTex, 1), letters = add(M.solid(new T.PlaneGeometry(9.8, 4.9), { tint: 0x8f6cf0 }), letterMat); letters.position.set(-0.15, 3.02, -3.3); letters.removeFromParent();

  // ---- a loose slip: an order with no seal ----
  const slips = new T.Group(); real.add(slips); const slipCanvas = paint(512, 320, () => {}), slipTex = new T.CanvasTexture(slipCanvas), slipMat = new T.MeshStandardMaterial({ map: slipTex, transparent: true, side: T.DoubleSide, roughness: 0.9, envMapIntensity: 0.7 }), slipInk = { get value() { return slipMat.opacity; }, set value(v) { slipMat.opacity = v; } }; slipTex.colorSpace = T.SRGBColorSpace; slips.visible = false;
  const halves = [0, 1].map((k) => { const g = flat(0.6, 0.75), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) / 2 + k / 2); const m = add(g, slipMat, slips); m.position.x = (k - 0.5) * 0.6; return m; });
  function writeSlip(text) { const c = slipCanvas.getContext("2d"); c.clearRect(0, 0, 512, 320); c.fillStyle = "#fffdf6"; c.beginPath(); c.moveTo(6, 6); c.lineTo(506, 6); c.lineTo(506, 314); c.lineTo(6, 314); c.closePath(); c.fill(); c.strokeStyle = "#24105c"; c.lineWidth = 7; c.stroke(); c.fillStyle = "#c42a22"; c.font = '92px "Rozha One"'; c.textAlign = "center"; const w = text.split(" "); w.forEach((x, i) => c.fillText(x, 256, 190 + (i - (w.length - 1) / 2) * 96)); slipTex.needsUpdate = true; }

  // ---- the order and the two hand seals ----
  const orderGroup = new T.Group(); real.add(orderGroup); orderGroup.position.set(0, 11, 0); orderGroup.rotation.set(-0.34, -0.3, 0.05);
  const W = 1400, H = 1000, orderCanvas = paint(W, H, () => {}), orderTex = new T.CanvasTexture(orderCanvas); orderTex.anisotropy = 8; orderTex.colorSpace = T.SRGBColorSpace; const orderMat = new T.MeshStandardMaterial({ map: orderTex, roughness: 0.92, side: T.DoubleSide, envMapIntensity: 0.75 }); { const g = new T.PlaneGeometry(4.06, 2.9, 48, 32), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 2.03, y = p.getY(i) / 1.45; p.setZ(i, 0.05 * Math.sin(x * 2.2 + 0.4) * Math.sin(y * 1.7) + 0.2 * Math.max(0, x * 0.6 + y * 0.7 - 0.78) ** 1.6 * 2.2); } g.computeVertexNormals(); add(g, orderMat, orderGroup).receiveShadow = true; }
  const SPOTS = [[-0.98, -0.72], [1.02, -0.72]], hands = [0x4a2399, 0x0a6b4e].map((t, i) => { const g = new T.Group(); g.scale.setScalar(0.66); orderGroup.add(g); return { g, tint: t, on: i === 0 ? 1 : 0, down: 0, spot: SPOTS[i] }; });
  let prints = [0, 0], orderText = { plate: "DL-ER-0412", when: "" };
  function drawOrder() {
    const c = orderCanvas.getContext("2d"); c.clearRect(0, 0, W, H); c.fillStyle = "#fbf7ec"; c.fillRect(0, 0, W, H); c.strokeStyle = "#4f2ca3"; c.lineWidth = 2;
    for (const [y0, x0, len, up] of [[44, 44, W - 88, 0], [H - 44, 44, W - 88, 0], [44, 44, H - 88, 1], [44, W - 44, H - 88, 1]]) for (let k = 0; k < 6; k++) { c.beginPath(); for (let i = 0; i <= len; i += 4) { const o = Math.sin((i / len) * Math.PI * 2 * Math.round(len / 60) + (k * Math.PI) / 3) * 16, x = up ? x0 + o : x0 + i, y = up ? y0 + i : y0 + o; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
    c.fillStyle = "#24105c"; c.textAlign = "left"; c.font = '150px "Rozha One"'; c.fillText("Stop", 118, 262); c.font = '500 46px Anek, sans-serif'; c.fillText(`Battery ${orderText.plate}`, 122, 344); c.fillText(orderText.when || "Not before 48 hours from now", 122, 408); c.fillStyle = "#6a5f92"; c.font = "500 34px Anek, sans-serif";
    [["Lender", 0], ["Guardian", 1]].forEach(([t, i]) => { const x = W / 2 + (SPOTS[i][0] / 4.06) * W, y = H / 2 - (SPOTS[i][1] / 2.9) * H; c.textAlign = "center"; if (!prints[i]) { c.setLineDash([10, 12]); c.strokeStyle = "#a79bcf"; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 150, 0, 7); c.stroke(); c.setLineDash([]); c.fillText(t, x, y + 12); } else imprint(c, x, y, 178, i ? "#0c7355" : "#4f2ca3", i ? "Guardian" : "मोहर", i ? 0.16 : -0.2, prints[i]); }); orderTex.needsUpdate = true;
  }

  // ---- the uncut sheet of 24 ----
  const sheet = new T.Group(), fleetMat = inked({}, { FLEET: "" }); scene.add(sheet); const mark = new T.InstancedBufferAttribute(new Float32Array(24), 1), COL = 4, dx = 3.5, dz = 2.7;
  const fleet = [M.tile(3.32, 2.52)].map((g) => { g.setAttribute("aMark", mark); const m = new T.InstancedMesh(g, fleetMat, 24); m.frustumCulled = false; sheet.add(m); return m; })[0];
  const slots = Array.from({ length: 24 }, (_, i) => ({ x: ((i % COL) - 1.5) * dx, z: (Math.floor(i / COL) - 2.5) * dz, i })), mat4 = new T.Matrix4(), quat = new T.Quaternion(), eul = new T.Euler();
  const fleetPose = (t) => { for (const s of slots) { const d = live.waveHit < 0 ? 9 : live.waveHit * 1.5 - (s.i % COL) * 0.13 - Math.floor(s.i / COL) * 0.07, k = d > 0 && d < 0.6 ? Math.sin((d / 0.6) * Math.PI) : 0; eul.set(k * 0.16, 0, k * 0.1 * Math.sin(d * 40)); mat4.compose(V([s.x, k * 0.55 + (still ? 0 : Math.sin(t * 0.8 + s.i) * 0.015), s.z]), quat.setFromEuler(eul), V([1, 1, 1])); copies?.set(s.i, mat4); mat4.makeTranslation(s.x, 0, s.z); fleet.setMatrixAt(s.i, mat4); } copies?.done(); fleet.instanceMatrix.needsUpdate = true; };

  // ---- printing ----
  const rt = new T.WebGLRenderTarget(4, 4, { count: 2, samples: 4, type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  const lit = new T.WebGLRenderTarget(4, 4, { samples: 4, type: T.HalfFloatType });
  const u = Object.fromEntries(Object.entries({ uA: rt.textures[0], uB: rt.textures[1], uC: lit.texture, uReal: 0, uGlow: 0, uRes: new T.Vector2(), uCentre: new T.Vector2(), uLamp: new T.Vector2(), uPoint: new T.Vector2(9, 9), uPaper0: V([1, 1, 1]), uPaper1: V([1, 1, 1]), uPaper2: V([1, 1, 1]), uInkCol: V([0, 0, 0]), uRosCol: V([0, 0, 0]), uTime: 0, uDpr: 1, uRos: 0, uRosR: 0.6, uNeg: 0, uUv: 0, uWave: 0, uLampR: 0.24, uFrame: 1, uSeed: new T.Vector4(0.31, 0.62, 0.47, 0.2), uQuiet: new T.Vector4(), uFade: new T.Vector4() }).map(([k, value]) => [k, { value }]));
  const print = new T.Scene(), eye = new T.Camera(); { const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: printVertex, fragmentShader: printFragment, uniforms: u, depthTest: false, depthWrite: false })); m.frustumCulled = false; print.add(m); }

  let dpr = 1, w = 1, h = 1, narrow = false, limit = 2;
  function size() { w = canvas.clientWidth || innerWidth; h = canvas.clientHeight || innerHeight; narrow = w / h < 0.95; dpr = Math.min(devicePixelRatio || 1, limit); gl.setPixelRatio(dpr); gl.setSize(w, h, false); rt.setSize(Math.round(w * dpr), Math.round(h * dpr)); lit.setSize(rt.width, rt.height); u.uRes.value.set(rt.width, rt.height); u.uDpr.value = dpr; shared.uPeriod.value = 4.4 * dpr; cam.aspect = w / h; }
  size(); drawOrder();

  const lean = innerWidth < 820 || !!navigator.connection?.saveData, stock = models(lean); let asked = false;
  let tick = 0, along = 0, where = 0, travelled = 0, slow = 0, frames = 0; const point = { x: 9, y: 9, tx: 9, ty: 9 };
  function view(p) { const i = Math.min(ORDER.length - 1, Math.floor(p)), a = VIEWS[ORDER[i]], b = VIEWS[ORDER[Math.min(ORDER.length - 1, i + 1)]], t = p - i, o = {}; for (const k in a) o[k] = mix(a[k], b[k], t);
    // Groups change over in the middle of a move: the old ink fades out before the new ink comes in.
    for (const k of ["street", "order", "seal", "sheet", "letters"]) o[k] = a[k] === b[k] ? a[k] : a[k] > b[k] ? mix(a[k], b[k], smooth(0, 0.46, t)) : mix(a[k], b[k], smooth(0.52, 1, t)); return o; }
  function frame(time, dt) {
    if (loaded && !asked && along > 0.3) { asked = true; more().catch((e) => { asked = false; console.error("The seal and the fleet did not load.", e); }); }
    where += (along - where) * (still ? 1 : 1 - Math.exp(-dt * 7)); const v = view(where), intro = live.intro, speed = still ? 0 : live.speed;
    travelled += speed * dt * 4.2; const night = Math.min(1, live.night) * v.street;
    cam.fov = v.fov * (narrow ? 1.9 + 0.25 * v.sheet + 0.12 * v.order + v.tall[1] : Math.max(1, 1.5 / cam.aspect)); cam.position.set(...v.cam); cam.lookAt(...v.look); cam.updateProjectionMatrix();
    const sx = narrow ? v.tall[0] : v.at[0], sy = narrow ? 0.46 - 0.11 * v.letters : v.at[1]; cam.projectionMatrix.elements[8] = -sx; cam.projectionMatrix.elements[9] = -sy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    shared.uNeg.value = night; city.uniforms.uInk.value = v.street * smooth(0.1, 0.9, intro); city.uniforms.uPower.value = 1; city.uniforms.uColour.value = 0.9;
    rickMat.uniforms.uInk.value = v.street; rickMat.uniforms.uPower.value = live.power; rickMat.uniforms.uColour.value = live.colour; street.visible = v.street > 0.004; far.uniforms.uInk.value = v.street * v.city * smooth(0.1, 0.9, intro); far.uniforms.uColour.value = 0.95; shared.uShade.value = live.drive + v.gone;
    const rx = live.drive + v.gone; rick.position.set(rx, still ? 0 : Math.sin(time * 21) * 0.006 * live.speed + Math.sin(time * 5.3) * 0.006 * live.speed, 0); for (const x of wheels) x.rotation.z = -(travelled + live.drive) / 0.29;
    marks.position.x = -(travelled % 4); for (const p of passing) { const q = p.x - travelled * p.rate, s = p.span; p.m.position.x = ((((q + s / 2) % s) + s) % s) - s / 2; }
    
    solid.visible = v.street > 0.004; solid.position.copy(rick.position); for (const x of lamps) x.emissiveIntensity = live.power * (0.35 + 2.4 * night); beam.material.uniforms.k.value = night * live.power; beam.visible = night > 0.01;
    station.post.visible = v.street > 0.004 && v.post > -14; station.post.position.set(v.post, 0, -0.9); station.set(where > SWAP - 1.2, night); wires.set(time, rx, loaded ? v.letters * v.street : 0);
    if (sign) { sign.visible = v.letters > 0.02; sign.position.y = (1 - smooth(0, 1, v.letters)) * -6 - (1 - smooth(0.25, 1, intro)) * 6; }
    orderGroup.visible = v.order > 0.004; const sway = still ? 0 : Math.sin(time * 0.7) * 0.015; orderGroup.rotation.z = 0.05 + sway;
    for (const x of hands) { x.g.visible = v.seal > 0.004 && x.on > 0.02; const k = x.down, turn = smooth(0, 0.62, k), go = smooth(0.45, 1, k), away = (1 - x.on) * 2.4; x.g.scale.setScalar(0.66); x.g.position.set(x.spot[0] + (1 - go) * 0.06, x.spot[1] - (1 - go) * 0.5 - away, 0.045 + (1 - go) * (1.35 + (still ? 0 : Math.sin(time * 1.3) * 0.05)) + away * 0.5); x.g.rotation.set(-0.95 + turn * (Math.PI / 2 + 0.95), 0, (1 - turn) * (0.22 + (still ? 0 : Math.sin(time * 0.9) * 0.08))); }
    sheet.visible = v.sheet > 0.004; if (copies) copies.group.visible = sheet.visible; fleetMat.uniforms.uInk.value = v.sheet; if (sheet.visible) fleetPose(time);
    u.uTime.value = still ? 0 : time; u.uNeg.value = night; u.uUv.value = v.uv; u.uRos.value = v.rosA * smooth(0, 0.7, intro) * (1 - night * 0.5); u.uRosR.value = v.rosR * (narrow ? 0.62 : 1) * (0.86 + 0.14 * smooth(0, 1, intro)); u.uWave.value = v.wave; u.uFrame.value = v.frame; u.uCentre.value.set(sx, narrow ? sy + 0.1 : sy + 0.08);
    const dark = [0.105, 0.06, 0.3]; ["paper0", "paper1", "paper2"].forEach((k, i) => u[`uPaper${i}`].value.set(...mix(v[k], dark.map((x, j) => x + [0, 0.02, 0.05][i] * (j + 1)), night))); u.uInkCol.value.set(...mix(v.ink, PALE, night)); u.uRosCol.value.set(...mix(v.ros, [0.45, 0.36, 0.85], night));
    u.uSeed.value.set(...live.seed); narrow ? u.uQuiet.value.set(0.5, 0.26, 0.16, 0.95) : u.uQuiet.value.set(...v.quiet); narrow ? u.uFade.value.set(-1, -0.9, 0.54 - 0.04 * v.letters, 0.62 - 0.02 * v.letters) : u.uFade.value.set(...v.fade); u.uLamp.value.set(...live.lamp); u.uLampR.value = live.lampR + live.lit * 1.6;
    point.x += (point.tx - point.x) * 0.12; point.y += (point.ty - point.y) * 0.12; u.uPoint.value.set(point.x, point.y);
    
    // the light follows whatever is in view, and dims at night
    const day = 1 - night * 0.84, up = v.order > 0.004 ? 11 : 0; sun.intensity = 2.6 * day; sky.intensity = 0.5 * day; real.environmentIntensity = 0.85 * (1 - night * 0.72); sun.position.set(4.2 + (up ? -7.5 : 0), 7.2 + up, 6.2 + (up ? 2 : 0)); sun.target.position.set(0, up, 0); reach(v.sheet > 0.004 ? 14 : up ? 3.4 : v.letters > 0.02 ? 6 : station.post.visible ? 4.6 : 2.6);
    u.uReal.value = Math.max(v.street * live.power, v.order, v.sheet); const any = u.uReal.value > 0.003; if (any) { gl.shadowMap.needsUpdate = v.order > 0.004 || v.sheet > 0.004 || intro < 1 || Math.abs(where - along) > 0.001 || tick++ % 12 === 0; gl.setRenderTarget(lit); gl.setClearColor(0x000000, 0); gl.clear(); gl.render(real, cam); }
    gl.setRenderTarget(rt); gl.setClearColor(0x000000, 0); gl.clear(); gl.render(scene, cam); gl.setRenderTarget(null); gl.render(print, eye);
    // If the device cannot keep up, print at a lower resolution instead of stuttering.
    if (dt > 0 && dt < 0.09 && ++frames > 90) { slow = slow * 0.97 + dt * 0.03; if (slow > 0.021 && limit > 1.1) { limit = Math.max(1.1, limit - 0.3); slow = 0; frames = 0; size(); } }
  }

  // ---- what the story can ask for ----
  const to = (o, vars) => new Promise((r) => { if (still) { const { duration, ease, delay, repeat, yoyo, ...end } = vars; Object.assign(o, end); r(); } else gsap.to(o, { ...vars, onComplete: r }); });
  /** Brings in the Blender models. The page is already readable while they load. */
  async function load() {
    const m = await stock.first(), ink = { body: engrave(m.rick.body), wheel: engrave(m.rick.wheel) }; if (lean) copies = many(m.rick, 24, 0.86); // before the vehicle stands in the street
    add(ink.body, rickMat, rick); solid.add(m.rick.body, m.rick.glass);
    for (const p of M.WHEELS) { const a = add(ink.wheel, rickMat, rick), b = m.rick.wheel.clone(); a.position.set(...p); const g = new T.Group(); g.add(b); g.position.set(...p); solid.add(g); wheels.push(a, g); }
    m.rick.body.traverse((x) => { if (x.material?.userData.lamp) lamps.push(x.material); });
    other = otherRide(m.rick.body); solid.add(other.cover); other.set(isOther); sign = m.sign; sign.position.set(-0.1, 0, -3.6); sign.scale.setScalar(0.98); real.add(sign);
    if (copies) { copies.group.visible = false; real.add(copies.group); } gl.compile(real, cam); loaded = true;
  }
  /** The hand seals and the fleet stand three chapters further down, so they load once somebody starts to scroll. */
  async function more() {
    const m = await stock.later(); for (const x of hands) { const s = m.seal.clone(); s.traverse((k) => { if (k.isMesh && k.material.name === "wood") { k.material = k.material.clone(); k.material.color.set(x.tint); } }); x.g.add(s); }
    if (m.small) { copies = many(m.small, 24, 0.86); real.add(copies.group); } gl.compile(real, cam);
  }
  return {
    load, frame, size, drawOrder, goTo: (p) => (along = p), jump: (p) => (along = where = p), get at() { return where; }, live, VIEWS,
    pointer(x, y) { point.tx = (x - 0.5) * cam.aspect; point.ty = 0.5 - y; if (point.x > 5) { point.x = point.tx; point.y = point.ty; } live.lamp = [x * 2 - 1, 1 - y * 2]; },
    intro: () => { if (still) return; gsap.to(live, { intro: 1, duration: 2.4, ease: "power2.inOut" }); gsap.to(live, { drive: 0, duration: 3.4, delay: 0.4, ease: "power2.out" }); },
    /** Skips the entrance, for somebody who arrives in the middle of the page. */
    here() { gsap.killTweensOf(live, "intro,drive"); live.intro = 1; live.drive = 0; },
    pose({ power, moving, night = 0 }) { gsap.killTweensOf(live, "power,colour,speed,night"); const d = still ? 0 : 0.5; gsap.to(live, { power: +power, colour: power ? 1 : 0.16, speed: +moving, night, duration: d }); },
    async cut() { await to(live, { power: 0, colour: 0.16, duration: 0.25, ease: "steps(3)" }); await to(live, { speed: 0, duration: 1.1, ease: "power3.out" }); },
    async revive() { await to(live, { power: 1, colour: 1, duration: 0.7, ease: "power2.out" }); to(live, { speed: 1, duration: 1.6, ease: "power2.in" }); },
    screen: station.screen, peel: station.peel, alarm: station.alarm,
    /** One rickshaw leaves, and the other one comes: the blue one with an ordinary battery, or ours. */
    async ride(ordinary) {
      if (ordinary === isOther) return; isOther = ordinary; gsap.killTweensOf(live, "drive"); if (still || live.intro < 1) { other?.set(isOther); return; }
      await to(live, { drive: live.speed > 0.3 ? 9 : -9, duration: 0.6, ease: "power2.in" }); other?.set(isOther); live.drive = -9; await to(live, { drive: 0, duration: 1.1, ease: "power3.out" });
    },
    brake: () => to(live, { speed: 0, duration: 1.5, ease: "power2.out" }),
    /** Days pass: the ink turns to light on dark paper and back again. */
    async nights(n) { if (still) return; await to(live, { night: 1, duration: 0.65, ease: "sine.inOut", repeat: n * 2 - 1, yoyo: true }); live.night = 0; },
    /** A slip flies to the battery. If it is refused it tears in two. */
    async slip(text, from, accepted) {
      writeSlip(text); const a = from ?? [-3.4, 2.1, 2.6], b = [-0.44, 0.66, 0.78]; slips.position.set(...a); slips.rotation.set(0, -0.5, -0.12); slips.scale.setScalar(1); halves.forEach((m, k) => { m.position.set((k - 0.5) * 0.6, 0, 0); m.rotation.set(0, 0, 0); }); slips.visible = true;
      if (still) return; gsap.to(slipInk, { value: 1, duration: 0.25 }); await to(slips.position, { x: b[0], z: b[2], duration: 0.95, ease: "power2.in" , y: b[1] });
      if (accepted) { gsap.to(slipInk, { value: 0, duration: 0.35 }); await to(slips.scale, { x: 0.1, y: 0.1, z: 0.1, duration: 0.35, ease: "power2.in" }); }
      else { gsap.to(slips.position, { x: b[0] - 0.5, y: 1.25, z: 1.5, duration: 0.5, ease: "power3.out" }); halves.forEach((m, k) => { const q = k ? 1 : -1; gsap.to(m.position, { x: q * 0.72, y: 0.1, duration: 0.5, ease: "power3.out" }); gsap.to(m.rotation, { z: -q * 0.5, y: q * 0.6, duration: 0.6, ease: "power2.out" }); gsap.to(m.position, { y: -1.9, duration: 0.8, delay: 0.55, ease: "power2.in" }); }); await to(slipInk, { value: 0, duration: 0.35, delay: 1.0 }); }
      slips.visible = false;
    },
    hold: (k) => (hands[0].down = k * 0.86),
    async stamp(i) { const x = hands[i]; if (i) { x.on = 0; x.down = 0; await to(x, { on: 1, duration: 0.45 }); } await to(x, { down: 1, duration: 0.14, ease: "power3.in" }); prints[i] = 1; drawOrder(); await to(orderGroup.position, { z: -0.12, duration: 0.07, repeat: 1, yoyo: true }); orderGroup.position.z = 0; await to(x, { down: 1, duration: 0.18 }); to(x, { down: -0.5, on: 0, duration: 0.75, ease: "power2.inOut" }); await to({ x: 0 }, { x: 1, duration: 0.5 }); },
    order({ when, sealed }) { orderText.when = when ?? orderText.when; if (sealed !== undefined) { prints = sealed ? [1, 1] : [0, 0]; hands[0].on = sealed ? 0 : 1; hands[0].down = 0; hands[1].on = 0; } drawOrder(); },
    seed(bytes) { gsap.to(live.seed, { ...[0, 1, 2, 3].map((i) => bytes[i] / 256), duration: still ? 0 : 0.01 }); },
    async sweep() { live.waveHit = 0; await to(live, { waveHit: 1.3, duration: 2, ease: "none" }); live.waveHit = -1; },
    marks(planned) { for (let i = 0; i < 24; i++) mark.setX(i, planned === null ? 0 : planned.has(i) ? 2 : 1); mark.needsUpdate = true; },
    fullLamp: (on) => gsap.to(live, { lit: on ? 1 : 0, duration: still ? 0 : 1.4, ease: "power2.inOut" }),
  };
}
export function paint(w, h, f) { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d")); return c; }
/** The print a hand seal leaves: two rings, a laced band and a word, with the small gaps real ink has. */
export function imprint(c, x, y, r, colour, word, turn = 0, strength = 1) {
  const p = paint(r * 2 + 8, r * 2 + 8, (k) => {
    k.translate(r + 4, r + 4); k.strokeStyle = k.fillStyle = colour; k.lineWidth = r * 0.045; for (const q of [0.96, 0.68]) { k.beginPath(); k.arc(0, 0, r * q, 0, 7); k.stroke(); } k.lineWidth = r * 0.013;
    for (let j = 0; j < 6; j++) { k.beginPath(); for (let a = 0; a <= 360; a += 1) { const t = (a * Math.PI) / 180, q = r * (0.82 + 0.095 * Math.sin(t * 18 + (j * Math.PI) / 3)); a ? k.lineTo(Math.cos(t) * q, Math.sin(t) * q) : k.moveTo(q, 0); } k.stroke(); }
    k.textAlign = "center"; k.textBaseline = "alphabetic"; let s = r * 0.62; k.font = `${s}px "Rozha One"`; const m = k.measureText(word).width; if (m > r * 1.16) { s *= (r * 1.16) / m; k.font = `${s}px "Rozha One"`; } k.fillText(word, 0, s * (word === "मोहर" ? 0.24 : 0.3));
    k.globalCompositeOperation = "destination-out"; for (let i = 0; i < r * 5; i++) { k.globalAlpha = Math.random() * 0.5; k.beginPath(); k.arc((Math.random() - 0.5) * r * 2, (Math.random() - 0.5) * r * 2, Math.random() * r * 0.013, 0, 7); k.fill(); }
  });
  c.save(); c.translate(x, y); c.rotate(turn); c.globalAlpha = 0.92 * strength; c.drawImage(p, -r - 4, -r - 4); c.restore();
}
