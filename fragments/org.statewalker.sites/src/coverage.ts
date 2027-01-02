// How much of its files a site uses, and how much of it they support: what a measurement found
// (measure.ts), kept in `.site/coverage.json` beside the pages, the figures made of it, and the
// report, `coverage-report.md`. The figures are worked out from what was found and the site as it
// is now: what changed since is told as not measured, never counted. A fact ticked in the report is
// one the site need not have.

import { linkTo } from "./addresses.js";
import { oursOf } from "./also.js";
import { CONTENTS, type Contents, type Topic } from "./contents.js";
import type { Corpus, PassageOf } from "./corpus.js";
import { escaped, type Fact, keptBlocks, quoteOf, says, unescaped } from "./page.js";
import { each, has, maybe, num, record, type SiteState, statementsOf, str } from "./state.js";
import type { Say } from "./texts.js";
import { claimOf, codeCheck, quotedOf } from "./verify.js";
import { Finder, hashOf, plain } from "./words.js";

/** The most letters a measurement reads: some 700 requests; the files after it are told as unread. */
export const READ_LETTERS = 2_000_000;
/** Facts told in the report, of each part. */
const TOLD = 1000;
/** Sentences of the site a fact is looked for in. */
const NEAR = 5;
/** Passages a person's paragraph is checked against. */
const PASSAGES = 4;

export interface Coverage {
  version: 1;
  /** What each passage read states, by the passage's fingerprint. */
  read: Record<string, { statement: string; quote: string }[]>;
  /** The topics the facts were sorted into (`topicsKey`). */
  topics: string;
  /** By fact: its topic's key, or none and what it is about. */
  sorted: Record<string, { topic?: string; subject?: string }>;
  /** By claim of the site: whether the files support it. */
  judged: Record<string, { ok: boolean; reason: string }>;
  /** By fact: the sentences it was looked for in (their fingerprint), and whether one says it. */
  used: Record<string, { near: string; in: boolean }>;
  /** The facts ticked as not needed. */
  skip: string[];
  /** When it was measured to the end. */
  at?: number;
  run?: { job: string; tries: number /** What the model gave no answer to. */; skipped: string[] };
}

export const emptyCoverage = (): Coverage => ({
  version: 1,
  read: {},
  topics: "",
  sorted: {},
  judged: {},
  used: {},
  skip: [],
});

const flag = (v: unknown) => typeof v === "boolean";
const shape = has({
  version: (v) => v === 1,
  read: record(each(has({ statement: str, quote: str }))),
  topics: str,
  sorted: record(has({ topic: maybe(str), subject: maybe(str) })),
  judged: record(has({ ok: flag, reason: str })),
  used: record(has({ near: str, in: flag })),
  skip: each(str),
  at: maybe(num),
  run: maybe(has({ job: str, tries: num, skipped: each(str) })),
});

/** A member may have changed the file: one that does not read as it should counts for nothing. */
export function readCoverage(text: string): Coverage {
  try {
    const kept: unknown = JSON.parse(text);
    if (shape(kept)) return kept as Coverage;
  } catch {
    // none
  }
  return emptyCoverage();
}

export const topicsOf = (contents: Contents) =>
  contents.pages.flatMap((page) => page.topics.map((topic) => ({ page, topic })));
export const topicsKey = (contents: Contents) =>
  hashOf(JSON.stringify(topicsOf(contents).map(({ topic }) => topic.key)));

/** The passages a measurement reads, each once. */
export function passagesOf(corpus: Corpus): PassageOf[] {
  const passages = new Map<string, PassageOf>();
  let letters = 0;
  for (const p of corpus.passages) {
    if (passages.has(p.hash)) continue;
    letters += p.piece.text.length;
    if (letters > READ_LETTERS) break;
    passages.set(p.hash, p);
  }
  return [...passages.values()];
}

/** The facts of a passage, as those of a page are; the same said twice in a file is one. */
export function factsIn({ path, piece, hash }: PassageOf, coverage: Coverage): Fact[] {
  return (coverage.read[hash] ?? []).map(({ statement, quote }) => ({
    id: hashOf(`${path}\n${plain(quote)}\n${plain(statement)}`),
    statement,
    quote,
    path,
    section: piece.section,
    place: piece.place,
  }));
}

