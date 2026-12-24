// Prints ../Mohar-Documentation.pdf from documentation.html, and fails if a page overflows.
// Needs Google Chrome, the fonts Epilogue and Golos Text (Google Fonts), and playwright-core in the folder NODE_PATH names:
//   NODE_PATH=/folder/with/playwright-core node docs/src/build.mjs
import { createRequire } from "node:module"; import { pathToFileURL, fileURLToPath } from "node:url";
const { chromium } = createRequire((process.env.NODE_PATH ?? process.cwd()) + "/")("playwright-core");
const at = (f) => fileURLToPath(new URL(f, import.meta.url));
const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage();
await p.goto(pathToFileURL(at("documentation.html")).href); await p.evaluate(() => document.fonts.ready);
const bad = await p.evaluate(() => [...document.querySelectorAll(".page")].map((s, i) => { const t = s.getBoundingClientRect().top;
  const end = Math.max(...[...s.children].filter((e) => !e.matches(".foot,.meta")).map((e) => e.getBoundingClientRect().bottom)) - t;
  const lim = (s.matches(".cover") ? s.querySelector(".meta") : s.querySelector(".foot")).getBoundingClientRect().top - t;
  const wide = [...s.querySelectorAll("table,pre,figure,p")].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
  return [i + 1, Math.round(lim - end), wide]; }));
console.log("page, free px, too wide:", JSON.stringify(bad));
console.log("missing images:", await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src)));
await p.pdf({ path: at("../Mohar-Documentation.pdf"), preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
await b.close(); if (bad.some((x) => x[1] < 0 || x[2])) process.exit(1);
