// One register for everything a user is waiting for. A new kind of case is one line in CASES and one entry in openCases below.
// Nobody types into this list: it is read from what happened, so a late answer cannot be tidied away.
import type { Appeal } from "./guardian.ts";
import { DAY } from "./policy.ts";
import type { Stuck, Theft } from "./room.ts";

export type Owner = "lender" | "guardian" | "technician" | "bank" | "driver";
/** days = how long the owner has. law = where the number comes from. Where no rule exists, the number is ours and says so. */
export const CASES = {
  answer: { name: "Appeal, the lender's answer", owner: "lender", days: 2, law: "Mohar's own rule" },
  decision: { name: "Appeal, the guardian's decision", owner: "guardian", days: 7, law: "Mohar's own rule" },
  repair: { name: "Broken battery", owner: "technician", days: 7, law: "Mohar's own rule" },
  payment: { name: "Money stuck at a bank", owner: "bank", days: 5, law: "RBI, 20 September 2019" },
  papers: { name: "Papers after the last payment", owner: "lender", days: 30, law: "RBI, 13 September 2023" },
  theft: { name: "Stolen machine", owner: "driver", days: null, law: "No deadline" },
} as const satisfies Record<string, { name: string; owner: Owner; days: number | null; law: string }>;
export type CaseKind = keyof typeof CASES;
export type Case = { no: string; kind: CaseKind; name: string; owner: Owner; law: string; pack: string; opened: number; due: number | null; closed: number | null; outcome: string; late: boolean };
type Machine = { id: string; faultAt?: number | null; repairedAt?: number | null; closedAt?: number | null; papersAt?: number | null };

export function register(o: { now: number; appeals: Appeal[]; stuck: Stuck[]; thefts: Theft[]; machines: Iterable<Machine>; number: (key: string) => string }): Case[] {
  const list: Case[] = [];
  const add = (kind: CaseKind, key: string, pack: string, opened: number, closed: number | null, outcome = "") => {
    const { name, owner, law, days } = CASES[kind], due = days === null ? null : opened + days * DAY;
    list.push({ no: o.number(`${kind}/${key}`), kind, name, owner, law, pack, opened, due, closed, outcome, late: due !== null && (closed ?? o.now) > due });
  };
  for (const a of o.appeals) {
    add("answer", a.id, a.pack, a.at, a.answer?.at ?? a.ruling?.at ?? null, a.answer ? "Answered" : a.ruling ? "Decided without an answer" : "");
    add("decision", a.id, a.pack, a.at, a.ruling?.at ?? null, !a.ruling ? "" : a.ruling.days ? `${a.ruling.days} day(s) not counted` : `The ${a.ruling.favour === "user" ? "user" : "lender"} was right`);
  }
  for (const x of o.stuck) add("payment", x.id, x.pack, x.at, x.state === "arrived" || x.state === "returned" ? x.endedAt : null, x.state === "arrived" ? "Arrived and counted" : x.state === "returned" ? "Sent back to the driver" : "");
  for (const x of o.thefts) add("theft", x.id, x.pack, x.at, x.backAt, x.backAt ? "Back with its user" : "");
  for (const m of o.machines) {
    if (m.faultAt) add("repair", `${m.id}/${m.faultAt}`, m.id, m.faultAt, m.repairedAt ?? null, m.repairedAt ? "Repaired" : "");
    if (m.closedAt) add("papers", m.id, m.id, m.closedAt, m.papersAt ?? null, m.papersAt ? "Handed over" : "");
  }
  return list.sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || (a.due ?? Infinity) - (b.due ?? Infinity) || b.opened - a.opened);
}
