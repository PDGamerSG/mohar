// An invented list of 1,000 loans, with twelve lines that are wrong in the ways real lists are wrong. The tests read the same list.
const FIRST = ["Asha", "Bilal", "Chandan", "Devi", "Farhan", "Geeta", "Hari", "Irfan", "Jaya", "Kiran", "Lata", "Manoj", "Nadia", "Omkar", "Preeti", "Qadir", "Ravi", "Seema", "Tarun", "Usha"], LAST = ["Kumar", "Devi", "Khan", "Singh", "Yadav", "Das", "Sharma", "Ansari", "Paswan", "Verma"];
/** now = seconds since 1970. Line 1 names the columns, so the first loan is on line 2. */
export function exampleList(now, size = 1000) {
  const date = (days) => new Date((now + 19800 + days * 86400) * 1000).toISOString().slice(0, 10), rows = [];
  for (let i = 0; i < size; i++) {
    const every = ["month", "month", "week", "day"][i % 4], total = 48000 + (i % 13) * 4500, instalment = { month: 4500, week: 1100, day: 170 }[every], step = { month: 30.44, week: 7, day: 1 }[every], done = 2 + (i % 6), behind = i % 7 === 3 ? 1 + (Math.floor(i / 7) % 5) : 0;
    // "behind" instalments were missed, so about one in seven is late.
    rows.push([`L-${10001 + i}`, i < 3 ? `DL-ER-060${i + 2}` : `UP-ER-${20001 + i}`, `${FIRST[i % 20]} ${LAST[Math.floor(i / 20) % 10]}`, total, instalment, every, date(-Math.floor(done * step) + 3), Math.min(total - instalment, Math.max(0, done - behind) * instalment)]);
  }
  const wrong = [[57, 3, "much"], [118, 6, "31/02/2026"], [203, 7, ""], [264, 1, "DL-ER-0412"], [331, 0, "1.00E+11"], [402, 2, "9876543210"], [468, 5, "sometimes"], [533, 7, 990000], [590, 4, 990000], [655, 1, ""], [801, 1, rows[800]?.[1]]];
  for (const [i, column, value] of wrong) if (rows[i]) rows[i][column] = value;
  return ["loan,machine,driver,total,instalment,every,first due,paid", ...rows.map((r) => r.map((c) => (/[",]/.test(String(c)) ? `"${c}"` : c)).join(","))].join("\n");
}