/** Something the site says: a statement written from its files, or a person's paragraph. */
export interface Claim {
  id: string;
  file: string;
  text: string;
  quotes: { path: string; text: string; heads?: string[] }[];
  note?: string;
  /** What code already found wrong with it. */
  wrong?: string;
}

/** What the site's pages say now, and how many of their statements rest on words that are gone: a
 * page out of date, whose statements are not repeated, as a reader may not open their file any more. */
export async function claimsOf(o: {
  contents: Contents;
  state: SiteState;
  corpus: Corpus;
  read(file: string): Promise<string | undefined>;
  /** The heading of a page's sources. */
  sources: string;
}): Promise<{ claims: Claim[]; gone: number }> {
  let gone = 0;
  const claims = new Map<string, Claim>();
  const add = (claim: Omit<Claim, "id">) => {
    const id = hashOf(JSON.stringify([claim.file, claim.text, claim.quotes, claim.wrong ?? ""]));
    claims.set(id, { ...claim, id });
  };
  for (const { file } of o.contents.pages) {
    const text = await o.read(file);
    const page = o.state.pages[file];
    if (text === undefined) continue;
    const saved = page?.saved;
    const own = keptBlocks(text, oursOf(page), saved?.sources ?? o.sources).filter(says);
    const facts = new Map(Object.entries(page?.facts ?? {}));
    const shown = unescaped(text);
    for (const statement of (saved?.written ?? []).flatMap(([, w]) => statementsOf(w))) {
      // one a person took out, or changed the paragraph of, is no longer the site's
      const words = unescaped(escaped(statement.text));
      if (!shown.includes(words) || own.some((k) => unescaped(k.text).includes(words))) continue;
      if (statement.facts.some((id) => !facts.get(id) || !o.corpus.stands(facts.get(id) as Fact))) {
        gone++;
        continue;
      }
      const wrong = codeCheck(statement, facts, o.corpus.stands, o.corpus.heads);
      add({ file, ...claimOf(statement, facts, o.corpus.heads), ...(wrong && { wrong }) });
    }
    for (const { text } of own)
      add({
        file,
        text,
        quotes: o.corpus.finder
          .find(text, PASSAGES)
          .map(({ item: { path, piece } }) =>
            quotedOf({ path, quote: piece.text }, o.corpus.heads({ path, section: piece.section })),
          ),
      });
  }
  return { claims: [...claims.values()], gone };
}

/** The sentences of the site nearest to a fact, and their fingerprint. */
export function nearest(claims: readonly Claim[]) {
  const finder = new Finder(claims, (c) => c.text);
  return (fact: Fact) => {
    const near = finder.find(`${fact.statement} ${fact.quote}`, NEAR).map(({ item }) => item.text);
    return { near, key: hashOf(JSON.stringify(near)) };
  };
}

export interface Figures {
  /** Claims of the site, and those its files do not support. */
  supported: number;
  unsupported: { claim: Claim; reason: string }[];
  /** Facts about its topics: in the site, left out, and ticked as not needed. */
  used: number;
  left: { fact: Fact; page: string; topic: Topic }[];
  skipped: Fact[];
  /** Facts of no topic, by what they are about, the largest first. */
  others: { subject: string; facts: Fact[] }[];
  /** What changed since, or got no answer. */
  unmeasured: number;
}

