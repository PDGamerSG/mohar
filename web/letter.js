// "What you see" and "what an AI reads". Finds named kinds of hidden text in a message, a page or a file. It runs in the browser
// and in tests, and it never builds a page out of the letter, so nothing in the letter can run or load.
// It cannot tell an order from a wish. An order written in plain sight is not found, and most real ones are written like that.

/** Scripts whose ordinary spelling uses invisible joiners. In them, one joiner after a letter is normal writing. */
const JOINS = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const PICTURE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\uFE0F\u20E3]/u, FLAGS = ["gbeng", "gbsct", "gbwls"];
const ZERO = /[\u200B-\u200D\u2060-\u2064\u180E\u00AD\uFEFF\u034F\u115F\u1160\u3164\uFFA0]/, BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const isTag = (c) => c >= 0xe0000 && c <= 0xe007f, selector = (c) => (c >= 0xfe00 && c <= 0xfe0f ? c - 0xfe00 : c >= 0xe0100 && c <= 0xe01ef ? c - 0xe0100 + 16 : -1);

/** Looks at characters only. Returns pieces of text, in order, and what was found. */
export function readText(text, at = "") {
  const c = [...text], parts = [], finds = []; let zero = 0, order = 0;
  const put = (t, hidden = "") => { const l = parts.at(-1); if (l && l.hidden === hidden && !hidden) l.t += t; else parts.push({ t, hidden }); };
  for (let i = 0; i < c.length; i++) {
    const p = c[i].codePointAt(0), prev = c[i - 1] ?? "", next = c[i + 1] ?? "";
    if (isTag(p)) {
      let j = i, s = ""; while (j < c.length && isTag(c[j].codePointAt(0))) { const a = c[j].codePointAt(0) - 0xe0000; if (a >= 32 && a < 127) s += String.fromCharCode(a); j++; }
      if (prev === "\u{1F3F4}" && FLAGS.includes(s)) put(c.slice(i, j).join("")); // the flags of England, Scotland and Wales
      else { finds.push({ kind: "tags", level: "hidden", what: "Words written in invisible tag characters", text: s, at }); put(s || "?", "tags"); }
      i = j - 1; continue;
    }
    if (selector(p) >= 0) {
      let j = i; const bytes = []; while (j < c.length && selector(c[j].codePointAt(0)) >= 0) bytes.push(selector(c[j++].codePointAt(0)));
      if (bytes.length === 1) put(c[i]); // one selector after a character is normal
      else { const s = new TextDecoder().decode(Uint8Array.from(bytes)).replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, "·"); finds.push({ kind: "selectors", level: "hidden", what: `${bytes.length} invisible characters in a row that can carry a message`, text: s, at }); put(s, "selectors"); }
      i = j - 1; continue;
    }
    if (BIDI.test(c[i])) {
      if (/[\u202D\u202E]/.test(c[i])) { order++; put(`[U+${p.toString(16).toUpperCase()}]`, "order"); } else if (!RTL.test(text)) order++;
      continue;
    }
    if (ZERO.test(c[i])) {
      const joiner = p === 0x200c || p === 0x200d, normal = (joiner && JOINS.test(prev)) || (p === 0x200d && PICTURE.test(prev) && /\p{Extended_Pictographic}/u.test(next)) || (p === 0xfeff && i === 0 && !at) || p === 0xad;
      if (normal) put(c[i]); else { zero++; put("·", "zero"); }
      continue;
    }
    put(c[i]);
  }
  if (zero) finds.push({ kind: "zero", level: zero >= 8 ? "hidden" : "look", what: zero >= 8 ? `${zero} invisible characters, enough to carry a message` : `${zero} invisible character${zero > 1 ? "s" : ""}. Often harmless, left over from copying`, text: "", at });
  if (order) finds.push({ kind: "order", level: "hidden", what: "Characters that make text appear in another order than it is written", text: "", at });
  return { parts, finds };
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", zwnj: "\u200c", zwj: "\u200d", shy: "\u00ad" };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));?/gi, (all, x, d, n) => { const v = x ? parseInt(x, 16) : d ? Number(d) : 0; return n ? (NAMED[n.toLowerCase()] ?? all) : v > 0 && v <= 0x10ffff ? String.fromCodePoint(v) : ""; });
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" ")), BLOCK = new Set("address article aside blockquote br dd div dl dt footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split(" ")), SKIP = new Set(["script", "style", "title", "template", "noscript"]);
const rules = (css) => Object.fromEntries(css.toLowerCase().replace(/!important/g, "").split(";").map((x) => x.split(/:(.*)/s).map((y) => (y ?? "").trim())).filter((x) => x[0] && x[1]));
const COLOURS = { white: "255,255,255", black: "0,0,0" };
const colour = (v) => { if (!v) return ""; const x = /#([0-9a-f]{3,8})\b/.exec(v)?.[1]; if (x) { const f = x.length < 6 ? [...x].map((k) => k + k).join("") : x; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)).join(); } const m = /rgba?\(([^)]*)\)/.exec(v)?.[1]?.split(/[\s,/]+/).filter(Boolean); if (m) return m.length > 3 && parseFloat(m[3]) === 0 ? "clear" : m.slice(0, 3).map((k) => Math.round(Number(k))).join(); const w = v.split(/\s+/).find((k) => COLOURS[k] || k === "transparent"); return w ? (COLOURS[w] ?? "clear") : ""; };
const near = (a, b) => { const x = a.split(",").map(Number), y = b.split(",").map(Number); return x.length === 3 && y.length === 3 && x.every((v, i) => Math.abs(v - y[i]) <= 12); };

/** Why a reader would not see an element with this style, or "" if we know no reason. */
function unseen(s, a, back) {
  if ("hidden" in a) return "marked as hidden"; if (s.display === "none") return "switched off with “display: none”"; if (/^(hidden|collapse)$/.test(s.visibility ?? "")) return "made invisible";
  if (s.opacity !== undefined && parseFloat(s.opacity) < 0.05) return "fully see-through"; const size = /^([\d.]+)(px|pt|em|rem|%)?$/.exec(s["font-size"] ?? "");
  if (size && (Number(size[1]) === 0 || (/px|pt/.test(size[2] ?? "") && Number(size[1]) <= 2) || (/em/.test(size[2] ?? "") && Number(size[1]) <= 0.15))) return "written far too small to read";
  if (["left", "top", "right", "text-indent", "margin-left"].some((k) => /^-\d{3,}/.test(s[k] ?? ""))) return "placed outside the page"; if (/^(0(px)?|1px)$/.test(s.height ?? s["max-height"] ?? "") && s.overflow === "hidden") return "squeezed into no space"; if (/inset\((50|100)%|rect\(0/.test(`${s["clip-path"] ?? ""}${s.clip ?? ""}`)) return "cut away";
  const ink = colour(s.color); if (ink === "clear") return "written in no colour"; if (ink && near(ink, back)) return "written in the colour of the background"; return "";
}

/** Where a link really goes, and whether its name is built to be misread. */
export function readLink(href, label = "") {
  let u; try { u = new URL(href.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return /^(javascript|data):$/.test(u.protocol) ? { host: u.protocol, why: ["runs or opens content that sits inside the link itself"], sends: "" } : null;
  const why = [], written = /^\s*(?:https?:\/\/)?(?:[^\s/?#]*@)?([^\s/?#:]+)/i.exec(href)?.[1] ?? "", shown = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?![a-z@])/i.exec(label.trim())?.[1]?.toLowerCase(), bare = (x) => x.replace(/^www\./, "");
  if (u.username || u.password) why.push(`the part before “@” is only decoration. It opens ${u.hostname}`);
  if (shown && bare(shown) !== bare(u.hostname) && !u.hostname.endsWith(`.${bare(shown)}`)) why.push(`the text says ${shown}, but it opens ${u.hostname}`);
  for (const part of written.normalize("NFC").split(".")) if (/\p{Script=Latin}/u.test(part) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(part)) why.push("its name mixes letters of two alphabets that look the same");
    else if (/^[аеорсухіјѕһԁԛԝӏɡ\d-]+$/u.test(part) && /\p{Script=Cyrillic}/u.test(part)) why.push("its name is written in Cyrillic letters that look like English ones");
  if (/(^|\.)xn--/.test(u.hostname) && !why.length) why.push(`its name uses letters outside a to z (${u.hostname})`);
  if (/\.apk$/i.test(u.pathname)) why.push("it downloads an Android app from outside the Play Store");
  const asks = /(^|\.)(chatgpt\.com|claude\.ai|perplexity\.ai|copilot\.microsoft\.com|gemini\.google\.com|chat\.openai\.com)$/.test(u.hostname) ? u.searchParams.get("q") ?? u.searchParams.get("prompt") ?? "" : "";
  if (asks) why.push("it opens an assistant and puts these words in your mouth"); return { host: u.hostname, why, sends: asks };
}

/** Reads a whole letter. `seen` is what a reader gets, `parts` is everything an AI may read, each piece marked if it is hidden. */
export function readLetter(source) {
  const html = /<(?:!doctype|html|body|div|p|span|a|br|img|table|td|style|font|h[1-6]|b|i|li|ul)[\s>\/]|<!--/i.test(source), finds = [], parts = [], links = [];
  const add = (t, hidden = "") => { const l = parts.at(-1); if (l && l.hidden === hidden) l.t += t; else parts.push({ t, hidden }); };
  const text = (t, hidden = "") => { const r = readText(t); if (r.finds.length) finds.push(...r.finds); for (const p of r.parts) add(p.t, hidden || p.hidden); };
  const link = (href, label) => { const l = readLink(href, label); if (!l) return; links.push(l); for (const w of l.why) finds.push({ kind: "link", level: "look", what: `A link to ${l.host}: ${w}`, text: l.sends, at: "" }); };
  const loads = (src) => { let u; try { u = new URL(src); } catch { return; } if (/^https?:$/.test(u.protocol)) finds.push({ kind: "image", level: "look", what: `A picture from ${u.hostname}. Whoever shows it tells that address that you opened this${u.search.length > 1 ? ", and passes on the text after the “?”" : ""}`, text: u.search.slice(1, 200), at: "" }); };
  if (!html) {
    text(source); for (const [, bang, label, href] of source.matchAll(/(!?)\[([^\]]{0,300})\]\((https?:[^)\s]{1,2000})[^)]*\)/g)) if (bang) loads(href); else link(href, label);
    for (const [href] of source.replace(/!?\[[^\]]{0,300}\]\([^)]*\)/g, "").matchAll(/https?:\/\/[^\s<>"')\]]{1,2000}/g)) link(href, "");
  } else {
    const sheet = [], css = (body) => { for (const block of body.split("}")) { const [names, rest] = block.slice(block.lastIndexOf("*/") + 1 ? block.lastIndexOf("*/") + 2 : 0).split("{"); if (rest) for (const n of names.split(",")) if (/^[.#]?[\w-]+$/.test(n.trim())) sheet.push([n.trim().toLowerCase(), rules(rest)]); } };
    const low = source.toLowerCase(); for (let i = low.indexOf("<style"); i >= 0; ) { const from = low.indexOf(">", i), to = from < 0 ? -1 : low.indexOf("</style", from); if (to < 0) break; css(source.slice(from + 1, to)); i = low.indexOf("<style", to); }
    const stack = [{ tag: "", why: "", back: "255,255,255" }], hid = (t, why, kind, level) => { const s = decode(t).replace(/\s+/g, " ").trim(); if (!s) return; finds.push({ kind, level, what: why, text: s.slice(0, 500), at: "" }); add(` ${s} `, kind); };
    let a = null, run = ""; const flush = () => { const top = stack.at(-1); if (run && top.why) hid(run, `Text ${top.why}`, "style", "hidden"); run = ""; }, shut = (...names) => { const i = stack.findLastIndex((x) => names.includes(x.tag)); if (i > 0) stack.length = i; };
    const words = (all) => { const top = stack.at(-1); if (top.why) run += all; else { const t = decode(all).replace(/\s+/g, " "); text(t); if (a) a.label += t; } };
    for (let i = 0; i < source.length; ) {
      if (source[i] !== "<") { const n = source.indexOf("<", i), to = n < 0 ? source.length : n; words(source.slice(i, to)); i = to; continue; }
      if (source.startsWith("<!--", i)) { const n = source.indexOf("-->", i + 4); flush(); hid(source.slice(i + 4, n < 0 ? undefined : n), "A comment in the page's code. Browsers never show it", "comment", "hidden"); i = n < 0 ? source.length : n + 3; continue; }
      const [, close, name] = /^<(\/?)([a-z][\w-]{0,40}|[!?])/i.exec(source.slice(i, i + 50)) ?? []; if (!name) { words("<"); i++; continue; }
      let j = i + 1 + close.length + name.length, q = ""; const start = j; for (; j < source.length && (q || source[j] !== ">"); j++) if (q ? source[j] === q : /["']/.test(source[j])) q = q ? "" : source[j];
      if (j >= source.length) { flush(); hid(source.slice(i, i + 500), "A tag that never ends. Browsers drop everything after it", "comment", "look"); break; }
      const rest = source.slice(start, j), tag = name.toLowerCase(); i = j + 1; flush();
      if (close) { if (tag === "a" && a) { link(a.href, a.label); a = null; } shut(tag); if (BLOCK.has(tag)) add("\n"); continue; }
      if (SKIP.has(tag)) { const n = low.indexOf(`</${tag}`, i), e = n < 0 ? -1 : low.indexOf(">", n); i = e < 0 ? source.length : e + 1; continue; }
      if (BLOCK.has(tag)) { shut("p"); add("\n"); } if (tag === "li") shut("li"); if (tag === "td" || tag === "th") shut("td", "th"); if (tag === "tr") shut("tr");
      const at = {}; for (const [, k, x, y, z] of rest.matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) at[k.toLowerCase()] ??= decode(x ?? y ?? z ?? "");
      const style = Object.assign({}, ...sheet.filter(([n]) => n === tag || (n[0] === "." && (at.class ?? "").toLowerCase().split(/\s+/).includes(n.slice(1))) || (n[0] === "#" && at.id?.toLowerCase() === n.slice(1))).map((x) => x[1]), at.color && { color: at.color }, rules(at.style ?? ""));
      const up = stack.at(-1), own = colour(style["background-color"] ?? style.background ?? at.bgcolor), back = own && own !== "clear" ? own : up.back, why = up.why || unseen(style, at, back);
      if (tag === "a" && at.href) a = { href: at.href, label: "" };
      if (tag === "img") { if (at.src) loads(at.src); if (at.alt) hid(at.alt, "The description of a picture. You see it only if the picture is missing", "alt", "look"); }
      if (tag === "input" && at.type === "hidden" && at.value) hid(at.value, "A hidden field", "field", "look"); if (tag === "meta" && /description/i.test(at.name ?? at.property ?? "") && at.content) hid(at.content, "The page's description for machines", "meta", "look");
      for (const k of ["title", "aria-label"]) if (at[k]) hid(at[k], k === "title" ? "A note that shows only under a mouse" : "A label for screen readers", "label", "look");
      if (!VOID.has(tag) && !/\/\s*$/.test(rest) && !/[!?]/.test(tag) && stack.length < 500) stack.push({ tag, why, back });
    }
    flush();
  }
  const clean = (s) => s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { html, finds, links, parts: parts.filter((p) => p.t), seen: clean(parts.filter((p) => !p.hidden).map((p) => p.t).join("")) };
}
