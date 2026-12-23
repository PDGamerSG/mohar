// Runs the real machine agent (the C code in firmware/, as WebAssembly) in a browser or in Node, one machine at a time.
// "start", "receive" and "live" are all the conformance test needs from any firmware, ours or somebody else's.
const enc = new TextEncoder();
export const STEP = 5; // seconds between two sensor readings
export const profileWords = (p) => [p.busyActivity, p.busyMa, p.rest, p.restInUse, p.open, p.close, p.notice, p.workdays ? 1 : 0, p.mayLimit ? 1 : 0, p.onlySlower ? 1 : 0];

export async function loadAgent(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes), x = instance.exports; x._initialize();
  const io = (at, data) => new Uint8Array(x.memory.buffer, x.io() + at, data.length).set(data);
  const profile = (p) => io(0, new Uint8Array(new Uint32Array(profileWords(p)).buffer));
  return {
    /** 0 when the C code accepts the profile, otherwise the number of the rule it breaks. */
    fault(p) { profile(p); return x.profile_fault(); },
    /** A fresh machine. careless = a bug we put in on purpose: this one never looks whether somebody is using it. */
    machine({ careless = false } = {}) {
      return {
        async start(o) {
          const id = new Uint8Array(16); id.set(enc.encode(o.id).slice(0, 16));
          io(0, id); o.keys.forEach((k, i) => io(16 + 32 * i, k)); io(176, o.secret); io(208, o.seed);
          x.init(0, o.now, o.creditUntil, 0, 0, 4); profile(o.profile); x.declare(0);
        },
        async receive(token, now) { const t = token.slice(0, 256); io(0, new Uint8Array(256)); io(0, t); return x.receive(0, t.length, now); },
        async live({ activity, current, inUse, ok, from, seconds }) {
          if (careless) { activity = current = 0; inUse = false; }
          let power = 1, offAt = null, slowAt = null;
          for (let t = from + STEP; t <= from + seconds; t += STEP) { power = x.tick(0, activity, current, inUse ? 1 : 0, ok ? 1 : 0, t); if (!power) offAt ??= t; else if (power === 2) slowAt ??= t; }
          return { on: power > 0, offAt, slowAt };
        },
      };
    },
  };
}
/** What many remote locks do today: any message that looks like a stop is obeyed, at once. Written here as a bad example. */
export const obeysAnyone = () => {
  let on = true;
  return { async start() { on = true; }, async receive(t) { on = t[21] === 1 || t[21] === 3; return 0; }, async live({ from }) { return { on, offAt: on ? null : from + STEP, slowAt: null }; } };
};
