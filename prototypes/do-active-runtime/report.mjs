// Prints the report's tables from results/*.json.
import { readFileSync, existsSync } from "node:fs";
const RUNS = [
  ["workerd", "results/workerd.json", ["idle", "restart"]],
  ["CellB Node", "results/cellb-node.json", ["idle", "restart"]],
  ["CellB Bun", "results/cellb-bun.json", ["idle", "restart"]],
  ["CellB browser", "results/cellb-browser.json", ["idle", "restart"]],
  ["CellB browser fragment host", "results/cellb-browser-fragment-host.json", ["reload"]],
];
const name = (r) => `${{ eager: "A", lazy: "B" }[r.wiring]} ${r.placement}`;
console.log("| Runtime | Sleep | Variant | Reactivated | Wake ms (calls) | First request ms | Calls by first read |");
console.log("|---|---|---|---|---|---|---|");
for (const [label, file, modes] of RUNS) {
  if (!existsSync(file)) continue;
  const o = JSON.parse(readFileSync(file, "utf8"));
  for (const m of modes) {
    if (!o[m]) continue;
    for (const r of o[m].results)
      console.log(`| ${label} | ${m} | ${name(r)} | ${r.woke && r.works ? "yes" : r.woke ? "**woke, data lost**" : "no"} | ${r.after.wake?.ms ?? "–"} (${r.after.wake?.callsDuringWake ?? "–"}) | ${r.after.firstRequestMs ?? "–"} | ${r.after.callsAtFirstRequest ?? "–"} |`);
  }
}
for (const [label, file] of RUNS) {
  if (!existsSync(file)) continue;
  const o = JSON.parse(readFileSync(file, "utf8"));
  console.log(`\n${label}: ${o.runtime}; host ${JSON.stringify(o.host ?? o.first ?? {}).slice(0, 200)}; client ${JSON.stringify(o.client ?? "")}`);
  if (o.probes) for (const [k, v] of Object.entries(o.probes)) console.log(`  ${k}: ${JSON.stringify(v).slice(0, 160)}`);
}
