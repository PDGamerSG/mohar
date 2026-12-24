// The charger at the roadside, and the night when somebody brings it a battery that is not his.
import * as T from "three";
import gsap from "gsap";
import { charger, CHARGER, Kit, paint, PAINT, person } from "../house/build.js";

const page = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
const flat = (map, w, h, more = {}) => new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, side: T.DoubleSide, toneMapped: false, ...more }));
/** Soft shade on the ground. The road itself is only printed, so it cannot catch a shadow. */
const pool = (w, d) => { const m = flat(page(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, "rgba(36,16,92,.6)"); g.addColorStop(0.6, "rgba(36,16,92,.3)"); g.addColorStop(1, "rgba(36,16,92,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }), w, d, { transparent: true, depthWrite: false }); m.rotation.x = -Math.PI / 2; m.position.y = 0.02; return m; };
// The squares are only drawn. These codes lead nowhere.
const code = (seed, ink, back, words) => page(300, 360, (x) => { x.fillStyle = back; x.fillRect(0, 0, 300, 360); x.fillStyle = ink; let s = seed; for (let i = 0; i < 17; i++) for (let j = 0; j < 17; j++) { s = (s * 16807) % 2147483647; if (s % 100 < 48) x.fillRect(31 + i * 14, 24 + j * 14, 14, 14); } for (const [a, b] of [[31, 24], [171, 24], [31, 164]]) { x.fillStyle = back; x.fillRect(a, b, 98, 98); x.fillStyle = ink; x.fillRect(a, b, 84, 84); x.fillStyle = back; x.fillRect(a + 13, b + 13, 58, 58); x.fillStyle = ink; x.fillRect(a + 26, b + 26, 32, 32); } x.font = "700 42px Anek, sans-serif"; x.textAlign = "center"; x.fillText(words, 150, 328); });

/** imprint: draws the seal's print, as everywhere else on the note. */
export function makePost({ still, imprint }) {
  const post = new T.Group(), body = charger(); body.position.set(-CHARGER[0], -0.12, -CHARGER[2]); post.add(body, pool(2, 1.5));
  const shown = page(512, 300, () => {}), glass = flat(shown, 0.62, 0.36); glass.position.set(0, 1.6, 0.235); post.add(glass);
  // One screen plays two parts: the charger by day, the swap point at night. Each keeps its own text.
  const says = ["Ready", "Ready"]; let part = 0;
  function redraw() { const text = says[part], x = shown.image.getContext("2d"), bad = text === "STOLEN"; x.fillStyle = bad ? "#b3241d" : "#24105c"; x.fillRect(0, 0, 512, 300); x.fillStyle = bad ? "#ffffff" : "#9dffb8"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 ${text.length > 4 ? 104 : 190}px Anek, sans-serif`; x.fillText(text, 256, 162); shown.needsUpdate = true; } redraw();
  const own = flat(code(11, "#24105c", "#ffffff", "Plug 2"), 0.5, 0.6), sticker = flat(code(97, "#24105c", "#f7b22c", "Pay here"), 0.54, 0.65); own.position.set(0, 0.96, 0.235); const stuck = () => { sticker.rotation.set(0, 0, 0.09); sticker.position.set(0, 0.96, 0.25); }; stuck(); post.add(own, sticker);
  const cable = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[0.46, 1.0, 0.02], [0.72, 0.42, 0.75], [1.15, 0.22, 1.35], [1.62, 0.36, 1.45], [1.86, 0.56, 1.22]].map((p) => new T.Vector3(...p))), 60, 0.026, 10), new T.MeshStandardMaterial({ color: PAINT.dark, roughness: 0.6 })); cable.castShadow = true; post.add(cable);

  // At night: a man with a battery, in one colour and without a face, because nobody knows him.
  const night = new T.Group(), k = new Kit(); person(k, 0x7463c4, [1.62, 0, 0.42], { facing: Math.PI, reach: true }); night.add(k.mesh(paint()));
  const b = new Kit(); b.box(PAINT.marigold, [0.72, 0.44, 0.5], [0.92, 0.06, 0.62], undefined, 0.04).box(PAINT.dark, [0.76, 0.09, 0.54], [0.92, 0.5, 0.62], undefined, 0.03).box(PAINT.dark, [0.05, 0.46, 0.53], [0.56, 0.05, 0.62], undefined, 0.02).box(PAINT.dark, [0.05, 0.46, 0.53], [1.28, 0.05, 0.62], undefined, 0.02).rod(PAINT.dark, 0.035, 0.07, [0.78, 0.59, 0.62]).rod(PAINT.rose, 0.035, 0.07, [1.06, 0.59, 0.62]).bar(PAINT.dark, 0.022, [0.78, 0.64, 0.62], [0.55, 0.78, 0.4]).bar(PAINT.dark, 0.022, [0.55, 0.78, 0.4], [0.46, 1.0, 0.05]); night.add(b.mesh(paint()));
  const seal = flat(page(256, 256, (x) => imprint(x, 128, 128, 116, "#4f2ca3", "मोहर", -0.12)), 0.34, 0.34, { transparent: true }); seal.position.set(0.92, 0.28, 0.875); night.add(seal); const under = pool(2.1, 1.5); under.position.set(1.25, 0.02, 0.5); night.add(under);
  const lamp = new T.PointLight(0xffe3b8, 0, 9, 1.2), siren = new T.PointLight(0xff3a2a, 0, 7, 1.2); lamp.position.set(0.7, 3.1, 2.6); siren.position.set(0.2, 2.6, 1.6); night.add(lamp, siren); post.add(night);

  const on = { alarm: 0 };
  return {
    post,
    /** dark: 0 by day, 1 at night. */
    set(isNight, dark) { night.visible = isNight; cable.visible = !isNight; sticker.visible = !isNight; lamp.intensity = dark * 26; siren.intensity = on.alarm * 30; if (+isNight !== part) { part = +isNight; redraw(); } },
    screen(text, i = 0) { says[i] = text; if (i === part) redraw(); },
    /** The false code comes off the charger and falls, or is stuck on again. */
    peel(off) { gsap.killTweensOf([sticker.position, sticker.rotation]); if (!off) return stuck(); const d = still ? 0 : 0.9; gsap.timeline().to(sticker.rotation, { x: -0.9, duration: d * 0.4, ease: "power2.in" }).to(sticker.position, { y: 0.04, z: 0.62, duration: d * 0.6, ease: "power2.in" }).to(sticker.rotation, { x: -1.55, z: 0.5, duration: d * 0.6 }, "<"); },
    alarm(yes) { gsap.killTweensOf(on); if (!yes || still) on.alarm = yes ? 0.7 : 0; else gsap.fromTo(on, { alarm: 1 }, { alarm: 0.25, duration: 0.55, repeat: 7, yoyo: true, ease: "sine.inOut" }); },
  };
}

/** The other rickshaw: other paint, and a plain grey battery without our seal. */
export function otherRide(root) {
  const painted = [], OTHER = { rose: 0x3f7f9d, violet: 0x55607a };
  root.traverse((m) => { const c = m.isMesh && OTHER[m.material.name]; if (c) { const b = m.material.clone(); b.color.set(c); painted.push([m, m.material, b]); } });
  const k = new Kit(); k.box(0x7d8594, [0.72, 0.5, 1.12], [-0.29, 0.33, 0], undefined, 0.03).box(0x5f6777, [0.74, 0.06, 1.14], [-0.29, 0.79, 0], undefined, 0.02).box(PAINT.trim, [0.4, 0.2, 0.02], [-0.29, 0.48, 0.565], undefined, 0.01); const cover = k.mesh(paint()); cover.visible = false;
  return { cover, set(yes) { cover.visible = yes; for (const [m, a, b] of painted) m.material = yes ? b : a; } };
}
