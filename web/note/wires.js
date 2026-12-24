// Everybody who reaches for the battery: the charger, a stranger, the lender, a thief and a seller, one wire each.
// None is there at first. They come one after another while the EV drives in, and their ends follow it.
import * as T from "three";

/** from: where a wire comes from, outside the picture. bend and near: how it falls to the battery, in front of the roof. The nears leave the faces free. end: where on the battery. at: how far the EV still is when it sets off. */
const WIRES = [
  { from: [-11, 6.4, 0.5], bend: [-4.4, 4.0, 1.5], near: [-0.52, 2.2, 1.45], end: -0.42, at: 5.5 },
  { from: [11, 6.9, 0.2], bend: [4.6, 4.3, 1.5], near: [0.02, 2.25, 1.45], end: -0.16, at: 4 },
  { from: [-11, 3.4, 2], bend: [-4.4, 3.05, 1.8], near: [-0.72, 2.05, 1.4], end: -0.55, at: 2.8 },
  { from: [11, 3.8, 1.6], bend: [4.6, 3.3, 1.7], near: [0.24, 2.05, 1.4], end: -0.03, at: 1.6 },
  { from: [-7.5, 9.5, 0], bend: [-2.4, 5.2, 1.3], near: [-0.26, 2.4, 1.5], end: -0.29, at: 0.6 },
];
const N = WIRES.length, GAP = 0.45, GROW = 1.1, V = (a) => new T.Vector3(...a);

export function makeWires({ still }) {
  const group = new T.Group(), grown = new Array(N).fill(0), born = new Array(N).fill(-1), u = { time: { value: 0 }, shift: { value: 0 }, grown: { value: grown } };
  const mat = new T.ShaderMaterial({ uniforms: u,
    vertexShader: `attribute float aWire; uniform float time, shift, grown[${N}]; varying float vParcel, vLeft; varying vec3 vN;
      void main(){ float g = grown[int(aWire + 0.5)], t = uv.x; vLeft = g - t; vParcel = smoothstep(0.05, 0.0, abs(fract(t * 2.0 - time * 0.16 - aWire * 0.37) - 0.5));
        float thin = max(smoothstep(0.9, 1.0, t), smoothstep(0.06, 0.0, vLeft) * step(g, 0.999)); /* thin at its end, and where it meets the battery */ vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * (vParcel * 0.03 * (1.0 - thin) - thin * 0.011) + vec3(shift * smoothstep(0.25, 0.9, t), 0.0, 0.0), 1.0); }`,
    fragmentShader: `varying float vParcel, vLeft; varying vec3 vN;
      void main(){ if (vLeft < 0.0) discard; vec3 c = mix(vec3(0.86, 0.3, 0.02), vec3(1.0, 0.78, 0.36), vParcel * 0.7); gl_FragColor = vec4(c * (0.62 + 0.38 * clamp(vN.y * 0.6 + vN.z * 0.5 + 0.2, 0.0, 1.0)), 1.0); }` });
  WIRES.forEach((w, i) => {
    const g = new T.TubeGeometry(new T.CatmullRomCurve3([w.from, w.bend, w.near, [w.end, 0.83, 0.42]].map(V), false, "centripetal"), 260, 0.021, 8);
    g.setAttribute("aWire", new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(i), 1)); const m = new T.Mesh(g, mat); m.frustumCulled = false; group.add(m);
  });
  return {
    group,
    /** x: how far the EV is from its place. show: 1 on the first view. The wires draw back as it goes to 0, and come again after it. */
    set(time, x, show) {
      group.visible = show > 0.01; u.shift.value = x; if (still) { grown.fill(show); return; }
      u.time.value = time; if (!group.visible) born.fill(-1); const i = born.indexOf(-1);
      if (i >= 0 && show > 0.6 && Math.abs(x) < WIRES[i].at && (!i || time - born[i - 1] >= GAP)) born[i] = time;
      born.forEach((b, k) => { grown[k] = b < 0 ? 0 : (1 - (1 - Math.min(1, (time - b) / GROW)) ** 2) * show; });
    },
  };
}
