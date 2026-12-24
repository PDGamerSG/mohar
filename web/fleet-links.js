// One private demo fleet for one visitor, and the address of every working page and phone app on it.
// Every address carries its own key after the "#", so it can be opened again, copied, or handed to a phone.
import { api } from "/app.js";

const RAMESH = "DL-ER-0412", OWNED = "DL-ER-0421", PULLED = "DL-ER-0427"; let opening = null, working = null, work = null;
export const openFleet = () => (opening ??= (async () => {
  const f = await api("/api/rooms", {}), link = async (pack, who) => {
    const res = await fetch(`/api/rooms/${f.room}/packs/${pack}/${who}-link`, { method: "POST", headers: { "x-mohar-key": f.consoleKey, "content-type": "application/json" }, body: "{}" }), j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status}).`); return j.key;
  };
  const [driver, hired, technician, collector, owner] = await Promise.all([link(RAMESH, "driver"), link(RAMESH, "hired"), link(RAMESH, "technician"), link(RAMESH, "collector"), link(OWNED, "driver")]);
  const at = (path, rest) => `/${path}#room=${f.room}${rest && `&${rest}`}`, lender = `key=${f.consoleKey}&second=${f.secondKey}`, me = `pack=${RAMESH}&key=${driver}`;
  work = () => (working ??= fetch(`/api/rooms/${f.room}/packs/${PULLED}/tamper`, { method: "POST", headers: { "x-mohar-key": f.consoleKey, "content-type": "application/json" }, body: "{}" }).then((r) => { if (!r.ok) throw new Error("The work list could not be filled."); }).catch((e) => { working = null; throw e; }));
  return {
    console: at("console", `${lender}&guardian=${f.guardianKey}`), finance: at("finance", lender), loans: at("loans", lender), shared: at("shared", lender), guardian: at("guardian", `key=${f.guardianKey}`), register: at("register", `key=${f.consoleKey}`), staff: at("staff", `key=${f.consoleKey}`),
    driver: at("driver", me), sms: at("sms", me), battery: at("battery", `pack=${RAMESH}`), attack: at("attack", ""),
    my: at("my", `pack=${OWNED}&key=${owner}`), company: at("company", `key=${f.consoleKey}&registry=${f.registryKey}&ev=${OWNED}`),
    phone: at("app", me), hired: at("app", `key=${hired}&role=hired&pack=${RAMESH}`), technician: at("app", `key=${technician}&role=tech`), collector: at("app", `key=${collector}&role=collect`),
  };
})().catch((e) => { opening = null; throw e; }));
/** The address of one app. A technician without a job would see an empty list, so one battery is pulled out of its vehicle first. */
export async function appLink(name) { const to = await openFleet(); if (name === "technician") await work(); return to[name]; }
