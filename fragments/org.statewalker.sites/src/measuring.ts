// The job that measures a site (measure.ts), and what a later writing does with what it found: its
// report is made again as the pages and files change, and the facts it found left out are given to
// their topics when a person asks for them.

import type { ModelApi } from "@statewalker/system.agents/api";
import { COVERAGE, type Contents } from "./contents.js";
import type { Corpus, SitePlace } from "./corpus.js";
import {
  type Coverage,
  claimsOf,
  emptyCoverage,
  factsIn,
  figuresOf,
  passagesOf,
  prune,
  readCoverage,
  renderCoverage,
  takeTicks,
  topicsKey,
} from "./coverage.js";
import { Measurer, requestsFor } from "./measure.js";
import type { Fact } from "./page.js";
import {
  emptyPage,
  type PageRecord,
  type SiteState,
  statementsOf,
  type TopicEvidence,
} from "./state.js";
import type { Say } from "./texts.js";
import type { Worked } from "./workflow.js";

const FILE = ".site/coverage.json";
/** Facts given to a topic at once, and the most one is written from so. */
const AT_ONCE = 100;
const MOST = 240;

/** A site as it is when one step of its job looks at it. */
export interface SiteNow {
  site: SitePlace;
  contents: Contents;
  corpus: Corpus;
  state: SiteState;
  say: Say;
}
export interface SiteFiles {
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}

export class Measuring {
  #files: (site: string) => SiteFiles;
  /** The one read last of each site, with the text it comes from. */
  #kept = new Map<string, { text: string; coverage: Coverage }>();

  constructor(files: (site: string) => SiteFiles) {
    this.#files = files;
  }

