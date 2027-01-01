// Writing a site, one request of the model at a time. For each page: its topics' evidence is
// searched and judged; if it is another than the page was written from, each topic is written from
// its evidence alone, its statements are checked by code, then by a request that sees only them and
// their sources, then as a section; those that fail are written again once, and removed if they fail
// again; the page is saved. Then the statements of the pages written are compared with those of the
// others, and the report is written. Where it stands is kept after each request (state.ts), so a
// job stopped anywhere goes on from there.

import type { ModelApi } from "@statewalker/system.agents/api";
import { alsoLine, oursOf, pagesLinked } from "./also.js";
import type { WriteParams } from "./api.js";
import { CHARTS, chartOf, type DataFolder, headOf, keepCopy, type PageCharts } from "./charts.js";
import { type CommitNow, settle } from "./commits.js";
import type { Contents, SitePage, Topic } from "./contents.js";
import type { Corpus, PassageOf, SitePlace } from "./corpus.js";
import { bare, namesOf, type PageFlow, STEPS, wrongStep } from "./diagrams.js";
import {
  blockHashes,
  type Fact,
  type Kept,
  keptBlocks,
  type PageTexts,
  renderPage,
  type Statement,
  sameHeading,
  says,
  type Written,
} from "./page.js";
import * as prompts from "./prompts.js";
import type { Repository } from "./repository.js";
import {
  type Draft,
  emptyPage,
  type PageRecord,
  type Run,
  type SiteState,
  statementsOf,
  takeBack,
} from "./state.js";
import { claimOf, codeCheck, quotedOf } from "./verify.js";
import { alike, Finder, hashOf, plain, termsOf } from "./words.js";

/** Passages judged in one request, and how many times more is searched for a topic. */
const PASSAGES = 8;
const ROUNDS = 3;
/** The most facts one topic is written from, unless a person asked for more, and those of one
 * request: what is written of more does not fit in an answer. */
const FACTS = 60;
/** The sentences before it on its page that a topic is written after. */
const BEFORE = 60;
/** Statements judged in one request. */
const CLAIMS = 12;
/** A request is tried this often, and a run goes on over this many failed pages in a row. */
const TRIES = 2;
const FAILURES = 3;
/** Pairs of statements compared in one request, the most of a run, and the words they share. */
const PAIRS = 20;
const MAX_PAIRS = 200;
/** The words two sentences share that speak of the same. */
export const SHARED = 3;
/** The tables a page's charts are chosen from, and the sentences of a topic beside them. */
const TABLES = 6;
const SAID = 12;
/** The names of code a page speaks of, at least, to look for a flow in it. */
const NAMED = 3;
/** A person's paragraphs judged in one request. */
const OWN = 4;

/** Why a sentence that stands is written again. */
const LEANS = "It can't be understood since another sentence was taken out.";
const repeats = (first: string) => `It says again what another sentence says: “${first}”`;

export interface RunOptions {
  site: SitePlace;
  contents: Contents;
  corpus: Corpus;
  state: SiteState;
  params: WriteParams;
  model: ModelApi;
  /** Who it is for, recorded with the model's usage. */
  caller: string;
  texts: PageTexts;
  /** The most pages a run started by a change writes. */
  limit: number;
  read(file: string): Promise<string | undefined>;
  save(file: string, text: string): Promise<void>;
  /** The site's tables, where its pages may have charts: in a site of notebooks. */
  charts?: DataFolder;
  /** The files as a repository of code, when they are one: its pages may have diagrams. */
  repository?: Repository;
  /** The last commit of the files' project; none: it is no repository. */
  commit?(): Promise<CommitNow | undefined>;
  /** What a chart is called when the model's own title does not hold. */
  chartTitle(chart: { x: string; y: string; by?: string }): string;
  log(line: string): void;
}

/** The facts of a page's topic that still stand, the first found first. */
export function factsOf(record: PageRecord, topic: Topic, corpus: Corpus): Fact[] {
  return (record.topics[topic.key]?.facts ?? []).flatMap((id) => {
    const fact = record.facts[id];
    return fact && corpus.stands(fact) ? [fact] : [];
  });
}

/** What a page is written from: its topics, and the evidence of each. */
export const pageKey = (page: SitePage, record: PageRecord, corpus: Corpus) =>
  hashOf(
    JSON.stringify(
      page.topics.map((t) => [
        t.key,
        factsOf(record, t, corpus)
          .map((f) => f.id)
          .sort(),
        ...(record.topics[t.key]?.wanted?.length ? [record.topics[t.key]?.wanted] : []),
      ]),
    ),
  );