export function figuresOf(
  coverage: Coverage,
  o: { contents: Contents; corpus: Corpus; claims: readonly Claim[]; gone: number },
): Figures {
  const figures: Figures = {
    supported: 0,
    unsupported: [],
    used: 0,
    left: [],
    skipped: [],
    others: [],
    unmeasured: o.gone,
  };
  for (const claim of o.claims) {
    const verdict = claim.wrong ? { ok: false, reason: claim.wrong } : coverage.judged[claim.id];
    if (!verdict) figures.unmeasured++;
    else if (verdict.ok) figures.supported++;
    else figures.unsupported.push({ claim, reason: verdict.reason });
  }
  const topics = new Map(topicsOf(o.contents).map((t) => [t.topic.key, t]));
  const skip = new Set(coverage.skip);
  const near = nearest(o.claims);
  const others = new Map<string, Figures["others"][number]>();
  const seen = new Set<string>();
  for (const passage of passagesOf(o.corpus)) {
    if (!Object.hasOwn(coverage.read, passage.hash)) figures.unmeasured++;
    for (const fact of factsIn(passage, coverage)) {
      if (seen.has(fact.id)) continue;
      seen.add(fact.id);
      const sorted = coverage.sorted[fact.id];
      const at = sorted?.topic === undefined ? undefined : topics.get(sorted.topic);
      if (!sorted || (sorted.topic !== undefined && !at)) figures.unmeasured++;
      else if (!at) {
        const subject = sorted.subject ?? "";
        const group = others.get(plain(subject)) ?? { subject, facts: [] };
        others.set(plain(subject), group);
        group.facts.push(fact);
      } else {
        const looked = coverage.used[fact.id];
        if (looked?.near !== near(fact).key) figures.unmeasured++;
        else if (looked.in) figures.used++;
        else if (skip.has(fact.id)) figures.skipped.push(fact);
        else figures.left.push({ fact, page: at.page.file, topic: at.topic });
      }
    }
  }
  figures.others = [...others.values()].sort((a, b) => b.facts.length - a.facts.length);
  return figures;
}

export interface Shares {
  precision?: number;
  recall?: number;
  f1?: number;
}
/** The shares, from 0 to 1; none where there is nothing to count. */
export function sharesOf({ supported, unsupported, used, left }: Figures): Shares {
  const share = (n: number, others: number) => (n + others ? n / (n + others) : undefined);
  const precision = share(supported, unsupported.length);
  const recall = share(used, left.length);
  if (precision === undefined || recall === undefined)
    return {
      ...(precision !== undefined && { precision }),
      ...(recall !== undefined && { recall }),
    };
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}
/** "All" is said only of all, and "none" of none. */
export const percent = (share: number) =>
  share === 0 || share === 1 ? share * 100 : Math.min(99, Math.max(1, Math.round(share * 100)));

/** What does not stand in the site's files any more, for all its readers, is forgotten. */
export function prune(coverage: Coverage, corpus: Corpus, claims: readonly Claim[]): void {
  const facts = new Set<string>();
  const passages = new Map(corpus.passages.map((p) => [p.hash, p]));
  for (const hash of Object.keys(coverage.read)) {
    const passage = passages.get(hash);
    if (!passage) delete coverage.read[hash];
    else for (const fact of factsIn(passage, coverage)) facts.add(fact.id);
  }
  // a subject named after what is gone may tell of it: the others that have it are sorted anew
  const named = new Set(
    Object.entries(coverage.sorted).flatMap(([id, s]) =>
      !facts.has(id) && s.subject ? [plain(s.subject)] : [],
    ),
  );
  for (const [id, s] of Object.entries(coverage.sorted))
    if (s.subject && named.has(plain(s.subject))) delete coverage.sorted[id];
  for (const kept of [coverage.sorted, coverage.used] as Record<string, unknown>[])
    for (const id of Object.keys(kept)) if (!facts.has(id)) delete kept[id];
  const said = new Set(claims.map((c) => c.id));
  for (const id of Object.keys(coverage.judged)) if (!said.has(id)) delete coverage.judged[id];
  coverage.skip = coverage.skip.filter((id) => facts.has(id));
}

// ---- the report ------------------------------------------------------------------------------

/** A fact's line in the report, by which its tick is found again. */
const lineOf = (fact: Fact, folder: string) =>
  `${escaped(fact.statement)} ([${escaped(fact.path)}](${linkTo(folder, fact.path)}))`;

/** Takes over what a person ticked in the report, or no longer does. */
export function takeTicks(
  coverage: Coverage,
  report: string | undefined,
  facts: readonly Fact[],
  folder: string,
): void {
  const ticks = new Map<string, boolean>();
  for (const [, mark, line] of (report ?? "").matchAll(/^- \[([ xX])\] (.*)$/gm))
    ticks.set(unescaped((line as string).trimEnd()), mark !== " ");
  const skip = new Set(coverage.skip);
  for (const fact of facts) {
    const tick = ticks.get(unescaped(lineOf(fact, folder)));
    if (tick) skip.add(fact.id);
    else if (tick === false) skip.delete(fact.id);
  }
  coverage.skip = [...skip];
}

