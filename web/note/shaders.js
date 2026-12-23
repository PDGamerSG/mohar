// How the note is printed. Objects do not write colours. They write how much ink a spot takes, and the last pass prints that ink on paper.
export const objectVertex = /* glsl */ `
in vec3 aTint; in vec4 aLook; // aLook: tint strength, darkness, line direction, part number
#ifdef FLEET
in float aMark;
#endif
out vec3 vObj, vNor, vTint; out vec4 vLook; out float vDepth, vMark; out vec2 vUv;
void main() {
  vec4 p = vec4(position, 1.0); vec3 n = normal;
  #ifdef USE_INSTANCING
  p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
  #endif
  vMark = 0.0;
  #ifdef FLEET
  vMark = aMark;
  #endif
  vObj = position; vNor = normalize(mat3(modelMatrix) * n); vTint = aTint; vLook = aLook; vUv = uv;
  vec4 v = viewMatrix * modelMatrix * p; vDepth = -v.z; gl_Position = projectionMatrix * v;
}`;

export const objectFragment = /* glsl */ `
precision highp float;
in vec3 vObj, vNor, vTint; in vec4 vLook; in float vDepth, vMark; in vec2 vUv;
uniform float uInk, uColour, uPeriod, uNeg, uPower, uFar;
uniform vec3 uLight; uniform float uShade;
layout(location = 0) out vec4 g0; // underprint colour, premultiplied
layout(location = 1) out vec4 g1; // ink, coverage, depth, crease value

// Engraved lines at a steady spacing on screen. Between two scales, new lines grow in between the old ones, so nothing pops while the camera moves.
float hatch(float c, float w) {
  float g = max(length(vec2(dFdx(c), dFdy(c))), 1e-6), k = log2(1.0 / (g * uPeriod)), f = floor(k), t = k - f, s = exp2(f);
  float d = 1.0 - abs(fract(c * s) - 0.5) * 2.0, px = g * s * 2.0, h1 = w / (1.0 + t), h2 = h1 * t;
  float a = clamp((h1 - d) / px + 0.5, 0.0, 1.0) * smoothstep(0.0, px, h1), b = clamp((d - 1.0 + h2) / px + 0.5, 0.0, 1.0) * smoothstep(0.0, px, h2);
  return max(a, b);
}
void main() {
  vec3 n = normalize(vNor); if (!gl_FrontFacing) n = -n;
  float key = max(dot(n, uLight), 0.0), sky = 0.5 + 0.5 * n.y, light = 0.16 + 0.62 * key + 0.26 * sky;
  float tone = vLook.y, lamp = step(8.5, vLook.w) * uPower; // part 9 is the headlight
  float lit = clamp(light * (1.0 - tone) + lamp, 0.0, 1.0), dark = mix(1.0 - lit, lit * 0.95, uNeg);
  dark = smoothstep(0.1, 1.02, dark) * mix(1.0, 0.45, smoothstep(6.0, uFar, vDepth));
  // the shadow under a vehicle: part 5 is the road, part 6 a tile of the sheet
  vec2 gr = vLook.w > 5.5 ? vObj.xz : vObj.xz - vec2(uShade, 0.0); if (vLook.w > 4.5 && vLook.w < 6.5) dark = max(dark, 0.86 * (1.0 - uNeg) * smoothstep(1.0, 0.45, length((gr - vec2(-0.02, 0.06)) / vec2(1.62, 0.74))));
  vec3 A = vLook.z < 0.5 ? vec3(0.16, 1.0, 0.1) : vLook.z < 1.5 ? vec3(1.0, 0.22, 0.3) : vec3(0.05, 0.12, 1.0);
  // Where a face lies flat across the line direction the lines would vanish, so take the next direction there.
  float flatness = abs(dot(normalize(A), normalize(cross(dFdx(vObj), dFdy(vObj)))));
  if (flatness > 0.93) A = A.yzx + vec3(0.1, 0.0, 0.2);
  float ink = hatch(dot(vObj, A), dark * uInk);
  float deep = smoothstep(0.62, 1.0, dark); if (deep > 0.0) ink = max(ink, hatch(dot(vObj, A.zxy + vec3(0.35, 0.3, 0.0)), deep * 0.5 * uInk));
  vec3 tint = vTint; float ta = vLook.x * uColour;
  if (vLook.w > 6.5 && vLook.w < 7.5) { tint = mix(vec3(0.62, 0.6, 0.7), tint, uPower); ta = vLook.x; } // part 7 is the battery
  if (vLook.w > 5.5 && vLook.w < 6.5) { tint = mix(vTint, mix(vec3(0.62, 0.88, 0.74), vec3(0.98, 0.72, 0.16), clamp(vMark - 1.0, 0.0, 1.0)), clamp(vMark, 0.0, 1.0)); ta = vLook.x; } // part 6 is a sheet tile
  ta *= clamp(uInk * 1.4, 0.0, 1.0); tint = mix(tint, tint * 0.42, uNeg);
  g0 = vec4(tint * ta, ta); g1 = vec4(ink, clamp(uInk * 3.0, 0.0, 1.0), min(vDepth / 80.0, 1.0), 0.5 + 0.5 * dot(n, vec3(0.52, 0.33, 0.15)));
}`;

