// Paying rent, shared by the driver page and the phone app. The server checks the proof before it counts anything.
import { h, api } from "/app.js";
const checkout = (o, key, pack) => new Promise((ok, no) => {
  const go = () => new Razorpay({ key, order_id: o.orderId, amount: o.amount, currency: "INR", name: "Mohar", description: `Rent ${pack}`, handler: (r) => ok({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }), modal: { ondismiss: () => no(new Error("Payment was closed.")) } }).open();
  if (window.Razorpay) go(); else document.head.append(h("script", { src: "https://checkout.razorpay.com/v1/checkout.js", onload: go, onerror: () => no(new Error("Could not load Razorpay.")) }));
});
/** D = the driver's address on the server. channel "code" buys a 9-digit code for a machine without network. */
export async function payRent(D, { days, channel, razorpayKey, pack, onOrder = () => {}, call = api }) {
  const o = await call(`${D}/order`, { days, channel }); onOrder(o);
  const proof = o.provider === "simulated" ? await call(`${D}/simulate-upi`, { orderId: o.orderId }) : await checkout(o, razorpayKey, pack);
  return call(`${D}/confirm`, { orderId: o.orderId, ...proof });
}
