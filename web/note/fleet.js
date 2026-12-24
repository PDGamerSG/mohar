// The demo fleet behind the page. It is private to this visitor, and every answer on the page comes from it.
let fleet = null, opening = null;
export async function call(path, body, key = fleet?.key) {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error ?? `The server did not answer (${res.status}). Press again.`); return j;
}
export const open = () => (opening ??= call("/api/rooms", {}).then((r) => (fleet = { room: r.room, key: r.consoleKey, guardian: r.guardianKey, second: r.secondKey })).catch((e) => { opening = null; throw e; }));
export const R = (p) => `/api/rooms/${fleet.room}${p}`;
export const ME = "DL-ER-0412", HIM = "DL-ER-0421", PLAIN = "DL-ER-0430", GONE = "DL-ER-0424";
export const room = () => fleet.room;
export const one = async (id) => { const x = await call(R("/state")); return { now: x.now, ...x.packs.find((p) => p.id === id) }; };
export const sim = (id, b) => call(R(`/packs/${id}/simulate`), b), skip = (minutes) => call(R("/clock"), { skipMinutes: Math.max(1, Math.ceil(minutes)) });
export const driverKey = async () => (fleet.driver ??= (await call(R(`/packs/${ME}/driver-link`), {})).key);
export async function address(kind) { await open(); const f = `room=${fleet.room}`; return kind === "console" ? `/console#${f}&key=${fleet.key}&guardian=${fleet.guardian}&second=${fleet.second}` : kind === "guardian" ? `/guardian#${f}&key=${fleet.guardian}` : kind === "register" ? `/register#${f}&key=${fleet.key}` : kind === "finance" ? `/finance#${f}&key=${fleet.key}&second=${fleet.second}` : kind === "sms" ? `/sms#${f}&pack=${ME}&key=${await driverKey()}` : kind === "driver" ? `/driver#${f}&pack=${ME}&key=${await driverKey()}` : kind === "battery" ? `/battery#${f}&pack=${ME}` : `/attack#${f}`; }
export const time = (t) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const rupees = (p) => `₹${(p / 100).toLocaleString("en-IN")}`;