  async #coverage(site: string): Promise<Coverage | undefined> {
    const text = await this.#files(site).read(FILE);
    if (text === undefined) return undefined;
    const kept = this.#kept.get(site);
    if (kept?.text === text) return kept.coverage;
    const coverage = readCoverage(text);
    this.#kept.set(site, { text, coverage });
    return coverage;
  }
  async #keep(site: string, coverage: Coverage): Promise<void> {
    const text = JSON.stringify(coverage);
    await this.#files(site).write(FILE, text);
    this.#kept.set(site, { text, coverage });
  }

  #claims = ({ site, contents, corpus, state, say }: SiteNow) =>
    claimsOf({
      contents,
      state,
      corpus,
      read: (file) => this.#files(site.uri).read(file),
      sources: say("page.sources"),
    });

  /** What a person ticked in the report since. */
  async #ticks(now: SiteNow, coverage: Coverage): Promise<void> {
    const facts = passagesOf(now.corpus).flatMap((p) => factsIn(p, coverage));
    takeTicks(coverage, await this.#files(now.site.uri).read(COVERAGE), facts, now.site.folder);
  }

  /** Whether `job` measures the site, and began to. */
  async runs(site: string, job: string): Promise<boolean> {
    return (await this.#coverage(site))?.run?.job === job;
  }

  /** The files it would read and about how many requests are missing. */
  async estimate(now: SiteNow): Promise<{ files: number; requests: number }> {
    const read = (await this.#coverage(now.site.uri))?.read ?? {};
    const passages = passagesOf(now.corpus);
    const { claims } = await this.#claims(now);
    return {
      files: new Set(passages.map((p) => p.path)).size,
      requests: requestsFor(
        passages.filter((p) => !Object.hasOwn(read, p.hash)),
        claims.length,
      ),
    };
  }

  async begin(job: string, now: SiteNow): Promise<void> {
    const coverage = (await this.#coverage(now.site.uri)) ?? emptyCoverage();
    await this.#ticks(now, coverage);
    const { claims } = await this.#claims(now);
    prune(coverage, now.corpus, claims);
    coverage.run = { job, tries: 0, skipped: [] };
    await this.#keep(now.site.uri, coverage);
  }

  async work(job: string, now: SiteNow, model: ModelApi, caller: string): Promise<Worked> {
    const uri = now.site.uri;
    const log: string[] = [];
    const coverage = await this.#coverage(uri);
    if (coverage?.run?.job !== job) return { done: true, pages: 0, total: 0, log };
    const before = this.#kept.get(uri)?.text;
    // other topics, or what should go in them: every fact may belong elsewhere
    const topics = topicsKey(now.contents);
    if (coverage.topics !== topics) Object.assign(coverage, { topics, sorted: {} });
    const { claims } = await this.#claims(now);
    const measurer = new Measurer({
      site: now.contents.title || now.site.name,
      contents: now.contents,
      corpus: now.corpus,
      claims,
      coverage,
      model,
      caller,
      log: (line) => log.push(line),
    });
    let error: string | undefined;
    const next = await measurer.step().catch((e) => {
      error = e instanceof Error ? e.message : String(e);
      return "done" as const;
    });
    const { done, total } = measurer.progress();
    // the same step ran elsewhere meanwhile: its word stands
    if ((await this.#files(uri).read(FILE)) !== before) {
      this.#kept.delete(uri);
      return { done: false, pages: done, total, log };
    }
    await this.#keep(uri, coverage);
    return {
      done: next === "done",
      pages: done,
      total,
      log,
      ...(error !== undefined && { error }),
    };
  }

  async finish(job: string, now: SiteNow, error?: string): Promise<null> {
    const coverage = await this.#coverage(now.site.uri);
    if (coverage?.run?.job !== job) return null;
    coverage.run = undefined;
    if (error === undefined) coverage.at = Date.now();
    await this.#report(now, coverage);
    return null;
  }

  /** The report as the pages and files are now, when the site was measured once: what a file no
   * longer says, or no longer to every reader, goes from it. */
  async refresh(now: SiteNow): Promise<void> {
    const coverage = await this.#coverage(now.site.uri);
    if (coverage) await this.#report(now, coverage);
  }

  async #report(now: SiteNow, coverage: Coverage): Promise<void> {
    const { site, contents, corpus, say } = now;
    await this.#ticks(now, coverage);
    const said = await this.#claims(now);
    prune(coverage, corpus, said.claims);
    await this.#keep(site.uri, coverage);
    const read = passagesOf(corpus);
    const hashes = new Set(read.map((p) => p.hash));
    await this.#files(site.uri).write(
      COVERAGE,
      renderCoverage({
        title: contents.title || site.name,
        folder: site.folder,
        contents,
        figures: figuresOf(coverage, { contents, corpus, ...said }),
        unread: [
          ...new Set([
            ...corpus.unread,
            ...corpus.passages.filter((p) => !hashes.has(p.hash)).map((p) => p.path),
          ]),
        ],
        say,
      }),
    );
  }

  /** The facts left out, not ticked, that can be given to their topics, by page and topic: not on a
   * page a person wrote, which is never written by itself, nor more than a topic can hold. */
  async addable(now: SiteNow): Promise<Map<string, Map<string, { said: string[]; add: Fact[] }>>> {
    const pages = new Map<string, Map<string, { said: string[]; add: Fact[] }>>();
    const coverage = await this.#coverage(now.site.uri);
    if (!coverage) return pages;
    await this.#ticks(now, coverage);
    const claims = await this.#claims(now);
    const { left } = figuresOf(coverage, {
      contents: now.contents,
      corpus: now.corpus,
      ...claims,
    });
    for (const { file } of now.contents.pages) {
      const own = left.filter((l) => l.page === file);
      const saved = now.state.pages[file]?.saved;
      if (!own.length) continue;
      if (!saved && (await this.#files(now.site.uri).read(file)) !== undefined) continue;
      const topics = new Map<string, { said: string[]; add: Fact[] }>();
      for (const { fact, topic } of own) {
        const said = new Set(
          (saved?.written ?? [])
            .filter(([key]) => key === topic.key)
            .flatMap(([, w]) => statementsOf(w).flatMap((s) => s.facts)),
        );
        const to = topics.get(topic.key) ?? { said: [...said], add: [] };
        if (to.add.length >= AT_ONCE || to.said.length + to.add.length >= MOST) continue;
        to.add.push(fact);
        topics.set(topic.key, to);
      }
      if (topics.size) pages.set(file, topics);
    }
    return pages;
  }

  /** Gives each of them to its topic, which must then have it beside what it says already: the
   * pages to write. */
  async give(now: SiteNow): Promise<string[]> {
    const pages = await this.addable(now);
    for (const [file, topics] of pages) {
      now.state.pages[file] ??= emptyPage();
      const record = now.state.pages[file] as PageRecord;
      for (const [key, { said, add }] of topics) {
        record.topics[key] ??= { searches: [], seen: [], facts: [] };
        const own = record.topics[key] as TopicEvidence;
        for (const fact of add) record.facts[fact.id] = fact;
        own.wanted = [...new Set([...said, ...add.map((f) => f.id)])];
        own.facts = [...new Set([...own.facts, ...own.wanted])];
      }
    }
    return [...pages.keys()];
  }
}
