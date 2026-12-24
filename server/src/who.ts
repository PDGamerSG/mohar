// Who is behind the work that runs right now. The log asks this for every entry, so no caller can forget to say it.
import { AsyncLocalStorage } from "node:async_hooks";

const now = new AsyncLocalStorage<{ room: string; id: string } | null>();
/** The number of a member of staff, or "API" for the lender's own software. Null when nobody at this lender did it.
 *  Work for one lender can write into another lender's log, and that log must not learn who it was. */
export const who = (room: string) => { const x = now.getStore(); return x && x.room === room ? x.id : null; };
export const by = <T>(room: string, id: string | null, work: () => T): T => now.run(id === null ? null : { room, id }, work);