export function newRun(job: string, contents: Contents, params: WriteParams): Run {
  const pages = contents.pages.map((p) => p.file);
  return {
    job,
    pages: params.only ? pages.filter((p) => p === params.only) : pages,
    at: 0,
    phase: "gather",
    topic: 0,
    round: 0,
    searches: [],
    key: "",
    drafts: {},
    written: [],
    left: 0,
    tries: 0,
    failures: 0,
  };
}

/** One run's work: `step` until it answers "done". */
export class Writer {
  #o: RunOptions;
  #run: Run;

  constructor(o: RunOptions) {
    this.#o = o;
    this.#run = o.state.run as Run;
  }

  /** Works until one request was answered (or failed): whether the run is over. A request that
   * fails is tried again, then its page is left as it was; `throw`: no page gets an answer. */
  async step(): Promise<"more" | "done"> {
    for (;;) {
      const run = this.#run;
      const page = this.#page();
      try {
        const next = page ? await this.#onPage(page) : await this.#across();
        if (next === "again") continue;
        run.tries = 0;
        return next;
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        if (++run.tries < TRIES) return "more";
        run.tries = 0;
        if (!page) {
          // the comparison is not worth the pages that are written
          this.#o.log(`Not compared: ${error}`);
          run.pairs = [];
          continue;
        }
        const record = this.#record(page);
        takeBack(this.#o.state, await this.#o.read(page.file).catch(() => undefined));
        record.mark = "failed";
        record.error = error;
        this.#o.log(`${page.title}: ${error}`);
        this.#next();
        if (++run.failures >= FAILURES) throw e;
        return "more";
      }
    }
  }

  #page = (): SitePage | undefined => {
    const file = this.#run.pages[this.#run.at];
    if (file === undefined) return undefined;
    return this.#o.contents.pages.find((p) => p.file === file);
  };
  #record(page: SitePage): PageRecord {
    this.#o.state.pages[page.file] ??= emptyPage();
    return this.#o.state.pages[page.file] as PageRecord;
  }
  #about = (page: SitePage, topic: Topic): prompts.About => ({
    site: this.#o.contents.title || this.#o.site.name,
    page: page.title,
    topic,
  });

  #next(): void {
    const run = this.#run;
    Object.assign(run, { phase: "gather", topic: 0, round: 0, searches: [], drafts: {} });
    run.put = undefined;
    run.at++;
  }

  async #onPage(page: SitePage): Promise<"more" | "again"> {
    const run = this.#run;
    const topic = page.topics[run.topic];
    // its evidence went while it is written, and may be back before the end: the page lacks it
    if (run.phase !== "gather" && !["put", "yours"].includes(run.phase))
      if (run.key !== pageKey(page, this.#record(page), this.#o.corpus)) run.key = "";
    switch (run.phase) {
      case "charts":
        return this.#charts(page);
      case "flow":
        return this.#flow(page);
      case "gather":
        // a file of that name nobody wrote here is a person's: only asked for by itself
        if (!run.topic && !run.round && !this.#o.params.only && !this.#record(page).saved)
          if ((await this.#o.read(page.file)) !== undefined) {
            this.#next();
            return "again";
          }
        return topic ? this.#gather(page, topic) : this.#decide(page);
      case "save":
        return this.#save(page);
      case "put":
        return this.#put(page);
      case "yours":
        return this.#yours(page);
      default:
        if (topic) return this.#write(page, topic);
        run.phase = "charts";
        return "again";
    }
  }

  // ---- the evidence ----

  async #gather(page: SitePage, topic: Topic): Promise<"more" | "again"> {
    const { corpus, model, caller } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    record.topics[topic.key] ??= { searches: [], seen: [], facts: [] };
    const own = record.topics[topic.key] as PageRecord["topics"][string];
    const done = () => {
      run.topic++;
      run.round = 0;
      run.searches = [];
      return "again" as const;
    };
    if (run.round === 0) {
      // what its files no longer hold, or not for all its readers: judged anew if it comes back
      own.seen = own.seen.filter(corpus.has);
      own.facts = factsOf(record, topic, corpus).map((f) => f.id);
      const asked = [topic.title, topic.description ?? "", ...topic.context].join(" ");
      run.searches = [...new Set([asked, ...own.searches])];
    }
    const seen = new Set(own.seen);
    const found = new Map<string, PassageOf>();
    for (const search of run.searches)
      for (const { item } of corpus.finder.find(search, PASSAGES))
        if (!seen.has(item.hash)) found.set(item.hash, item);
    const passages = [...found.values()].slice(0, PASSAGES);
    if (!passages.length) return done();
    const known = factsOf(record, topic, corpus);
    const { facts, missing } = await prompts.gather(
      model,
      caller,
      this.#about(page, topic),
      known.map((f) => f.statement),
      passages.map(({ path, piece }) => ({ path, title: piece.title, text: piece.text })),
    );
    for (const { passage, statement, quote } of facts) {
      const { path, piece } = passages[passage] as PassageOf;
      const fact = { statement, quote, path, section: piece.section, place: piece.place };
      // the exact words, or it is no fact
      if (!corpus.stands(fact)) continue;
      const id = hashOf(`${path}\n${plain(quote)}`);
      record.facts[id] ??= { id, ...fact };
      if (!own.facts.includes(id)) own.facts.push(id);
    }
    own.seen.push(...passages.map((p) => p.hash));
    const more = missing.filter((m) => !own.searches.includes(m));
    own.searches.push(...more);
    if (++run.round >= ROUNDS) done();
    // what was found and not judged yet comes first, with what is searched next
    else if (found.size <= passages.length) run.searches = more;
    if (run.round && !run.searches.length) done();
    return "more";
  }

  /** What to do with a page whose evidence is known. */
  async #decide(page: SitePage): Promise<"more" | "again"> {
    const { corpus, params, limit, texts } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    record.mark = undefined;
    record.error = undefined;
    const { saved } = record;
    const text = await this.#o.read(page.file);
    const key = pageKey(page, record, corpus);
    const edited = text !== undefined && hashOf(text) !== saved?.hash;
    const current = !!saved && text !== undefined && saved.key === key;
    const empty = page.topics.every((t) => !factsOf(record, t, corpus).length);
    if (empty) record.mark = "nothing";
    await this.#recheck(record);
    // asked for facts it lacks, it is written even when it was given them before
    if (current && !params.only && !params.facts) {
      // written before its site had charts, or before their tables changed
      const looks = this.#o.charts && !record.charts && corpus.tables.size > 0;
      if (looks && !edited && !empty && params.mode !== "mark") {
        run.drafts = {};
        run.key = key;
        run.phase = "charts";
        return "again";
      }
      // another title, other charts: only they change
      if (!edited && saved) {
        const written = new Map(saved.written);
        const kept = this.#kept(record, text);
        this.#relink(record, kept);
        const again = this.#render(page, record, written, kept);
        if (hashOf(again) !== saved.hash) {
          run.put = { text: again, from: hashOf(text), before: { ...saved } };
          run.phase = "put";
          saved.hash = hashOf(again);
          saved.blocks = blockHashes(this.#render(page, record, written, []), texts.sources);
          saved.sources = texts.sources;
          return "more";
        }
      }
      this.#next();
      return "again";
    }
    if (params.mode === "mark" || (params.auto && (edited || run.written.length >= limit))) {
      if (params.mode !== "mark" && !edited) run.left++;
      record.mark = "outdated";
      this.#next();
      return "again";
    }
    run.topic = 0;
    run.key = key;
    run.phase = empty ? "save" : "write";
    if (empty) record.charts = record.flow = undefined;
    return "again";
  }

  // ---- its charts ----

  /** Leaves the charts of a page whose tables are no longer as they are drawn. */
  async #recheck(record: PageRecord): Promise<void> {
    const { charts, state } = this.#o;
    if (!charts) record.charts = undefined;
    const now: PageCharts["drawn"] = [];
    for (const chart of record.charts?.drawn ?? []) {
      const rows = await charts?.rows(chart.path);
      const read = rows ? chartOf(chart, rows) : "";
      if (typeof read === "string" || state.data?.[chart.data]?.path !== chart.path) {
        record.charts = undefined;
        return;
      }
      const { topic, path, data, title } = chart;
      now.push({ topic, path, data, title, ...read });
    }
    if (record.charts) record.charts.drawn = now;
  }

  /** Chooses the page's charts, then writes the page; one written already only gets them. */
  async #charts(page: SitePage): Promise<"more" | "again"> {
    const run = this.#run;
    const record = this.#record(page);
    const fresh = Object.keys(run.drafts).length > 0;
    let asked = false;
    if (this.#o.charts)
      try {
        const chosen = await this.#choose(page, record, this.#o.charts);
        record.charts = chosen.charts;
        asked = chosen.asked;
      } catch (e) {
        // a page is worth more than its charts
        if (run.tries + 1 < TRIES) throw e;
        this.#o.log(`${page.title}: no charts: ${e instanceof Error ? e.message : e}`);
        record.charts = { drawn: [], dropped: [] };
      }
    if (fresh) run.phase = "flow";
    else {
      // its title and charts are looked at again
      run.phase = "gather";
      run.topic = page.topics.length;
    }
    return asked ? "more" : "again";
  }

  /** Looks for a flow in what the page says of the code, then saves it. */
  async #flow(page: SitePage): Promise<"more" | "again"> {
    const { corpus, repository, model, caller, contents, site } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    record.flow = undefined;
    run.phase = "save";
    if (!repository) return "again";
    const said = page.topics.flatMap((t) =>
      statementsOf(run.drafts[t.key]?.written ?? []).map((statement) => ({ t, statement })),
    );
    const { declared, exists } = namesOf(corpus, repository);
    const words = said.flatMap(({ statement }) => statement.text.split(/[^\p{L}\p{N}_$./@-]+/u));
    if (new Set(words.map((w) => w.replace(/[./-]+$/, "")).filter(declared)).size < NAMED)
      return "again";
    try {
      const facts = new Map(Object.entries(record.facts));
      const steps = await prompts.flow(model, caller, {
        site: contents.title || site.name,
        page: page.title,
        sentences: said.map(({ statement }) => statement.text),
        most: STEPS,
      });
      const flow: PageFlow = { topic: "", steps: [], dropped: [] };
      const good = [];
      for (const { sentence, does, ...ends } of steps) {
        const one = said[sentence];
        const step = {
          from: bare(ends.from),
          to: bare(ends.to),
          does,
          facts: one?.statement.facts ?? [],
        };
        const reason = wrongStep(step, one?.statement, facts, exists);
        if (reason) flow.dropped.push({ ...step, reason });
        else if (one) good.push({ step, ...one });
      }
      const verdicts = good.length
        ? await prompts.support(
            model,
            caller,
            good.map(({ step, statement }) => ({
              ...claimOf(statement, facts, corpus.heads),
              text: `${step.from} → ${step.to}: ${step.does}`,
              note: `It is one arrow of a diagram, made from this sentence: “${statement.text}”`,
            })),
          )
        : [];
      good.forEach(({ step, t }, i) => {
        if (verdicts[i]?.ok) {
          flow.steps.push(step);
          flow.topic ||= t.key;
        } else flow.dropped.push({ ...step, reason: verdicts[i]?.reason || "Not confirmed." });
      });
      record.flow = flow;
    } catch (e) {
      // a page is worth more than its diagram
      if (run.tries + 1 < TRIES) {
        run.phase = "flow";
        throw e;
      }
      this.#o.log(`${page.title}: no diagram: ${e instanceof Error ? e.message : e}`);
    }
    return "more";
  }

  async #choose(
    page: SitePage,
    record: PageRecord,
    folder: DataFolder,
  ): Promise<{ charts: PageCharts; asked: boolean }> {
    const { corpus, model, caller, state, contents, site } = this.#o;
    const charts: PageCharts = { drawn: [], dropped: [] };
    // those its facts are from, then those that speak of its topics
    const paths = new Set(
      page.topics.flatMap((t) => factsOf(record, t, corpus).map((f) => f.path)),
    );
    for (const topic of page.topics)
      for (const { item } of corpus.finder.find(
        [page.title, topic.title, topic.description ?? ""].join(" "),
        PASSAGES,
      ))
        paths.add(item.path);
    const tables = [];
    for (const path of paths) {
      if (tables.length >= TABLES) break;
      const rows = corpus.tables.has(path) ? await folder.rows(path) : undefined;
      if (rows?.length) tables.push({ path, rows, head: headOf(rows) });
    }
    const saved = new Map(record.saved?.written);
    const topics = page.topics.flatMap((topic) => {
      const written = this.#run.drafts[topic.key]?.written ?? saved.get(topic.key) ?? [];
      const sentences = statementsOf(written).map((s) => s.text);
      return sentences.length
        ? [{ key: topic.key, title: topic.title, sentences: sentences.slice(0, SAID) }]
        : [];
    });
    if (!tables.length || !topics.length) return { charts, asked: false };
    const choices = await prompts.charts(model, caller, {
      site: contents.title || site.name,
      page: page.title,
      topics,
      tables: tables.map(({ path, rows, head }) => ({ path, rows: rows.length, head })),
      most: CHARTS,
    });
    const good = [];
    for (const { table: at, topic, title, ...choice } of choices) {
      const table = tables[at];
      if (!table) continue;
      const { path, rows } = table;
      const read = chartOf(choice, rows);
      if (typeof read === "string") charts.dropped.push({ title, path, reason: read });
      else if (good.length >= CHARTS) break;
      else good.push({ topic: (topics[topic] ?? topics[0])?.key ?? "", table, title, read });
    }
    // a title may claim what the table does not say
    const verdicts = good.length
      ? await prompts.support(
          model,
          caller,
          good.map(({ title, table }) => ({
            text: title,
            quotes: [{ path: table.path, text: table.head }],
            note: "It is the title of a chart of this table, whose first rows follow.",
          })),
        )
      : [];
    for (const [i, { topic, table, title, read }] of good.entries()) {
      const { path } = table;
      const columns = [read.x, read.y, ...(read.by ? [read.by] : [])];
      const data = await keepCopy(state, folder, path, columns);
      const own = title && verdicts[i]?.ok ? title : this.#o.chartTitle(read);
      charts.drawn.push({ topic, path, data, title: own, ...read });
    }
    return { charts, asked: true };
  }

  // ---- writing and verifying a topic ----

  async #write(page: SitePage, topic: Topic): Promise<"more" | "again"> {
    const { corpus, model, caller, params } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    const about = this.#about(page, topic);
    const wanted = new Set(record.topics[topic.key]?.wanted);
    const all = factsOf(record, topic, corpus);
    const must = all.filter((f) => wanted.has(f.id));
    const facts = [...must, ...all.filter((f) => !wanted.has(f.id))].slice(
      0,
      Math.max(FACTS, must.length),
    );
    const draft = run.drafts[topic.key];
    const finish = () => {
      run.topic++;
      run.phase = "write";
      return "again" as const;
    };
    if (!facts.length) return finish();

    if (!draft || run.phase === "write") {
      const kept = this.#kept(record, await this.#o.read(page.file)).filter(
        (k) => says(k) && !k.at && sameHeading(k.heading, topic.depth ? topic.title : ""),
      );
      const written: Written = [];
      const before = page.topics
        .slice(0, page.topics.indexOf(topic))
        .flatMap((t) => statementsOf(run.drafts[t.key]?.written ?? []));
      for (let i = 0; i < facts.length; i += FACTS)
        written.push(
          ...(await prompts.write(model, caller, about, facts.slice(i, i + FACTS), {
            kept: kept.map((k) => k.text),
            before: [...before, ...statementsOf(written)].slice(-BEFORE).map((s) => s.text),
            wanted: Math.min(FACTS, Math.max(0, must.length - i)),
            ...(params.remark ? { remark: params.remark } : {}),
          })),
        );
      const fresh: Draft = { written, failed: [], was: {}, checked: 0, changes: [] };
      run.drafts[topic.key] = fresh;
      run.phase = "support";
      return "more";
    }

    const said = statementsOf(draft.written);
    const again = Object.keys(draft.was).map(Number);

    if (run.phase === "support") {
      // the first time all of them, then those written again
      const asked = again.length ? again : said.map((_, i) => i);
      const failed: Draft["failed"] = [];
      const judged: number[] = [];
      for (const at of asked) {
        const statement = said[at];
        if (!statement) continue;
        const reason = codeCheck(
          statement,
          new Map(facts.map((f) => [f.id, f])),
          corpus.stands,
          corpus.heads,
        );
        if (reason) failed.push({ at, reason });
        else judged.push(at);
      }
      for (let i = 0; i < judged.length; i += CLAIMS) {
        const some = judged.slice(i, i + CLAIMS);
        const verdicts = await prompts.support(
          model,
          caller,
          some.map((at) =>
            claimOf(said[at] as Statement, new Map(Object.entries(record.facts)), corpus.heads),
          ),
        );
        some.forEach((at, n) => {
          const verdict = verdicts[n];
          if (!verdict?.ok) failed.push({ at, reason: verdict?.reason || "Not confirmed." });
        });
      }
      draft.failed = failed;
      if (again.length) {
        // written again as what already stands there: one of them stays
        const out = new Set(failed.map((f) => f.at));
        for (const at of again) {
          const words = plain(said[at]?.text ?? "");
          const twin = said.find(
            (s, i) =>
              i !== at && !out.has(i) && (i < at || !(i in draft.was)) && plain(s.text) === words,
          );
          if (!twin || out.has(at)) continue;
          out.add(at);
          failed.push({ at, reason: repeats(twin.text) });
        }
        this.#drop(draft, topic);
        if (this.#leans(draft)) run.phase = "leaning";
        else finish();
      } else {
        draft.checked = said.length;
        run.phase = "coherence";
      }
      return "more";
    }

    if (run.phase === "coherence") {
      run.phase = "rewrite";
      if (said.length < 2) return "again";
      const problems = await prompts.coherence(
        model,
        caller,
        about,
        said.map((s) => s.text),
        said.flatMap((b, at) =>
          said.slice(0, at).flatMap((a, i) => (alike(a.text, b.text) ? [[i, at] as const] : [])),
        ),
      );
      const failed = new Set(draft.failed.map((f) => f.at));
      const disagree = new Set<number>();
      const fail = (at: number, reason: string) => {
        if (failed.has(at)) return;
        failed.add(at);
        draft.failed.push({ at, reason });
      };
      for (const { sentence, problem, other, reason } of problems) {
        if (problem === "off-topic") fail(sentence, reason || problem);
        if (problem !== "contradicts" || other === undefined) continue;
        disagree.add(sentence).add(other);
      }
      /** Which sentence each one left out repeats. */
      const first = new Map<number, number>();
      for (const { sentence, problem, other, reason } of problems) {
        if (failed.has(sentence)) continue;
        if (problem === "contradicts") {
          const [a, b] = [said[sentence], other === undefined ? undefined : said[other]];
          // both are what their files say: the files disagree, and the report says so
          if (a && b && other !== undefined && !failed.has(other))
            this.#conflict(page, a.text, b.text, reason);
        } else if (problem === "repeats" && !disagree.has(sentence)) {
          // one of those that say the same stays: the first that repeats no other
          let stays = other;
          while (stays !== undefined && first.has(stays)) stays = first.get(stays);
          // without a name, nothing says that another one stays
          if (stays === undefined || stays === sentence || failed.has(stays)) continue;
          first.set(sentence, stays);
          fail(sentence, repeats(said[stays]?.text ?? ""));
        }
      }
      return "more";
    }

    // what stays may speak of a sentence that went ("It moved because…")
    if (run.phase === "leaning") {
      run.phase = "rewrite";
      draft.leaning = {};
      const gone = draft.changes.flatMap((c) => (c.to === undefined ? [c.from] : []));
      const texts = said.map((s) => s.text);
      for (const { sentence, reason } of await prompts.leaning(model, caller, about, texts, gone)) {
        const statement = said[sentence];
        if (!statement || draft.leaning[sentence]) continue;
        draft.leaning[sentence] = statement;
        draft.failed.push({ at: sentence, reason: `${LEANS} ${reason}`.trim() });
      }
      return "more";
    }

    // written again, once
    if (!draft.failed.length) return finish();
    const failed = [...draft.failed].sort((a, b) => a.at - b.at);
    const next = await prompts.rewrite(
      model,
      caller,
      about,
      facts,
      failed.map(({ at, reason }) => ({ text: said[at]?.text ?? "", reason })),
    );
    failed.forEach(({ at, reason }, i) => {
      const from = said[at]?.text ?? "";
      const statement = next[i];
      if (statement) {
        draft.was[at] = { from, reason };
        this.#replace(draft, at, statement);
      } else if (!draft.leaning?.[at]) {
        draft.changes.push({ from, reason });
        this.#replace(draft, at, undefined);
      }
    });
    draft.failed = [];
    if (Object.keys(draft.was).length) run.phase = "support";
    else {
      this.#drop(draft, topic);
      if (this.#leans(draft)) run.phase = "leaning";
      else finish();
    }
    return "more";
  }

  /** Whether what stays is to be looked at once for what leaned on a sentence that went. */
  #leans(draft: Draft): boolean {
    return (
      !draft.leaning &&
      draft.changes.some((c) => c.to === undefined) &&
      statementsOf(draft.written).length > 0
    );
  }

  /** Puts another statement in the place of number `at`; none leaves it empty until `#drop`. */
  #replace(draft: Draft, at: number, statement: Statement | undefined): void {
    let n = 0;
    draft.written = draft.written.map((p) =>
      p.map((s) => (n++ === at ? (statement ?? { text: "", facts: [] }) : s)),
    );
  }

  /** What failed twice is removed; what passed the second time is told in the report. */
  #drop(draft: Draft, topic: Topic): void {
    const failed = new Map(draft.failed.map((f) => [f.at, f.reason]));
    const all = statementsOf(draft.written);
    for (const [n, { from, reason }] of Object.entries(draft.was)) {
      const at = Number(n);
      const again = failed.get(at);
      if (again === undefined) draft.changes.push({ from, to: all[at]?.text ?? "", reason });
      // it was confirmed as it stood, and only read badly
      else if (draft.leaning?.[at]) this.#replace(draft, at, draft.leaning[at]);
      else {
        draft.changes.push({ from: all[at]?.text || from, reason: again });
        this.#replace(draft, at, undefined);
      }
    }
    draft.failed = [];
    draft.was = {};
    draft.written = draft.written.map((p) => p.filter((s) => s.text)).filter((p) => p.length);
    this.#o.log(`${topic.title}: ${statementsOf(draft.written).length} statements`);
  }

  // ---- the page ----

  #kept(record: PageRecord, text: string | undefined): Kept[] {
    // a page as it was saved may hold a person's text too
    if (text === undefined) return [];
    const own = record.saved ?? record.given;
    return keptBlocks(
      text,
      [...(own?.blocks ?? []), ...oursOf(record)],
      own?.sources ?? this.#o.texts.sources,
    );
  }

  /** The line that leads to other pages, as the contents are now. */
  #relink({ also }: PageRecord, kept: readonly Kept[]): void {
    if (!also) return;
    const theirs = pagesLinked(kept.map((k) => k.text).join("\n"));
    also.line = alsoLine(also.files, this.#o.contents, this.#o.texts.also, theirs);
  }

  #render(
    page: SitePage,
    record: PageRecord,
    written: ReadonlyMap<string, Written>,
    kept: readonly Kept[],
  ): string {
    return renderPage({
      page,
      folder: this.#o.site.folder,
      written,
      facts: new Map(Object.entries(record.facts)),
      kept,
      ...(record.also?.line && { also: record.also.line }),
      ...(this.#o.repository && { repository: this.#o.repository }),
      ...(record.flow && { flow: this.#flowNow(record, record.flow) }),
      charts: (record.charts?.drawn ?? []).filter((c) => this.#o.corpus.tables.has(c.path)),
      texts: this.#o.texts,
    });
  }

  /** A flow without the steps whose words went. */
  #flowNow(record: PageRecord, flow: PageFlow): PageFlow {
    const stands = this.#standing(record);
    return { ...flow, steps: flow.steps.filter(({ facts }) => stands({ text: "", facts })) };
  }

  async #save(page: SitePage): Promise<"more"> {
    const { state, texts } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    const drafts = page.topics.flatMap((t) => {
      const draft = run.drafts[t.key];
      return draft ? [[t.key, draft] as const] : [];
    });
    // a file changed, or was hidden from a reader, while the page was written
    const stands = this.#standing(record);
    const written = drafts.map(
      ([key, d]) =>
        [key, d.written.map((p) => p.filter(stands)).filter((p) => p.length)] as [string, Written],
    );
    settle(record.facts, this.#o.corpus, await this.#o.commit?.());
    // another evidence than it was begun with
    if (!run.key) record.mark = "outdated";
    const present = await this.#o.read(page.file);
    const kept = this.#kept(record, present);
    this.#relink(record, kept);
    const text = this.#render(page, record, new Map(written), kept);
    // only its topics' evidence is kept
    const keys = new Set(page.topics.map((t) => t.key));
    for (const key of Object.keys(record.topics)) if (!keys.has(key)) delete record.topics[key];
    const used = new Set([
      ...Object.values(record.topics).flatMap((t) => t.facts),
      ...written.flatMap(([, w]) => statementsOf(w).flatMap((s) => s.facts)),
    ]);
    for (const id of Object.keys(record.facts)) if (!used.has(id)) delete record.facts[id];
    run.put = {
      text,
      ...(present !== undefined && { from: hashOf(present) }),
      ...(record.saved && { before: record.saved }),
    };
    record.saved = {
      hash: hashOf(text),
      // a person's stay theirs
      blocks: blockHashes(this.#render(page, record, new Map(written), []), texts.sources),
      // its evidence as it was when it was written: what went since makes it out of date, and
      // should it come back, the page still lacks it
      key: run.key,
      sources: texts.sources,
      topics: page.topics.map((t) => t.key),
      written,
      at: Date.now(),
    };
    record.checked = drafts.reduce((n, [, d]) => n + d.checked, 0);
    record.changes = drafts.flatMap(([, d]) => d.changes);
    run.written.push(page.file);
    run.failures = 0;
    const said = new Set(written.flatMap(([, w]) => statementsOf(w).map((s) => s.text)));
    // what was found between its statements as it was before is no more
    state.conflicts = state.conflicts.filter(
      ({ a, b }) =>
        (a.file !== page.file || said.has(a.text)) && (b.file !== page.file || said.has(b.text)),
    );
    run.phase = "put";
    return "more";
  }

  /** Whether all a statement rests on still stands. */
  #standing(record: PageRecord) {
    return (s: Statement) =>
      s.facts.every((id) => {
        const fact = record.facts[id];
        return !!fact && this.#o.corpus.stands(fact);
      });
  }

  async #put(page: SitePage): Promise<"again"> {
    const { state } = this.#o;
    const run = this.#run;
    if (run.put) {
      const text = await this.#o.read(page.file);
      const now = text === undefined ? undefined : hashOf(text);
      if (now !== hashOf(run.put.text)) {
        const record = this.#record(page);
        const said = (record.saved?.written ?? []).flatMap(([, w]) => statementsOf(w));
        if (now !== run.put.from || !said.every(this.#standing(record))) {
          // the host stopped here, and the page or its files changed since: made again from them
          takeBack(state, text);
          run.topic = 0;
          run.round = 0;
          run.phase = Object.keys(run.drafts).length ? "save" : "gather";
          return "again";
        }
        await this.#o.save(page.file, run.put.text);
      }
    }
    run.put = undefined;
    run.topic = 0;
    run.phase = "yours";
    return "again";
  }

  /** What a person wrote is checked too: told in the report, never changed. */
  async #yours(page: SitePage): Promise<"more" | "again"> {
    const { corpus, model, caller, texts } = this.#o;
    const run = this.#run;
    const record = this.#record(page);
    if (!run.topic) record.unsupported = [];
    const text = (await this.#o.read(page.file)) ?? "";
    const own = keptBlocks(text, oursOf(record), texts.sources).filter(says).slice(run.topic);
    if (!own.length) {
      this.#next();
      return "again";
    }
    const some = own.slice(0, OWN);
    run.topic += some.length;
    const verdicts = await prompts.support(
      model,
      caller,
      some.map((k) => ({
        text: k.text,
        quotes: corpus.finder
          .find(k.text, OWN)
          .map(({ item: { path, piece } }) =>
            quotedOf({ path, quote: piece.text }, corpus.heads({ path, section: piece.section })),
          ),
      })),
    );
    some.forEach((k, i) => {
      if (!verdicts[i]?.ok)
        record.unsupported.push({ from: k.text, reason: verdicts[i]?.reason ?? "" });
    });
    return "more";
  }

  // ---- across the pages ----

  #conflict(page: SitePage, a: string, b: string, reason: string): void {
    this.#o.state.conflicts.push({
      a: { file: page.file, text: a },
      b: { file: page.file, text: b },
      reason,
    });
  }

  /** The statements of the pages written, with those of other topics that speak of the same. */
  #pairs(): NonNullable<Run["pairs"]> {
    const { state, contents } = this.#o;
    const written = new Set(this.#run.written);
    const all = contents.pages.flatMap(({ file }) =>
      (state.pages[file]?.saved?.written ?? []).flatMap(([topic, w]) =>
        statementsOf(w).map((s) => ({
          file,
          topic,
          text: s.text,
          terms: new Set(termsOf(s.text)),
        })),
      ),
    );
    const finder = new Finder(all, (s) => s.text);
    const pairs = new Map<string, NonNullable<Run["pairs"]>[number]>();
    for (const one of all) {
      if (!written.has(one.file)) continue;
      const near = finder
        .find(one.text, 6)
        .map(({ item }) => item)
        .filter((o) => o.topic !== one.topic || o.file !== one.file)
        .filter((o) => [...o.terms].filter((t) => one.terms.has(t)).length >= SHARED)
        .slice(0, 2);
      for (const other of near) {
        const [a, b] = [one, other]
          .map(({ file, text }) => ({ file, text }))
          .sort((x, y) => (`${x.file}\n${x.text}` < `${y.file}\n${y.text}` ? -1 : 1)) as [
          { file: string; text: string },
          { file: string; text: string },
        ];
        if (a.text !== b.text) pairs.set(JSON.stringify([a, b]), { a, b });
      }
    }
    return [...pairs.values()].slice(0, MAX_PAIRS);
  }

  async #across(): Promise<"more" | "done" | "again"> {
    const { state, model, caller } = this.#o;
    const run = this.#run;
    if (run.at < run.pages.length) {
      // taken out of the contents meanwhile
      this.#next();
      return "again";
    }
    run.pairs ??= this.#pairs();
    if (!run.pairs.length) return "done";
    const some = run.pairs.slice(0, PAIRS);
    const found = await prompts.conflicts(
      model,
      caller,
      some.map(({ a, b }) => ({ a: a.text, b: b.text })),
    );
    for (const { pair, reason } of found) {
      const { a, b } = some[pair] as (typeof some)[number];
      const known = state.conflicts.some(
        (c) => [c.a.text, c.b.text].includes(a.text) && [c.a.text, c.b.text].includes(b.text),
      );
      if (!known) state.conflicts.push({ a, b, reason });
    }
    run.pairs = run.pairs.slice(PAIRS);
    return "more";
  }
}
