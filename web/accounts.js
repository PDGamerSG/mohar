// Two decisions of the phone app that must not go wrong: which key it keeps, and which waiting message it lets go.
/** Tries a key that came with a link. Anybody can print a code, so a key counts only after the server took it. */
export async function weigh(probe) {
  try { return { verdict: "good", state: await probe() }; }
  catch (e) { return { verdict: e.status >= 400 && e.status < 500 && e.status !== 429 ? "refused" : "unknown" }; }
}
/** Sends what waited for a network. A clear no is final. A key that stopped working is not a no to the message, so that one stays until the person has a new key. */
export async function sendAll(items, send) {
  const left = [], told = [];
  for (const [i, item] of items.entries()) {
    try { await send(item); told.push({ item }); }
    catch (error) {
      if (!error.status || error.status >= 500 || error.status === 429) { left.push(...items.slice(i)); break; }
      told.push({ item, error }); if (error.status === 401 || error.status === 403) left.push(item);
    }
  }
  return { left, told };
}
