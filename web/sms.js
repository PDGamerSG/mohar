// Plays a phone that can only send texts. Every answer comes from the same server code that a message gateway would call.
import { h, $, show, api, guard, room, pack, key } from "/app.js";
if (!room || !pack || !key) location.replace("/business");
const D = `/api/rooms/${room}/driver/${pack}`, seen = new Set();
const add = (cls, text, note) => { $("#screen").append(h("p", { class: cls }, text, note ? h("small", {}, note) : null)); $("#screen").scrollTop = 1e6; };
const send = guard("#say", async (t) => { add("out", t); $("#say").textContent = ""; const r = await api(`${D}/sms`, { text: t }); add("in", r.text, `${r.text === r.en ? "" : `${r.en} `}(${r.parts} message${r.parts === 1 ? "" : "s"})`); });
$("#send").onsubmit = (e) => { e.preventDefault(); const t = new FormData(e.target).get("t").trim(); e.target.reset(); if (t) send(t); };
show("#words", [["बाकी", "What do I owe?"], ["PAY 1", "Pay one day"], ["CODE", "Show my codes"], ["कौन", "Who may visit me?"], ["SENT 512345678901 350", "It left my bank"], ["चोरी", "It was stolen"], ["खराब", "It is broken"], ["बीमार 3", "I am ill, 3 days"], ["LATER 25 700", "700 on the 25th"], ["UNLOCK", "Emergency"]].map(([t, w]) => h("button", { type: "button", onclick: () => send(t) }, t, h("small", {}, w))));
async function notices() { const s = await api(D); $("#who").textContent = `${s.pack.driver}'s simple phone, ${pack}`; for (const n of s.notices.toReversed()) if (!seen.has(n.id)) { seen.add(n.id); add("in", n.text); } }
await guard("#say", notices)(); setInterval(() => document.hidden || notices().catch(() => {}), 5000);