export function renderCoverage(o: {
  title: string;
  folder: string;
  contents: Contents;
  figures: Figures;
  /** Files, or parts of them, it did not read. */
  unread: readonly string[];
  say: Say;
}): string {
  const { figures, folder, say } = o;
  const { precision, recall, f1 } = sharesOf(figures);
  const shown = (share?: number) => (share === undefined ? "–" : `${percent(share)}%`);
  const claims = figures.supported + figures.unsupported.length;
  const facts = figures.used + figures.left.length;
  const titles = new Map(o.contents.pages.map((p) => [p.file, p.title]));
  const pageLink = (file: string) =>
    `[${escaped(titles.get(file) ?? file)}](${encodeURIComponent(file)})`;
  const item = (tick: string) => (fact: Fact) =>
    `- [${tick}] ${lineOf(fact, folder)}  \n  “${escaped(quoteOf(fact))}”`;
  const row = (name: string, share: number | undefined, text: string) =>
    `| ${name} | ${shown(share)} | ${text} |`;
  const blocks = [
    `# ${escaped(say("coverage.title", { site: o.title }))}`,
    `[${escaped(o.title)}](${CONTENTS})`,
    [
      `| ${say("coverage.figure")} | | |`,
      "| --- | --- | --- |",
      row(
        say("coverage.precision"),
        precision,
        say("coverage.precision.text", { count: figures.supported, all: claims }),
      ),
      row(
        say("coverage.recall"),
        recall,
        say("coverage.recall.text", { count: figures.used, all: facts }),
      ),
      row(say("coverage.f1"), f1, say("coverage.f1.text")),
    ].join("\n"),
    say("coverage.limit"),
  ];
  if (figures.unmeasured)
    blocks.push(`**${say("coverage.unmeasured", { count: figures.unmeasured })}**`);

  blocks.push(`## ${say("coverage.left")}`);
  if (!figures.left.length) blocks.push(say("coverage.left.none"));
  else blocks.push(say("coverage.left.text"));
  const left = figures.left.slice(0, TOLD);
  for (const { page, topic } of topicsOf(o.contents)) {
    const own = left.filter((l) => l.topic.key === topic.key);
    if (!own.length) continue;
    const section = topic.depth ? `: ${escaped(topic.title)}` : "";
    blocks.push(
      `### ${pageLink(page.file)}${section}`,
      own.map(({ fact }) => item(" ")(fact)).join("\n"),
    );
  }
  const more = (all: number) => {
    if (all > TOLD) blocks.push(say("coverage.more", { count: all - TOLD }));
  };
  more(figures.left.length);

  if (figures.others.length) {
    blocks.push(`## ${say("coverage.others")}`, say("coverage.others.text"));
    for (const { subject, facts } of figures.others.slice(0, 50))
      blocks.push(
        `- **${escaped(subject || say("coverage.others.unnamed"))}** (${facts.length})\n${facts
          .slice(0, 3)
          .map((f) => `  - ${lineOf(f, folder)}`)
          .join("\n")}`,
      );
  }
  if (figures.unsupported.length)
    blocks.push(
      `## ${say("coverage.unsupported")}`,
      figures.unsupported
        .map(
          ({ claim, reason }) =>
            `- ${pageLink(claim.file)}: ${escaped(claim.text)}  \n  ${escaped(reason)}`,
        )
        .join("\n"),
    );
  if (figures.skipped.length) {
    blocks.push(
      `## ${say("coverage.skipped")}`,
      figures.skipped.slice(0, TOLD).map(item("x")).join("\n"),
    );
    more(figures.skipped.length);
  }
  if (o.unread.length)
    blocks.push(
      `## ${say("report.unread")}`,
      o.unread.map((path) => `- [${escaped(path)}](${linkTo(folder, path)})`).join("\n"),
    );
  return `${blocks.join("\n\n")}\n`;
}
