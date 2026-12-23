// Drawings shared by the pages. These strings are fixed, so they may be set as markup.
export const RICK = `<path class="roof" d="M-134-150q0-18 18-18H52q20 0 30 16l6 12h-222z"/><path class="fringe" d="M-134-140h222v5l-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7z"/><path class="post" d="M-124-138v60M-22-138v66M82-140l16 50"/><g class="people"><path class="shirt2" d="M-92-72v-26q0-14 15-14t15 14v26z"/><circle class="skin" cx="-77" cy="-122" r="11"/><path class="hair" d="M-88-122a11 11 0 0 1 22-2q-8-5-22 2z"/><path class="shirt" d="M-2-68v-30q0-14 16-14 14 0 15 13l33 8-2 8-33-3v18z"/><circle class="skin" cx="16" cy="-122" r="11"/><path class="hair" d="M5-122a11 11 0 0 1 22-3q-9-4-22 3z"/></g><path class="seat" d="M-122-104q8-2 10 8l4 24h52v10h-66zM-10-72h46v10h-46z"/><path class="body" d="M-130-78h16v24h84v-8h72l12 20h2l4-50h38q14 4 19 32l3 26H-130z"/><path class="stripe" d="M-130-46h249l1 8h-250z"/><path class="bar" d="M58-94l10-8M62-92v-20"/><circle class="light" cx="112" cy="-72" r="7"/><g class="wheel" transform="translate(-84 -19)"><g><circle r="19"/><path d="M-13 0h26M0-13v26"/></g></g><g class="wheel" transform="translate(94 -19)"><g><circle r="19"/><path d="M-13 0h26M0-13v26"/></g></g>`;
export const BATT = `<rect x="-66" y="-68" width="62" height="32" rx="4"/><path d="M-33-64l-9 13h8l-3 11 11-14h-8l4-10z"/>`;
export const MACHINES = {
  pump: `<path class="field" d="M-120 0q30-26 60 0 30-26 60 0 30-26 60 0 30-26 60 0v14h-240z"/><path class="panel2" d="M-104-70l70-34 22 40-70 34z"/><path class="ln" d="M-58-44v44"/><path class="metal" d="M14 0v-66h34v-14h40v18H62V0z"/><path class="water" d="M84-62q16 6 16 60"/>`,
  meter: `<path class="wall" d="M-86 0v-96L0-150l86 54V0z"/><rect class="case" x="-36" y="-92" width="72" height="76" rx="6"/><rect class="lcd" x="-26" y="-82" width="52" height="24"/><circle class="dial" cy="-36" r="11"/>`,
  custom: `<rect class="case" x="-70" y="-110" width="140" height="110" rx="6"/><rect class="lcd" x="-54" y="-94" width="64" height="30"/><circle class="dial" cx="42" cy="-79" r="13"/><path class="ln" d="M-54-44h108M-54-26h108"/>`,
  care: `<path class="bed" d="M-110 0v-86h10v44H60v42H50v-22h-150V0z"/><path class="sheet" d="M-62-42q8-24 40-22l82 6v16z"/><circle class="skin" cx="-78" cy="-56" r="13"/><rect class="case" x="74" y="-78" width="40" height="78" rx="6"/><path class="tube" d="M74-60Q20-120-70-58"/><circle class="dial" cx="94" cy="-56" r="9"/>`,
};
/** A small picture of one machine in its present state. */
export function picture(kind, { on, moving, sealed, label }) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", "svg"), vehicle = kind === "battery";
  e.setAttribute("viewBox", vehicle ? "-170 -182 340 200" : "-150 -164 300 182"); e.setAttribute("role", "img"); e.setAttribute("aria-label", label);
  e.setAttribute("class", `pic ${vehicle ? "" : `mach ${kind}`} ${on ? "on" : ""} ${moving ? "moving" : ""} ${sealed ? "sealed" : ""}`);
  e.innerHTML = vehicle ? `<path class="ground" d="M-900 0h1800v18h-1800z"/><path class="lane" d="M-900 9h2000"/><g class="bob">${RICK}<g class="batt">${BATT}</g></g>` : `<path class="ground" d="M-900 0h1800v18h-1800z"/>${MACHINES[kind]}`;
  return e;
}
