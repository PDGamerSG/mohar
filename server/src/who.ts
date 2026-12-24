// Who is behind the work that runs right now. The log asks this for every entry, so no caller can forget to say it.
import { AsyncLocalStorage } from "node:async_hooks";

const now = new AsyncLocalStorage<string | null>();
/** The number of a member of staff, or "API" for the lender's own software. Null when nobody at the lender did it. */
export const who = () => now.getStore() ?? null;
export const by = <T>(id: string | null, work: () => T): T => now.run(id, work);
