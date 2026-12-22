// Razorpay in test mode when keys are set. Otherwise a simulated UPI provider with the same steps:
// create an order, get proof of payment, check the proof, and only then tell the rules engine.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Store } from "./store.ts";
import type { Vault } from "./vault.ts";

export type Order = { orderId: string; provider: "razorpay-test" | "simulated"; amount: number; room: string; pack: string; channel: "app" | "code" };
const hmac = (secret: string, m: string | Buffer) => createHmac("sha256", secret).update(m).digest("hex");
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export class Payments {
  #db: Store; #vault: Vault; #id: string; #secret: string; #hook: string;
  constructor(db: Store, vault: Vault, env = process.env) {
    this.#db = db; this.#vault = vault;
    this.#id = env.RAZORPAY_KEY_ID ?? ""; this.#secret = env.RAZORPAY_KEY_SECRET ?? ""; this.#hook = env.RAZORPAY_WEBHOOK_SECRET ?? "";
    // This is a prototype. It must never be able to move real money.
    if (this.#id && !this.#id.startsWith("rzp_test_")) throw new Error("Only Razorpay test keys (rzp_test_...) are allowed.");
  }
  get provider(): Order["provider"] { return this.#id && this.#secret ? "razorpay-test" : "simulated"; }
  get publicKey() { return this.#id || null; }

  async create(o: { room: string; pack: string; amount: number; channel: "app" | "code" }): Promise<Order> {
    let orderId = `sim_${randomUUID()}`;
    if (this.provider === "razorpay-test") {
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST", signal: AbortSignal.timeout(12_000),
        headers: { Authorization: `Basic ${Buffer.from(`${this.#id}:${this.#secret}`).toString("base64")}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: o.amount, currency: "INR", receipt: randomUUID().slice(0, 30), notes: { room: o.room, pack: o.pack } }),
      });
      if (!res.ok) throw new Error(`Razorpay refused the order (HTTP ${res.status}).`);
      orderId = ((await res.json()) as { id: string }).id;
    }
    await this.#db.query(`INSERT INTO payments (order_id, provider, room, pack, amount, channel) VALUES ($1,$2,$3,$4,$5,$6)`, [orderId, this.provider, o.room, o.pack, o.amount, o.channel]);
    return { orderId, provider: this.provider, ...o };
  }
  /** The simulated bank: signs a payment the way Razorpay Checkout would. */
  simulatePay(orderId: string) {
    if (!orderId.startsWith("sim_")) throw new Error("Not a simulated order.");
    const paymentId = `simpay_${randomUUID()}`;
    return { paymentId, signature: this.#vault.paymentTag(`${orderId}|${paymentId}`) };
  }
  proofOk(orderId: string, paymentId: string, signature: string) {
    const expected = orderId.startsWith("sim_") ? this.#vault.paymentTag(`${orderId}|${paymentId}`) : this.#secret ? hmac(this.#secret, `${orderId}|${paymentId}`) : null;
    return expected !== null && same(expected, signature);
  }
  webhookOk(raw: string, signature: string) { return !!this.#hook && same(hmac(this.#hook, raw), signature); }

  /** Marks an order paid once. A second call with the same order returns null, so one payment can never unlock twice. */
  async capture(orderId: string, paymentId: string): Promise<{ room: string; pack: string; amount: number; channel: "app" | "code" } | null> {
    const rows = await this.#db.query(`UPDATE payments SET status = 'paid', payment_id = $2 WHERE order_id = $1 AND status = 'created' RETURNING room, pack, amount, channel`, [orderId, paymentId]);
    return (rows[0] as never) ?? null;
  }
  async paid(room: string) { return (await this.#db.query(`SELECT pack, amount, channel, payment_id FROM payments WHERE room = $1 AND status = 'paid' ORDER BY created_at`, [room])) as { pack: string; amount: number; channel: "app" | "code"; payment_id: string }[]; }
  async order(orderId: string) { return (await this.#db.query(`SELECT room, pack, amount, channel, status FROM payments WHERE order_id = $1`, [orderId]))[0] ?? null; }
}
