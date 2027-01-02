// The health of a site: what it could have and lacks. A file nothing in it rests on may ask for a
// new topic, two pages about the same things may lead to each other, and a newer file may say that
// a statement is true no longer. The model finds them, a request at a time, among the few places
// code picked; each is a proposal, listed in `_health.md`, and nothing is done before a
// person, or their agent, decides. What was looked at once is not asked again until it changes, and
// what was refused is not proposed again. Kept in `.site/health.json`.

import type { ModelApi } from "@statewalker/system.agents/api";
import { pagesLinked } from "./also.js";
import { HEALTH, KEPT_BY_SITE } from "./contents.js";
import type { SitePlace } from "./corpus.js";
import { type Claim, claimsOf, topicsOf } from "./coverage.js";
import { renderHealth, ticksIn } from "./health-report.js";
import type { SiteFiles, SiteNow } from "./measuring.js";
import type { Fact, Statement } from "./page.js";
import * as prompts from "./prompts.js";
import { SHARED } from "./run.js";
import { each, has, maybe, num, statementsOf, str } from "./state.js";
import { quotedOf } from "./verify.js";
import { Finder, hashOf, numbersIn, plain, termsOf, unknownNumbers } from "./words.js";
import type { Worked } from "./workflow.js";

const FILE = ".site/health.json";
/** What one request holds. */
const FILES = 8;
const PAIRS = 8;
const CLAIMS = 8;
/** What one check asks about at most. */
const MOST = { files: 200, pairs: 64, claims: 200 };
/** Requests a writing makes for the files that are new; the others wait for a check. */
const FRESH = 5;
const TRIES = 2;
/** The letters and headings of a file the model sees, and the sentences of a page. */
const LETTERS = 1500;
const HEADINGS = 20;
const SAID = 6;
/** Pages one page is led to at most by a check. */
const LINKS = 3;
/** Passages a statement is compared with. */
const NEAR = 4;

interface Common {
  id: string;
}
export interface TopicProposal extends Common {
  kind: "topic";
  title: string;
  description: string;
  files: string[];
}
export interface LinkProposal extends Common {
  kind: "link";
  a: string;
  b: string;
  reason: string;
  /** The sentences it was found by, by their fingerprints. */
  said: string[];
}
export interface ClaimProposal extends Common {
  kind: "claim";
  file: string;
  /** The statement as the page has it, and the facts of it that no longer hold. */
  text: string;
  facts: string[];
  /** What holds now, with the exact words, and the passage they are in, by its fingerprint. */
  now: string;
  quote: string;
  path: string;
  passage: string;
  reason: string;
}
export type Proposal = TopicProposal | LinkProposal | ClaimProposal;

interface Pair {
  a: string;
  b: string;
  /** Sentences of each that speak of the same. */
  said: { a: string[]; b: string[] };
}
interface Due {
  file: string;
  text: string;
  passage: string;
}

export interface Health {
  version: 1;
  /** The files the last writing read; none: the site was not written since this is kept. */
  known?: string[];
  /** Those of them that came since, rest in no topic, and were not asked about yet. */
  due?: string[];
  /** The files the model was asked about. */
  asked: string[];
  /** The pairs of pages, and the statements with a passage, it was asked about. */
  looked: string[];
  refused: string[];
  proposals: Proposal[];
  /** What the writing under way asked about new files: its requests, and what came of them. */
  fresh?: { requests: number; proposed: number };
  /** When it was last checked to the end. */
  at?: number;
  run?: {
    job: string;
    total: number;
    tries: number;
    files: string[];
    pairs: Pair[];
    claims: Due[];
  };
}

const emptyHealth = (): Health => ({
  version: 1,
  asked: [],
  looked: [],
  refused: [],
  proposals: [],
});

