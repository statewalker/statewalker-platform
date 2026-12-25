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
  type Figures,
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
import { emptyPage, type SiteState } from "./state.js";
import type { Say } from "./texts.js";
import type { Worked } from "./workflow.js";

const FILE = ".site/coverage.json";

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

  /** The facts about its topics the site leaves out and nobody ticked. */
  async left(now: SiteNow): Promise<Figures["left"]> {
    const coverage = await this.#coverage(now.site.uri);
    if (!coverage) return [];
    await this.#ticks(now, coverage);
    const said = await this.#claims(now);
    return figuresOf(coverage, { contents: now.contents, corpus: now.corpus, ...said }).left;
  }

  /** Gives each fact left out to its topic, which must then have it: the pages to write. */
  async give(now: SiteNow): Promise<string[]> {
    const files = new Set<string>();
    for (const { fact, page, topic } of await this.left(now)) {
      now.state.pages[page] ??= emptyPage();
      const record = now.state.pages[page];
      if (!record) continue;
      record.topics[topic.key] ??= { searches: [], seen: [], facts: [] };
      const own = record.topics[topic.key] as (typeof record.topics)[string];
      record.facts[fact.id] = fact;
      if (!own.facts.includes(fact.id)) own.facts.push(fact.id);
      own.wanted = [...new Set([...(own.wanted ?? []), fact.id])];
      files.add(page);
    }
    return now.contents.pages.map((p) => p.file).filter((file) => files.has(file));
  }
}