export const sheetFragment = /* glsl */ `
precision highp float;
in vec3 vObj, vNor, vTint; in vec4 vLook; in float vDepth, vMark; in vec2 vUv;
uniform sampler2D uMap; uniform float uInk, uPeriod, uLetters, uNeg;
layout(location = 0) out vec4 g0; layout(location = 1) out vec4 g1;
void main() {
  vec4 t = texture(uMap, vUv);
  if (uLetters > 0.5) { // big letters: the red channel is the face, the green channel is the cast shade
    float face = t.r, shade = t.g * (1.0 - t.r), p = abs(fract(gl_FragCoord.y / uPeriod) - 0.5) * 2.0, aa = 2.0 / uPeriod;
    float w = mix(0.82, 0.34, vUv.y) * uInk, l = clamp((w - p) / aa + 0.5, 0.0, 1.0) * step(0.02, w);
    float ink = max(face * l, shade * uInk); if (max(face, shade) < 0.02) discard;
    g0 = vec4(vTint, 1.0) * face * 0.55 * uInk; g1 = vec4(ink, max(face, shade) * uInk, 1.0, 0.5);
  } else {
    if (t.a < 0.02 || uInk < 0.01) discard;
    float a = t.a * uInk; g0 = vec4(t.rgb * a, a); g1 = vec4(0.0, a, min(vDepth / 80.0, 1.0), 0.5);
  }
}`;