const topicShape = has({ id: str, title: str, description: str, files: each(str) });
const linkShape = has({ id: str, a: str, b: str, reason: str, said: each(str) });
const claimShape = has({
  ...{ id: str, file: str, text: str, facts: each(str), now: str },
  ...{ quote: str, path: str, passage: str, reason: str },
});
const proposal = (v: unknown) => {
  const { kind } = (v ?? {}) as { kind?: unknown };
  return kind === "topic"
    ? topicShape(v)
    : kind === "link"
      ? linkShape(v)
      : kind === "claim" && claimShape(v);
};
const shape = has({
  version: (v) => v === 1,
  known: maybe(each(str)),
  due: maybe(each(str)),
  asked: each(str),
  looked: each(str),
  refused: each(str),
  proposals: each(proposal),
  fresh: maybe(has({ requests: num, proposed: num })),
  at: maybe(num),
  run: maybe(
    has({
      job: str,
      total: num,
      tries: num,
      files: each(str),
      pairs: each(has({ a: str, b: str, said: has({ a: each(str), b: each(str) }) })),
      claims: each(has({ file: str, text: str, passage: str })),
    }),
  ),
});

/** A member may have changed the file: one that does not read as it should counts for nothing. */
function readHealth(text: string | undefined): Health {
  try {
    const kept: unknown = JSON.parse(text ?? "");
    if (shape(kept)) return kept as Health;
  } catch {
    // none
  }
  return emptyHealth();
}

const topicId = (title: string) => hashOf(`topic\n${plain(title)}`);
const linkId = (a: string, b: string) => hashOf(`link\n${a}\n${b}`);
const claimId = ({ file, text, passage }: Due) => hashOf(`claim\n${file}\n${text}\n${passage}`);
const pairId = (p: Pair) => hashOf(JSON.stringify([p.a, p.b, p.said]));

/** What a site's health is looked at with, beside the site itself. */
export interface HealthFiles extends SiteFiles {
  /** When a file of the project last changed. */
  changed(path: string): Promise<number | undefined>;
}

/** What was accepted: the topics to add, the pages that lead to each other, and the pages to write
 * again. */
export interface Accepted {
  topics: TopicProposal[];
  links: LinkProposal[];
  claims: ClaimProposal[];
}

export class Healths {
  #files: (site: string, project: string) => HealthFiles;

  constructor(files: (site: string, project: string) => HealthFiles) {
    this.#files = files;
  }

  #of = ({ site }: SiteNow) => this.#files(site.uri, site.project);
  #read = async (now: SiteNow) => readHealth(await this.#of(now).read(FILE));
  #keep = (now: SiteNow, health: Health) => this.#of(now).write(FILE, JSON.stringify(health));

