// The verification report, `verification.md` of the site's folder: how much was checked and how,
// what was rewritten or removed and why, what disagrees, what people wrote that the files do not
// support, and some statements picked at random for a person to check.

import { linkTo } from "./addresses.js";
import { CONTENTS, type Contents } from "./contents.js";
import { escaped, type Fact, quoteOf } from "./page.js";
import { type Change, type SiteState, statementsOf } from "./state.js";
import type { Say } from "./texts.js";
import { hashOf } from "./words.js";

/** How many statements a person is asked to check. */
export const SAMPLE = 20;

export function renderReport(o: {
  title: string;
  folder: string;
  contents: Contents;
  state: SiteState;
  /** The pages that are not up to date, each with why. */
  waiting: { file: string; title: string; why: string }[];
  unread: readonly string[];
  /** Whether a fact's file still holds its words, for every reader of the site. */
  stands(fact: Fact): boolean;
  say: Say;
}): string {
  const { contents, folder, state, say } = o;
  const titles = new Map(contents.pages.map((p) => [p.file, p.title]));
  const pageLink = (file: string) =>
    `[${escaped(titles.get(file) ?? file)}](${encodeURIComponent(file)})`;
  const pages = contents.pages.flatMap(({ file }) => {
    const record = state.pages[file];
    return record ? [{ file, record }] : [];
  });
  // what no longer stands is not repeated here: a reader may not open its file any more
  const all = pages.flatMap(({ file, record }) =>
    (record.saved?.written ?? []).flatMap(([, w]) =>
      statementsOf(w).map((statement) => ({ file, record, statement })),
    ),
  );
  const statements = all.filter(({ record, statement }) =>
    statement.facts.every((id) => record.facts[id] && o.stands(record.facts[id])),
  );
  const gone = new Set(
    pages.filter((p) => !Object.values(p.record.facts).every(o.stands)).map((p) => p.file),
  );
  const told = pages.filter((p) => !gone.has(p.file));
  const blocks = [
    `# ${escaped(say("report.title", { site: o.title }))}`,
    `[${escaped(o.title)}](${CONTENTS})`,
    say("report.summary", {
      statements: statements.length,
      pages: new Set(statements.map((s) => s.file)).size,
    }),
    say("report.limit"),
  ];
  const changed = (c: Change) =>
    c.to === undefined
      ? `- **${say("report.removed")}**: ${escaped(c.from)}  \n  ${escaped(c.reason)}`
      : `- **${say("report.rewritten")}**: ${escaped(c.from)}  \n  ${escaped(c.reason)}  \n  ${escaped(c.to)}`;

  blocks.push(`## ${say("report.changes")}`);
  const changes = told.flatMap(({ file, record }) => {
    const charts = record.charts?.dropped ?? [];
    const all = [
      ...record.changes,
      ...charts.map((c) => ({ from: c.title, reason: c.reason })),
      ...(record.flow?.dropped ?? []).map((s) => ({
        from: `${s.from} → ${s.to}: ${s.does}`,
        reason: s.reason,
      })),
    ];
    return all.length ? [{ file, all }] : [];
  });
  if (!changes.length) blocks.push(say("report.changes.none"));
  for (const { file, all } of changes)
    blocks.push(`### ${pageLink(file)}`, all.map(changed).join("\n"));

  blocks.push(`## ${say("report.conflicts")}`);
  const conflicts = state.conflicts.filter((c) =>
    [c.a.file, c.b.file].every((file) => titles.has(file) && !gone.has(file)),
  );
  if (!conflicts.length) blocks.push(say("report.conflicts.none"));
  for (const { a, b, reason } of conflicts)
    blocks.push(
      `- ${pageLink(a.file)}: ${escaped(a.text)}\n- ${pageLink(b.file)}: ${escaped(b.text)}\n\n${escaped(reason)}`,
    );

  const yours = told.filter((p) => p.record.unsupported.length);
  if (yours.length) blocks.push(`## ${say("report.yours")}`);
  for (const { file, record } of yours)
    blocks.push(
      `### ${pageLink(file)}`,
      record.unsupported.map((u) => `- ${escaped(u.from)}  \n  ${escaped(u.reason)}`).join("\n"),
    );

  if (o.waiting.length)
    blocks.push(
      `## ${say("report.waiting")}`,
      o.waiting.map((w) => `- ${pageLink(w.file)}: ${escaped(w.why)}`).join("\n"),
    );
  if (o.unread.length)
    blocks.push(
      `## ${say("report.unread")}`,
      o.unread.map((path) => `- [${escaped(path)}](${linkTo(folder, path)})`).join("\n"),
    );

  // others each time, so that checking them again after each run says something of the whole
  const picked = statements
    .map((s) => ({ ...s, at: hashOf(`${state.checked ?? 0}\n${s.statement.text}`) }))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .slice(0, SAMPLE);
  if (picked.length)
    blocks.push(
      `## ${say("report.sample")}`,
      say("report.sample.text", { count: picked.length }),
      picked
        .map(({ file, record, statement }, i) => {
          const quotes = statement.facts.flatMap((id) => {
            const fact = record.facts[id];
            return fact
              ? [
                  `   - [${escaped(fact.path)}](${linkTo(folder, fact.path)}): “${escaped(quoteOf(fact))}”`,
                ]
              : [];
          });
          return [`${i + 1}. ${escaped(statement.text)} (${pageLink(file)})`, ...quotes].join("\n");
        })
        .join("\n"),
    );
  return `${blocks.join("\n\n")}\n`;
}