export const printVertex = /* glsl */ `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const printFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 col;
uniform sampler2D uA, uB, uC; uniform float uReal, uGlow; uniform vec2 uRes, uCentre, uLamp, uPoint;
uniform vec3 uPaper0, uPaper1, uPaper2, uInkCol, uRosCol; uniform float uTime, uDpr, uRos, uRosR, uNeg, uUv, uWave, uLampR, uFrame; uniform vec4 uSeed, uQuiet, uFade;
const float TAU = 6.2831853;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
// A true guilloche: one sine curve copied many times around the ring. Solving for the copy that passes through this spot gives every line at once.
float lace(float r, float th, float R, float A, float n, float copies, float px, float w) {
  float u = (r - R) / A; if (abs(u) >= 1.0) return 0.0;
  float s = asin(u), q = max(sqrt(1.0 - u * u), 0.12), k = copies / TAU, g = k * length(vec2(n / max(r, 0.02), 1.0 / (A * q))) * px, o = 0.0;
  for (int i = 0; i < 2; i++) { float p = k * (n * th + (i == 0 ? s : -s)), d = abs(fract(p) - 0.5); o = max(o, clamp((w * px * k * length(vec2(n / max(r, 0.02), 1.0 / (A * q))) - (0.5 - d)) / g + 0.5, 0.0, 1.0)); }
  return o * (1.0 - smoothstep(0.32, 0.75, g)) + 0.42 * smoothstep(0.32, 0.75, g);
}
float rosette(vec2 p, float px, float w) {
  float r = length(p) / uRosR, th = atan(p.y, p.x) + uTime * 0.012, e = px / uRosR, o = 0.0;
  float a = floor(5.0 + uSeed.x * 7.0), b = floor(7.0 + uSeed.y * 9.0), c = floor(9.0 + uSeed.z * 11.0), d = floor(4.0 + uSeed.w * 6.0);
  o = max(o, lace(r, th, 0.86 + 0.035 * cos(th * a * 2.0), 0.13, c, 6.0, e, w));
  o = max(o, lace(r, -th, 0.62 + 0.05 * cos(th * a), 0.115, b, 8.0, e, w));
  o = max(o, lace(r, th * 1.0, 0.40 + 0.03 * cos(th * d), 0.10, a, 10.0, e, w));
  o = max(o, lace(r, -th, 0.17, 0.12, d, 9.0, e, w));
  return o;
}
float waves(vec2 q, float px, float w) {
  float y = q.y * 30.0 + 1.6 * sin(q.x * 3.1 + uSeed.x * 6.0) + 0.9 * sin(q.x * 7.3 - q.y * 3.0 + uTime * 0.05) + 0.5 * sin(q.x * 13.0 + q.y * 9.0);
  y += 1.3 * exp(-14.0 * dot(q - uPoint, q - uPoint)); // the lines bulge a little under the pointer, like a lens
  float g = length(vec2(dFdx(y), dFdy(y))), d = abs(fract(y) - 0.5);
  return clamp((w * g - (0.5 - d)) / max(g, 1e-4) + 0.5, 0.0, 1.0);
}
float fibre(vec2 q, float seed, out float id) {
  vec2 g = q * 7.0 + seed * 13.0, c = floor(g), f = fract(g) - 0.5; id = hash(c + seed); if (id > 0.42) return 0.0;
  float a = hash(c + 3.1) * TAU; f = mat2(cos(a), -sin(a), sin(a), cos(a)) * f; f.y += 0.09 * sin(f.x * 9.0 + id * 20.0);
  return smoothstep(0.014, 0.004, abs(f.y)) * smoothstep(0.3, 0.24, abs(f.x));
}
// Khronos PBR Neutral: keeps paint the colour it was mixed.
vec3 film(vec3 c) { float x = min(c.r, min(c.g, c.b)), o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o; float p = max(c.r, max(c.g, c.b)); if (p < 0.76) return c; float d = 0.24, n = 1.0 - d * d / (p + d - 0.76); c *= n / p; float g = 1.0 - 1.0 / (0.15 * (p - n) + 1.0); return mix(c, vec3(n), g); }
vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = vUv, asp = vec2(uRes.x / uRes.y, 1.0), q = (uv - 0.5) * asp, texel = 1.0 / uRes; float px = 1.0 / uRes.y, lw = 0.42 * uDpr;
  vec4 a = texture(uA, uv), b = texture(uB, uv);
  // The drawing thins out into bare paper where words stand, the way an engraver ends a vignette.
  float wob = 0.03 * sin(uv.y * 9.0 + 1.0) + 0.02 * sin(uv.y * 23.0), keep = smoothstep(uFade.x, uFade.y, uv.x + wob) * smoothstep(uFade.z, uFade.w, uv.y + 0.6 * wob * sin(uv.x * 6.0)) * smoothstep(1.02, 0.86, uv.y);
  // outlines, from jumps in depth, coverage and surface direction
  vec2 o = texel * max(0.75 * uDpr, 1.0);
  vec4 b1 = texture(uB, uv + vec2(o.x, 0)), b2 = texture(uB, uv - vec2(o.x, 0)), b3 = texture(uB, uv + vec2(0, o.y)), b4 = texture(uB, uv - vec2(0, o.y));
  float lap = abs(b1.z + b2.z - 2.0 * b.z) + abs(b3.z + b4.z - 2.0 * b.z), crease = abs(b1.w - b2.w) + abs(b3.w - b4.w), rim = abs(b1.y - b2.y) + abs(b3.y - b4.y);
  float near = 1.0 - smoothstep(0.1, 0.42, b.z), edge = clamp(smoothstep(0.0035, 0.012, lap) + smoothstep(0.13, 0.3, crease) * near * 0.9 + smoothstep(0.35, 0.9, rim), 0.0, 1.0) * min(max(b.y, max(b1.y, b2.y)), 1.0) * mix(0.55, 1.0, near);

  // paper, printed with three inks that melt into each other
  float s = clamp(uv.x + 0.14 * sin(uv.y * 2.4 + 0.6) + 0.05 * sin(uv.y * 7.0), 0.0, 1.0);
  vec3 paper = s < 0.5 ? mix(uPaper0, uPaper1, smoothstep(0.0, 0.5, s)) : mix(uPaper1, uPaper2, smoothstep(0.5, 1.0, s));
  paper *= 1.0 + (noise(uv * uRes / uDpr * 0.7) - 0.5) * 0.028 + (noise(uv * uRes / uDpr * vec2(0.05, 0.2)) - 0.5) * 0.02;

  vec2 qc = (uCentre * 0.5) * asp; float quiet = 1.0 - uQuiet.w * smoothstep(uQuiet.z, 0.0, length(max(abs(uv - uQuiet.xy) - vec2(0.17, 0.2), 0.0) * vec2(1.0, 0.8)));
  float ros = uRos > 0.001 ? rosette(q - qc, px, lw) * uRos : 0.0;
  ros *= mix(0.35, 1.0, quiet);
  float wav = uWave > 0.001 ? waves(q, px, lw * 0.8) * uWave * quiet : 0.0;
  // the laced border of the note
  float fr = 0.0; if (uFrame > 0.0) { float H = 6.0 * uDpr * px, m = 12.0 * uDpr * px; vec2 h = vec2(asp.x * 0.5, 0.5) - m;
    vec2 e = abs(abs(q) - h); bool inX = abs(q.x) < h.x + H, inY = abs(q.y) < h.y + H; float w = 22.0 * uDpr * px;
    float u = inX && e.y < H ? e.y : 9.0, v = inY && e.x < H ? e.x : 9.0, z = min(u, v); if (z < 9.0) { float along = u < v ? q.x : q.y, side = u < v ? (abs(q.y) - h.y) : (abs(q.x) - h.x);
      float S = asin(clamp(side / H, -1.0, 1.0)); for (int i = 0; i < 2; i++) { float p = (along / w * TAU + (i == 0 ? S : -S)) * 4.0 / TAU, g = length(vec2(4.0 / w, 4.0 / (TAU * H * max(cos(S), 0.25)))) * px; fr = max(fr, clamp((lw * g - (0.5 - abs(fract(p) - 0.5))) / g + 0.5, 0.0, 1.0)); } } fr *= uFrame; }

  a *= keep; b.x *= smoothstep(0.0, 0.75, keep); b.y *= keep; edge *= smoothstep(0.1, 0.8, keep);
  float open = 1.0 - clamp(b.y, 0.0, 1.0);
  vec3 c = mix(paper, uRosCol, clamp(ros * open * 0.62, 0.0, 1.0)); c = mix(c, uRosCol, clamp(wav * open * 0.5, 0.0, 1.0));
  c = c * (1.0 - a.a) + a.rgb; c = mix(c, uInkCol, clamp(max(b.x, edge), 0.0, 1.0)); 
  // The real things. As they fade they break into engraved lines, so a dead battery turns its vehicle back into print.
  vec4 r = texture(uC, uv) * keep; if (r.a > 0.002 && uReal > 0.002) { float line = abs(fract((gl_FragCoord.y + 0.35 * gl_FragCoord.x) / (5.0 * uDpr)) - 0.5) * 2.0, m = smoothstep(line - 0.14, line + 0.14, uReal * 1.5 - 0.14); c = mix(c, screen(film(r.rgb / r.a)), clamp(r.a, 0.0, 1.0) * m); }
  c = mix(c, uInkCol, fr * 0.8);

  if (uUv > 0.001) { // under the ultraviolet lamp: the paper goes dark and the hidden inks answer
    vec2 d = q - uLamp * 0.5 * asp; float L = exp(-dot(d, d) / (uLampR * uLampR)), id; vec3 g = vec3(0.045, 0.025, 0.16) + vec3(0.1, 0.05, 0.42) * L; float calm = mix(0.12, 1.0, quiet) * mix(1.0, 0.45, smoothstep(0.3, 1.6, uLampR)); // the lines step back from words
    float f = fibre(q, 1.0, id); g += f * (id < 0.14 ? vec3(1.0, 0.25, 0.35) : id < 0.28 ? vec3(0.25, 0.75, 1.0) : vec3(0.6, 1.0, 0.35)) * (0.06 + L) * mix(0.1, 1.0, quiet);
    f = fibre(q * 1.3, 4.0, id); g += f * vec3(0.4, 0.8, 1.0) * (0.04 + 0.8 * L) * mix(0.1, 1.0, quiet);
    float hid = rosette(q - qc, px, lw * 1.2); g += hid * mix(vec3(0.35, 1.0, 0.62), vec3(1.0, 0.86, 0.3), smoothstep(0.2, 0.75, length(q - qc) / uRosR)) * (0.035 + 0.75 * L) * calm;
    g += fr * vec3(0.5, 0.4, 1.0) * 0.5; c = mix(c, g, uUv);
  }
  col = vec4(c, 1.0);
}`;