  /** Whether `job` checks the site, and began to. */
  async runs(site: string, job: string): Promise<boolean> {
    return readHealth(await this.#files(site, "").read(FILE)).run?.job === job;
  }

  /** Whether there is anything to decide on, without a look at the site's files. */
  async any({ uri, project }: SitePlace): Promise<boolean> {
    return readHealth(await this.#files(uri, project).read(FILE)).proposals.length > 0;
  }

  /** What is proposed now and can still be done. */
  async proposals(now: SiteNow): Promise<Proposal[]> {
    const health = await this.#read(now);
    if (!health.proposals.length) return [];
    await this.#prune(now, health);
    return health.proposals;
  }

  // ---- what to look at ----

  /** The files no topic took a fact of, that the model was not asked about. */
  #unused({ contents, corpus, state }: SiteNow, health: Health): string[] {
    const used = new Set(
      contents.pages.flatMap(({ file }) =>
        Object.values(state.pages[file]?.facts ?? {}).map((f) => f.path),
      ),
    );
    const asked = new Set(health.asked);
    return corpus.files.filter((path) => !used.has(path) && !asked.has(path));
  }

  /** The pages about the same things of which neither leads to the other, the likeliest first. */
  async #pairs(now: SiteNow, health: Health): Promise<Pair[]> {
    const claims = await this.#sentences(now);
    const said = claims.map((c) => ({ ...c, terms: new Set(termsOf(c.text)) }));
    const finder = new Finder(said, (c) => c.text);
    const links = await this.#links(now);
    const pairs = new Map<string, { pair: Pair; near: number }>();
    for (const one of said)
      for (const { item } of finder.find(one.text, NEAR + 2)) {
        if (item.file === one.file) continue;
        if ([...item.terms].filter((t) => one.terms.has(t)).length < SHARED) continue;
        const [x, y] = one.file < item.file ? [one, item] : [item, one];
        if (links.get(x.file)?.has(y.file) || links.get(y.file)?.has(x.file)) continue;
        const key = linkId(x.file, y.file);
        const known = pairs.get(key) ?? {
          pair: { a: x.file, b: y.file, said: { a: [], b: [] } },
          near: 0,
        };
        pairs.set(key, known);
        known.near++;
        for (const [side, text] of [["a", x.text] as const, ["b", y.text] as const])
          if (!known.pair.said[side].includes(text) && known.pair.said[side].length < SAID)
            known.pair.said[side].push(text);
      }
    const [refused, looked] = [new Set(health.refused), new Set(health.looked)];
    const taken = new Map<string, number>();
    return [...pairs]
      .sort(([, x], [, y]) => y.near - x.near)
      .flatMap(([id, { pair }]) => {
        const most = Math.max(taken.get(pair.a) ?? 0, taken.get(pair.b) ?? 0);
        if (refused.has(id) || looked.has(pairId(pair)) || most >= LINKS) return [];
        for (const file of [pair.a, pair.b]) taken.set(file, (taken.get(file) ?? 0) + 1);
        return [pair];
      });
  }

