// Measuring what a site uses of its files, one request of the model at a time: every passage of
// them is read for the facts it states, each fact is given to the topic it belongs to, or to none,
// each claim of the site is judged against the files, and each fact of a topic is looked for among
// the site's sentences. What was answered is kept (coverage.ts) and not asked again until its text,
// the topics, or the sentences change: a run cut anywhere, or made again, asks only what is missing.

import type { ModelApi } from "@statewalker/system.agents/api";
import type { Contents } from "./contents.js";
import type { Corpus, PassageOf } from "./corpus.js";
import { type Claim, type Coverage, factsIn, nearest, passagesOf, topicsOf } from "./coverage.js";
import type { Fact } from "./page.js";
import * as prompts from "./prompts.js";

/** What one request holds: letters and passages read (the facts of more do not fit in an answer),
 * facts sorted, claims judged, facts looked for. */
const LETTERS = 3000;
const PASSAGES = 6;
const SORTED = 40;
const CLAIMS = 12;
const LOOKED = 20;
const TRIES = 2;

/** About how many requests a measurement takes: a fact in 300 letters is a guess. */
export function requestsFor(passages: readonly PassageOf[], claims: number): number {
  const letters = passages.reduce((n, p) => n + p.piece.text.length, 0);
  const facts = letters / 300;
  return [letters / LETTERS, facts / SORTED, facts / LOOKED, claims / CLAIMS].reduce(
    (n, requests) => n + Math.ceil(requests),
    0,
  );
}

export interface MeasureOptions {
  site: string;
  contents: Contents;
  corpus: Corpus;
  claims: readonly Claim[];
  coverage: Coverage;
  model: ModelApi;
  caller: string;
  log(line: string): void;
}

export class Measurer {
  #o: MeasureOptions;
  #passages: PassageOf[];

  constructor(o: MeasureOptions) {
    this.#o = o;
    this.#passages = passagesOf(o.corpus);
  }

  /** How far it is: passages read and facts looked for, of those known so far. */
  progress(): { done: number; total: number } {
    const { read, sorted, used } = this.#o.coverage;
    const ofTopic = Object.values(sorted).filter((s) => s.topic !== undefined).length;
    return {
      done:
        this.#passages.filter((p) => Object.hasOwn(read, p.hash)).length +
        Math.min(ofTopic, Object.keys(used).length),
      total: this.#passages.length + ofTopic,
    };
  }

  /** One request; whether it was the last. One whose answer cannot be read is tried again, then
   * left out and told so; a model that does not answer ends the run (it throws). */
  async step(): Promise<"more" | "done"> {
    const { coverage, log } = this.#o;
    const run = coverage.run as NonNullable<Coverage["run"]>;
    const next = this.#next(new Set(run.skipped));
    if (!next) return "done";
    try {
      await next.ask();
      run.tries = 0;
    } catch (e) {
      if (++run.tries < TRIES) return "more";
      if (!(e instanceof prompts.Unanswered)) throw e;
      run.tries = 0;
      run.skipped.push(...next.ids);
      log(`Left out: ${e.message}`);
    }
    return "more";
  }

  #next(skipped: ReadonlySet<string>): { ids: string[]; ask(): Promise<void> } | undefined {
    const { coverage } = this.#o;
    const unread: PassageOf[] = [];
    // what got no answer is asked again one passage at a time
    const most = coverage.run?.tries ? 1 : PASSAGES;
    let letters = 0;
    for (const p of this.#passages) {
      if (Object.hasOwn(coverage.read, p.hash) || skipped.has(p.hash)) continue;
      letters += p.piece.text.length;
      if (unread.length && (letters > LETTERS || unread.length >= most)) break;
      unread.push(p);
    }
    if (unread.length) return { ids: unread.map((p) => p.hash), ask: () => this.#read(unread) };

    const facts = new Map<string, Fact>();
    for (const p of this.#passages) for (const f of factsIn(p, coverage)) facts.set(f.id, f);
    const unsorted = [...facts.values()]
      .filter((f) => !coverage.sorted[f.id] && !skipped.has(f.id))
      .slice(0, SORTED);
    if (unsorted.length) return { ids: unsorted.map((f) => f.id), ask: () => this.#sort(unsorted) };

    const claims = this.#o.claims
      .filter((c) => !c.wrong && !coverage.judged[c.id] && !skipped.has(c.id))
      .slice(0, CLAIMS);
    if (claims.length) return { ids: claims.map((c) => c.id), ask: () => this.#judge(claims) };

    const near = nearest(this.#o.claims);
    const looked: { fact: Fact; near: string[]; key: string }[] = [];
    for (const fact of facts.values()) {
      if (coverage.sorted[fact.id]?.topic === undefined || skipped.has(fact.id)) continue;
      const sentences = near(fact);
      if (coverage.used[fact.id]?.near === sentences.key) continue;
      // nothing of the site shares a word with it
      if (!sentences.near.length) coverage.used[fact.id] = { near: sentences.key, in: false };
      else if (looked.push({ fact, ...sentences }) >= LOOKED) break;
    }
    if (looked.length) return { ids: looked.map((l) => l.fact.id), ask: () => this.#look(looked) };
    return undefined;
  }

  async #read(passages: readonly PassageOf[]): Promise<void> {
    const { coverage, corpus, model, caller, log } = this.#o;
    const facts = await prompts.everything(
      model,
      caller,
      passages.map(({ path, piece }) => ({ path, title: piece.title, text: piece.text })),
    );
    passages.forEach(({ path, piece, hash }, i) => {
      // the exact words, or it is no fact
      const own = facts.filter(
        (f) => f.passage === i && corpus.stands({ path, section: piece.section, quote: f.quote }),
      );
      coverage.read[hash] = own.map(({ statement, quote }) => ({ statement, quote }));
    });
    log(`Read: ${[...new Set(passages.map((p) => p.path))].join(", ")}`);
  }

  async #sort(facts: readonly Fact[]): Promise<void> {
    const { coverage, contents, model, caller, site } = this.#o;
    const topics = topicsOf(contents);
    const subjects = new Set(Object.values(coverage.sorted).flatMap((s) => s.subject || []));
    const answers = await prompts.sort(
      model,
      caller,
      site,
      topics.map(({ topic }) => topic),
      [...subjects].slice(0, 100),
      facts,
    );
    facts.forEach((fact, i) => {
      const { topic, subject } = answers[i] ?? { subject: "" };
      const key = topic === undefined ? undefined : topics[topic]?.topic.key;
      coverage.sorted[fact.id] = key === undefined ? { subject: subject ?? "" } : { topic: key };
    });
  }

  async #judge(claims: readonly Claim[]): Promise<void> {
    const { coverage, model, caller } = this.#o;
    const verdicts = await prompts.support(model, caller, claims);
    claims.forEach(({ id }, i) => {
      coverage.judged[id] = verdicts[i] ?? { ok: false, reason: "" };
    });
  }

  async #look(looked: readonly { fact: Fact; near: string[]; key: string }[]): Promise<void> {
    const { coverage, model, caller } = this.#o;
    const said = await prompts.said(
      model,
      caller,
      looked.map(({ fact, near }) => ({ fact: fact.statement, sentences: near })),
    );
    looked.forEach(({ fact, key }, i) => {
      coverage.used[fact.id] = { near: key, in: said[i] === true };
    });
  }
}
