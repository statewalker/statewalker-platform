// The reports of run.ts as tables (Markdown):
//
//   node tests/set/report.ts reports/cellb-whole.json [reports/workerd-whole.json]

import { readFileSync } from "node:fs";
import type { Report } from "./measure.ts";
import { KINDS } from "./queries.ts";
import type { Answer } from "./tally.ts";

const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: (string | number)[][]) =>
  [row(head), row(head.map((_, i) => (i ? "---:" : "---"))), ...rows.map(row), ""].join("\n");
const mb = (bytes: number) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0);
const ms = (n: number) => n.toFixed(n < 10 ? 1 : 0);
const percent = (share: number) => `${(share * 100).toFixed(1).replace(/\.0$/, "")}%`;
const time = (s: number) =>
  s < 90 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;

const found = (a: Answer) => [percent(a.top), percent(a.ten)];

for (const file of process.argv.slice(2)) {
  const report = JSON.parse(readFileSync(file, "utf8")) as Report;
  console.log(`## ${report.host}\n`);
  console.log(
    table(
      ["Step", "Time", "Processor", "Memory, idle", "at most", "What"],
      report.steps.map((s) => [
        s.step,
        time(s.time),
        time(s.cpu),
        `${Math.round(s.idle)} MB`,
        `${Math.round(s.peak)} MB`,
        Object.entries(s.what)
          .map(([name, n]) => (name === "bytes" ? `${mb(n)} MB` : `${n} ${name}`))
          .join(", "),
      ]),
    ),
  );
  const last = report.steps.at(-1)?.volume;
  if (last)
    console.log(
      table(
        ["Kept", "MB"],
        Object.entries(last).map(([name, bytes]) => [name, mb(bytes)]),
      ),
    );
  console.log(
    table(
      ["Search", "Ways", "In", "First", "Median", "95%", "CPU", "Memory", "Found first", "in ten"],
      report.searches.map(({ kind, ways, under, answer: a, peak }) => [
        kind,
        ways,
        under,
        `${ms(a.first)} ms`,
        `${ms(a.median)} ms`,
        `${ms(a.slow)} ms`,
        `${ms(a.cpu)} ms`,
        `${Math.round(peak)} MB`,
        ...found(a),
      ]),
    ),
  );
  console.log(
    table(
      ["Index alone", "Queries", "Median", "95%", "CPU", "Found first", "in ten"],
      KINDS.map((kind) => {
        const a = report.alone[kind];
        return [
          kind,
          a.queries,
          `${ms(a.median)} ms`,
          `${ms(a.slow)} ms`,
          `${ms(a.cpu)} ms`,
          ...found(a),
        ];
      }),
    ),
  );
  console.log("Files:", JSON.stringify(report.states));
  console.log("Words recognized:", percent(report.recognized.all));
  console.log("Recognized again with nothing changed:", report.again.recognized);
  if (report.wrong.length) console.log("Not as expected:\n", report.wrong.join("\n "));
}