  /** What the pages say now, a person's paragraphs too, whose sources all stand. */
  async #sentences(now: SiteNow): Promise<Claim[]> {
    const { contents, corpus, state, say } = now;
    const { read } = this.#of(now);
    const sources = say("page.sources");
    return (await claimsOf({ contents, state, corpus, read, sources })).claims;
  }

  /** The pages each page of the site leads to. */
  async #links(now: SiteNow): Promise<Map<string, Set<string>>> {
    const { read } = this.#of(now);
    return new Map(
      await Promise.all(
        now.contents.pages.map(
          async ({ file }) => [file, pagesLinked((await read(file)) ?? "")] as const,
        ),
      ),
    );
  }

  /** The statements with a passage that speaks of the same in a file newer than all theirs. */
  async #claims(now: SiteNow, health: Health): Promise<Due[]> {
    const { corpus } = now;
    const times = new Map<string, Promise<number | undefined>>();
    const changed = (path: string) => {
      const time = times.get(path) ?? this.#of(now).changed(path);
      times.set(path, time);
      return time;
    };
    const [refused, looked] = [new Set(health.refused), new Set(health.looked)];
    const due: (Due & { at: number })[] = [];
    for (const { file, statement, facts } of saidIn(now)) {
      const own = new Set(facts.map((f) => f.path));
      const terms = new Set(termsOf(statement.text));
      const near = corpus.finder
        .find(statement.text, NEAR + own.size)
        .map(({ item }) => item)
        .filter((p) => !own.has(p.path))
        .filter((p) => new Set(termsOf(p.piece.text).filter((t) => terms.has(t))).size >= SHARED);
      if (!near.length) continue;
      const theirs = await Promise.all([...own].map(changed));
      if (theirs.some((t) => t === undefined)) continue;
      const newest = Math.max(...(theirs as number[]));
      for (const passage of near) {
        const one = { file, text: statement.text, passage: passage.hash };
        const at = (await changed(passage.path)) ?? 0;
        if (at <= newest || refused.has(claimId(one)) || looked.has(claimId(one))) continue;
        due.push({ ...one, at });
      }
    }
    return due.sort((x, y) => y.at - x.at).map(({ at: _, ...one }) => one);
  }

  // ---- a request ----

  async #place(now: SiteNow, health: Health, files: string[], model: ModelApi, caller: string) {
    if (!files.length) return;
    const { contents, corpus, site } = now;
    const topics = topicsOf(contents);
    const proposed = health.proposals.filter((p) => p.kind === "topic");
    const wanted = new Set(files);
    const passages = Map.groupBy(
      corpus.passages.filter((p) => wanted.has(p.path)),
      (p) => p.path,
    );
    const places = await prompts.place(model, caller, {
      site: contents.title || site.name,
      topics: topics.map((t) => t.topic),
      proposed,
      files: files.map((path) => {
        const own = (passages.get(path) ?? []).map((p) => p.piece);
        const headings = [...new Set(own.map((p) => p.title).filter(Boolean))];
        return {
          path,
          headings: headings.slice(0, HEADINGS),
          text: own
            .map((p) => p.text)
            .join("\n")
            .slice(0, LETTERS),
        };
      }),
    });
    const titles = new Set(topics.map((t) => plain(t.topic.title)));
    files.forEach((path, i) => {
      const at = places[i];
      if (!at || "topic" in at || titles.has(plain(at.title))) return;
      const id = topicId(at.title);
      if (health.refused.includes(id)) return;
      const known = proposed.find((p) => p.id === id);
      if (known) known.files = [...new Set([...known.files, path])];
      else {
        const one = { id, kind: "topic" as const, ...at, files: [path] };
        proposed.push(one);
        health.proposals.push(one);
      }
    });
    health.asked = [...new Set([...health.asked, ...files])];
  }

  async #relate(now: SiteNow, health: Health, pairs: Pair[], model: ModelApi, caller: string) {
    const titles = new Map(now.contents.pages.map((p) => [p.file, p.title]));
    const found = await prompts.related(
      model,
      caller,
      now.contents.title || now.site.name,
      pairs.map(({ a, b, said }) => ({
        a: { title: titles.get(a) ?? a, sentences: said.a },
        b: { title: titles.get(b) ?? b, sentences: said.b },
      })),
    );
    for (const { pair, reason } of found) {
      const { a, b, said } = pairs[pair] as Pair;
      const by = [...said.a, ...said.b].map(hashOf);
      add(health, { id: linkId(a, b), kind: "link", a, b, reason, said: by });
    }
    health.looked.push(...pairs.map(pairId));
  }

  async #compare(now: SiteNow, health: Health, claims: Due[], model: ModelApi, caller: string) {
    const { corpus } = now;
    const passages = new Map(corpus.passages.map((p) => [p.hash, p]));
    const said = new Map(saidIn(now).map((s) => [`${s.file}\n${s.statement.text}`, s]));
    // the page, or the file, may have changed since the check began
    const asked = claims.flatMap((due) => {
      const own = said.get(`${due.file}\n${due.text}`);
      const passage = passages.get(due.passage);
      return own && passage ? [{ due, own, passage }] : [];
    });
    if (asked.length) {
      const found = await prompts.outdated(
        model,
        caller,
        asked.map(({ own, passage }) => ({
          text: own.statement.text,
          sources: own.facts.map((f) => ({ path: f.path, text: f.quote })),
          newer: { path: passage.path, title: passage.piece.title, text: passage.piece.text },
        })),
      );
      const good = found.flatMap(({ claim, sources, ...now }) => {
        const { due, own, passage } = asked[claim] as (typeof asked)[number];
        const { path, piece } = passage;
        // the exact words, and no number of the model's own
        if (!corpus.stands({ path, section: piece.section, quote: now.quote })) return [];
        const heads = corpus.heads({ path, section: piece.section });
        const known = numbersIn([now.quote, ...heads].join("\n"));
        if (unknownNumbers(now.statement, known).length) return [];
        const old = sources.length ? sources.map((n) => own.facts[n] as Fact) : own.facts;
        return [{ due, path, heads, facts: old.map((f) => f.id), ...now }];
      });
      // judged as the page will be: a statement its words do not say would leave a gap there
      const verdicts = good.length
        ? await prompts.support(
            model,
            caller,
            good.map((g) => ({ text: g.statement, quotes: [quotedOf(g, g.heads)] })),
          )
        : [];
      good.forEach(({ due, statement, heads: _, ...one }, i) => {
        if (verdicts[i]?.ok)
          add(health, { id: claimId(due), kind: "claim", ...due, now: statement, ...one });
      });
    }
    health.looked.push(...claims.map(claimId));
  }

  // ---- while the site is written ----

  /** The files that came since, rest in no topic, and were not asked about. */
  #come(now: SiteNow, health: Health): string[] {
    const known = new Set(health.known);
    for (const path of health.due ?? []) known.delete(path);
    return this.#unused(now, health).filter((path) => !known.has(path));
  }

  /** One request about the files that came since the last writing, and rest in no topic: whether
   * there may be another. A failure ends it: the next writing, or a check, asks again. */
  async fresh(
    now: SiteNow,
    model: ModelApi,
    caller: string,
    log: (line: string) => void,
  ): Promise<boolean> {
    const health = await this.#read(now);
    if (!health.known) return false;
    const files = this.#come(now, health);
    const { requests, proposed } = health.fresh ?? { requests: 0, proposed: 0 };
    const before = health.proposals.length;
    if (!files.length || requests >= FRESH) return false;
    try {
      await this.#place(now, health, files.slice(0, FILES), model, caller);
    } catch (e) {
      log(`New files not looked at: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    health.fresh = {
      requests: requests + 1,
      proposed: proposed + health.proposals.length - before,
    };
    await this.#keep(now, health);
    return files.length > FILES;
  }

  /** The files a writing read for the first time, and how many proposals came with it. `whole`: it
   * looked at all the pages; else the files that came are still new. */
  async written(now: SiteNow, whole: boolean): Promise<{ came: string[]; proposed: number }> {
    const health = await this.#read(now);
    const before = health.known ?? [];
    const proposed = (whole && health.fresh?.proposed) || 0;
    const known = new Set(before);
    const files = new Set(now.corpus.files);
    // one that was stopped: a check and a writing never run at once
    health.run = undefined;
    health.fresh = undefined;
    if (whole) {
      // the ones a site was made with are not new
      health.due = health.known ? this.#come(now, health) : [];
      health.known = now.corpus.files;
    } else if (health.known) health.known = before.filter((path) => files.has(path));
    await this.#prune(now, health);
    await this.#keep(now, health);
    return {
      came: whole ? now.corpus.files.filter((path) => !known.has(path)) : [],
      proposed: Math.min(proposed, health.proposals.length),
    };
  }

  // ---- a check ----

  async begin(job: string, now: SiteNow): Promise<void> {
    const health = await this.#read(now);
    if (health.run?.job === job) return;
    await this.#prune(now, health);
    const files = this.#unused(now, health).slice(0, MOST.files);
    const pairs = (await this.#pairs(now, health)).slice(0, MOST.pairs);
    const claims = (await this.#claims(now, health)).slice(0, MOST.claims);
    const total = files.length + pairs.length + claims.length;
    health.run = { job, total, tries: 0, files, pairs, claims };
    await this.#keep(now, health);
  }

  async work(job: string, now: SiteNow, model: ModelApi, caller: string): Promise<Worked> {
    const before = await this.#of(now).read(FILE);
    const health = readHealth(before);
    const { run } = health;
    const log: string[] = [];
    if (run?.job !== job) return { done: true, pages: 0, total: 0, log };
    const files = run.files.slice(0, FILES);
    const pairs = files.length ? [] : run.pairs.slice(0, PAIRS);
    const claims = files.length || pairs.length ? [] : run.claims.slice(0, CLAIMS);
    let error: string | undefined;
    let next = true;
    try {
      if (files.length) {
        const there = new Set(now.corpus.files);
        await this.#place(
          now,
          health,
          files.filter((path) => there.has(path)),
          model,
          caller,
        );
      } else if (pairs.length) await this.#relate(now, health, pairs, model, caller);
      else if (claims.length) await this.#compare(now, health, claims, model, caller);
      run.tries = 0;
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      next = ++run.tries >= TRIES;
      if (next && !(e instanceof prompts.Unanswered)) error = reason;
      if (next) log.push(`Left out: ${reason}`);
    }
    if (next) {
      run.files.splice(0, files.length);
      run.pairs.splice(0, pairs.length);
      run.claims.splice(0, claims.length);
      run.tries = 0;
    }
    const left = run.files.length + run.pairs.length + run.claims.length;
    // the same step ran elsewhere meanwhile: its word stands
    if ((await this.#of(now).read(FILE)) === before) await this.#keep(now, health);
    return {
      done: error !== undefined || !left,
      pages: run.total - left,
      total: run.total,
      log,
      ...(error !== undefined && { error }),
    };
  }

  /** Ends a check: how much it proposes, or nothing when it was another's. */
  async finish(job: string, now: SiteNow, error?: string): Promise<number | undefined> {
    const health = await this.#read(now);
    if (health.run?.job !== job) return undefined;
    health.run = undefined;
    if (error === undefined) health.at = Date.now();
    await this.#prune(now, health);
    await this.#keep(now, health);
    return health.proposals.length;
  }

  /** The report as the site is now, once there was something to tell. */
  async report(
    now: SiteNow,
    waiting: readonly { file: string; title: string; why: string }[],
  ): Promise<void> {
    const health = await this.#read(now);
    const { read, write } = this.#of(now);
    const before = await read(HEALTH);
    if (before !== undefined && !before.includes(KEPT_BY_SITE)) return;
    if (!health.at && !health.proposals.length && before === undefined) return;
    const links = await this.#links(now);
    const led = new Set([...links].flatMap(([from, to]) => [...to].filter((f) => f !== from)));
    for (const p of health.proposals) if (p.kind === "link") led.add(p.a).add(p.b);
    const text = renderHealth({
      title: now.contents.title || now.site.name,
      folder: now.site.folder,
      contents: now.contents,
      proposals: health.proposals,
      // a site of one page has none to lead to it
      alone:
        now.contents.pages.length > 1 ? now.contents.pages.filter((p) => !led.has(p.file)) : [],
      waiting,
      ...(health.at !== undefined && { at: health.at }),
      ticked: new Set(before === undefined ? [] : ticksIn(before, now, health.proposals)),
      say: now.say,
    });
    if (text !== before) await write(HEALTH, text);
  }

  // ---- what is decided ----

  /** The proposals ticked in the report. */
  async ticked(now: SiteNow): Promise<string[]> {
    const proposals = await this.proposals(now);
    return ticksIn((await this.#of(now).read(HEALTH)) ?? "", now, proposals);
  }

  /** Takes out of the list what was decided. */
  async settle(now: SiteNow, accepted: readonly string[], refused: readonly string[]) {
    const health = await this.#read(now);
    const done = new Set([...accepted, ...refused]);
    health.proposals = health.proposals.filter((p) => !done.has(p.id));
    health.refused = [...new Set([...health.refused, ...refused])];
    await this.#keep(now, health);
  }

  /** What can no longer be done, or rests on what not everyone may read now, goes; and what was
   * looked at of what is gone. */
  async #prune(now: SiteNow, health: Health): Promise<void> {
    const { contents, corpus } = now;
    const files = new Set(corpus.files);
    const pages = new Set(contents.pages.map((p) => p.file));
    const titles = new Set(topicsOf(contents).map((t) => plain(t.topic.title)));
    const said = new Set(saidIn(now).map((s) => `${s.file}\n${s.statement.text}`));
    const passages = new Map(corpus.passages.map((p) => [p.hash, p]));
    const linking = health.proposals.some((p) => p.kind === "link");
    const links = linking ? await this.#links(now) : undefined;
    const sentences = new Set(
      linking ? (await this.#sentences(now)).map((c) => hashOf(c.text)) : [],
    );
    const again = new Set<string>();
    health.proposals = health.proposals.filter((p) => {
      if (p.kind === "topic") {
        // its title may tell of the file that is gone: the others are asked about anew
        const whole = p.files.every((path) => files.has(path));
        if (!whole) for (const path of p.files) again.add(path);
        return whole && !titles.has(plain(p.title));
      }
      if (p.kind === "link")
        // its reason tells of what these said: another page, or a hidden file, and it is found anew
        return (
          p.said.every((hash) => sentences.has(hash)) &&
          pages.has(p.a) &&
          pages.has(p.b) &&
          !links?.get(p.a)?.has(p.b) &&
          !links?.get(p.b)?.has(p.a)
        );
      const passage = passages.get(p.passage);
      return (
        !!passage &&
        said.has(`${p.file}\n${p.text}`) &&
        corpus.stands({ path: p.path, section: passage.piece.section, quote: p.quote })
      );
    });
    health.due = health.due?.filter((path) => files.has(path));
    health.asked = health.asked.filter((path) => files.has(path) && !again.has(path));
    if (health.looked.length > KEPT) health.looked = health.looked.slice(-KEPT);
  }
}

/** The fingerprints of what was looked at that are kept, the last ones. */
const KEPT = 20_000;

function add(health: Health, one: Proposal): void {
  if (health.refused.includes(one.id) || health.proposals.some((p) => p.id === one.id)) return;
  health.proposals.push(one);
}

/** What the pages were written with whose words all stand, with their facts. */
function saidIn({
  contents,
  corpus,
  state,
}: SiteNow): { file: string; topic: string; statement: Statement; facts: Fact[] }[] {
  return contents.pages.flatMap(({ file }) => {
    const page = state.pages[file];
    return (page?.saved?.written ?? []).flatMap(([topic, w]) =>
      statementsOf(w).flatMap((statement) => {
        const facts = statement.facts.map((id) => page?.facts[id]);
        return facts.length && facts.every((f): f is Fact => !!f && corpus.stands(f))
          ? [{ file, topic, statement, facts }]
          : [];
      }),
    );
  });
}

/** Has the page's topic rest on what holds now, in place of what no longer does. */
export function renew(now: SiteNow, p: ClaimProposal): boolean {
  const page = now.state.pages[p.file];
  const topic = saidIn(now).find((s) => s.file === p.file && s.statement.text === p.text)?.topic;
  const passage = now.corpus.passages.find((x) => x.hash === p.passage);
  const own = topic === undefined ? undefined : page?.topics[topic];
  if (!page || !own || !passage) return false;
  const { path, piece } = passage;
  const id = hashOf(`${path}\n${plain(p.quote)}`);
  page.facts[id] ??= {
    id,
    statement: p.now,
    quote: p.quote,
    path,
    section: piece.section,
    place: piece.place,
  };
  const old = new Set(p.facts.filter((f) => f !== id));
  for (const t of Object.values(page.topics)) {
    t.facts = t.facts.filter((f) => !old.has(f));
    if (t.wanted) t.wanted = t.wanted.filter((f) => !old.has(f));
  }
  if (!own.facts.includes(id)) own.facts.push(id);
  own.wanted = [...new Set([...(own.wanted ?? []), id])];
  if (!own.seen.includes(p.passage)) own.seen.push(p.passage);
  page.mark = "outdated";
  return true;
}
