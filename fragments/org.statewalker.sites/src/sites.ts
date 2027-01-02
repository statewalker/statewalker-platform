// The sites of a workspace: where each stands, and the jobs that write them. A person's Write acts
// as them; what a change of files starts is the runtime's own work. One job writes a site at a
// time: what changes meanwhile starts another when it ends.

import {
  Access,
  clock,
  type JobInfo,
  Jobs,
  Members,
  plainUri,
  Settings,
  type Workspace,
} from "@statewalker/core.sdk";
import { agentOf, chosen } from "@statewalker/core.sdk/access";
import { Products } from "@statewalker/fragment.build/api";
import { MAX_BYTES } from "@statewalker/fragment.charts/api";
import { rowsOf, tooLarge } from "@statewalker/fragment.charts/rows";
import { Model, type ModelApi } from "@statewalker/system.agents/api";
import {
  FileContent,
  FileInfoChanged,
  ProjectChanges,
  ProjectFiles,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { alsoLine, oursOf, pagesLinked, withAlso } from "./also.js";
import {
  ID,
  type PageState,
  SiteJobs,
  type SiteJobsApi,
  SitesChanged,
  type WriteParams,
} from "./api.js";
import { type DataFolder, followTables } from "./charts.js";
import { commitOf, type Runs } from "./commits.js";
import {
  CONTENTS,
  type Contents,
  HEALTH,
  KEPT_BY_SITE,
  LOG,
  parseContents,
  REPORT,
  type SitePage,
} from "./contents.js";
import {
  addressOf,
  type Corpus,
  codeOf,
  corpusOf,
  type SitePlace,
  siteAt,
  sitesIn,
  textAt,
} from "./corpus.js";
import { type Accepted, Healths, type Proposal, renew } from "./health.js";
import { type Doer, filesNamed, logged, pagesNamed, unnamed } from "./log.js";
import { Measuring, type SiteNow } from "./measuring.js";
import { asNotebooks, isNotebooks, readersIn } from "./notebooks.js";
import { blockHashes, escaped, type PageTexts, withoutCode } from "./page.js";
import { renderReport } from "./report.js";
import { newRun, Writer } from "./run.js";
import {
  emptyPage,
  emptyState,
  type PageRecord,
  readState,
  type SiteState,
  statementsOf,
  takeBack,
} from "./state.js";
import { type Say, TEXTS, type TextKey } from "./texts.js";
import { hashOf } from "./words.js";
import type { Begun, Worked } from "./workflow.js";

const STATE = ".site/state.json";
/** The settings, and what they are when nobody set them. */
export const QUIET = { key: "quiet", default: "5" } as const;
export const LIMIT = { key: "limit", default: "20" } as const;
export const NOTIFY = "notify";
/** Its waits (ms): a minute of the files' rest, and between a change and a look at it. */
export const TIMES = { minute: 60_000, look: 1000 };

const under = (uri: string, folder: string) => uri === folder || uri.startsWith(`${folder}/`);
const failure = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface PageStatus {
  page: { file: string; title: string };
  state: PageState;
  statements: number;
  files: number;
  error?: string;
}

/** The texts in the workspace's language. */
export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key: TextKey, vars = {}) =>
    t
      ? t(key, TEXTS[key], vars)
      : TEXTS[key].replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
}

export const pageTexts = (say: Say): PageTexts => ({
  sources: say("page.sources"),
  nothing: say("page.nothing"),
  data: (file) => say("page.data", { file }),
  modules: say("page.modules"),
  flow: (sources) => say("page.flow", { sources }),
  also: (pages) => say("page.also", { pages }),
  place(p) {
    if (p.page !== undefined) return say("place.page", { page: p.page });
    if (p.slide !== undefined) return say("place.slide", { slide: p.slide });
    if (p.time !== undefined) return say("place.time", { time: clock(p.time) });
    if (p.sheet !== undefined)
      return p.startRow === undefined
        ? p.sheet
        : say("place.sheet", { sheet: p.sheet, from: p.startRow, to: p.endRow ?? p.startRow });
    if (p.startLine !== undefined)
      return p.endLine === undefined || p.endLine === p.startLine
        ? say("place.line", { from: p.startLine })
        : say("place.lines", { from: p.startLine, to: p.endLine });
    return "";
  },
});

/** The pages that stand so, each with why. */
const waitingIn = (say: Say, pages: readonly PageStatus[], states: readonly PageState[]) =>
  pages.flatMap(({ page, state, error }) =>
    states.includes(state)
      ? [{ ...page, why: say(`state.${state}.text` as TextKey, { error }) }]
      : [],
  );

export class Sites {
  #ws: Workspace;
  /** The states read, by site, with the text they come from. */
  #states = new Map<string, { text: string | undefined; state: SiteState }>();
  /** When a file of each site changed last. */
  #touched = new Map<string, number>();
  /** When its last job started: it reads what changed before. */
  #started = new Map<string, number>();
  /** The sites to look at once their running job ends. */
  #pending = new Set<string>();
  /** The last step taken on each site's run. */
  #turns = new Map<string, Promise<unknown>>();
  readonly measuring = new Measuring((site) => ({
    read: (name) => textAt(this.#ws, `${site}/${name}`),
    write: (name, text) => this.#file(site, name).write(text),
  }));

  readonly health = new Healths((site, project) => ({
    read: (name) => textAt(this.#ws, `${site}/${name}`),
    write: (name, text) => this.#file(site, name).write(text),
    changed: async (path) => {
      const { mount, path: at } = this.#ws.resource(addressOf(`${project}/${path}`));
      const stats = await mount.require(ProjectFiles).files.stats(`/${at}`);
      return stats?.kind === "file" ? stats.lastModified : undefined;
    },
  }));

  constructor(ws: Workspace) {
    this.#ws = ws;
  }

  #jobs = (): SiteJobsApi => this.#ws.requireFor(SiteJobs, undefined);
  #file = (site: string, name: string) =>
    this.#ws.resource(addressOf(`${site}/${name}`)).requireFor(FileContent, undefined);

  /** The tables among a site's sources, and their copies in its folder. `save`: as whoever writes. */
  #data(
    site: SitePlace,
    corpus: Corpus,
    save: DataFolder["save"] = (file, text) => this.#file(site.uri, file).write(text),
  ): DataFolder {
    const ws = this.#ws;
    return {
      read: (file) => textAt(ws, `${site.uri}/${file}`),
      save,
      remove: async (file) => void (await this.#file(site.uri, file).remove()),
      rows: async (path) => {
        if (!corpus.tables.has(path)) return undefined;
        const bytes = await this.#file(site.project, path).bytes();
        if (!bytes || bytes.length > MAX_BYTES) return undefined;
        const rows = rowsOf(path, bytes);
        return Array.isArray(rows) && !tooLarge(rows) ? rows : undefined;
      },
    };
  }

  async setting(key: string, fallback: string): Promise<string> {
    const ws = this.#ws;
    const value = ws.registry.has(Settings.id)
      ? await ws.require(Settings).get(`${ID}/${key}`)
      : undefined;
    return typeof value === "string" ? value : fallback;
  }

  /** The owner's model, when there is one and its key can be had now. */
  async model(): Promise<ModelApi | undefined> {
    const ws = this.#ws;
    if (!ws.registry.has(Model.id)) return undefined;
    const model = ws.requireFor(Model, undefined);
    return (await model.ready()) ? model : undefined;
  }

  async contents(site: SitePlace): Promise<Contents> {
    return parseContents((await textAt(this.#ws, `${site.uri}/${CONTENTS}`)) ?? "");
  }

  /** The sites written here once. */
  known = (): Promise<string[]> => this.#jobs().known();

  /** All there is to know of a site now. */
  async now(site: SitePlace): Promise<SiteNow> {
    const [contents, state, say] = await Promise.all([
      this.contents(site),
      this.state(site.uri),
      sayIn(this.#ws),
    ]);
    return { site, contents, state, say, corpus: await corpusOf(this.#ws, site, contents.sources) };
  }

  async state(site: string): Promise<SiteState> {
    const text = await textAt(this.#ws, `${site}/${STATE}`);
    const kept = this.#states.get(site);
    if (kept && kept.text === text) return kept.state;
    const state = text === undefined ? emptyState() : readState(text);
    this.#states.set(site, { text, state });
    return state;
  }

  async #keep(site: string, state: SiteState): Promise<void> {
    const text = JSON.stringify(state);
    await this.#file(site, STATE).write(text);
    this.#states.set(site, { text, state });
  }

  /** The job that writes a site now, as the index has it. */
  async active(site: string): Promise<JobInfo | undefined> {
    const ws = this.#ws;
    const id = await this.#jobs().active(site);
    if (!id || !ws.registry.has(Jobs.id)) return undefined;
    const job = await ws
      .require(Jobs)
      .get(id)
      .catch(() => undefined);
    if (job && job.ended === undefined) return job;
    await this.#jobs().ended(site, id);
    return undefined;
  }

  // ---- where its pages stand ----

  /** Where each page of a site stands, those no longer in its contents last. */
  async status(site: SitePlace): Promise<{ contents: Contents; pages: PageStatus[] }> {
    const [contents, state, job] = await Promise.all([
      this.contents(site),
      this.state(site.uri),
      this.active(site.uri),
    ]);
    const { run } = state;
    const writing = run && job?.id === run.job ? run.pages[run.at] : undefined;
    const pages = await Promise.all(
      contents.pages.map(async (page): Promise<PageStatus> => {
        const record = state.pages[page.file];
        const text = await textAt(this.#ws, `${site.uri}/${page.file}`);
        const said = (record?.saved?.written ?? []).flatMap(([, w]) => statementsOf(w));
        const files = new Set(
          said.flatMap((s) => s.facts.flatMap((id) => record?.facts[id]?.path ?? [])),
        );
        return {
          page,
          state: page.file === writing ? "writing" : this.#standing(page, record, text),
          statements: said.length,
          files: files.size,
          ...(record?.mark === "failed" && record.error && { error: record.error }),
        };
      }),
    );
    const listed = new Set(contents.pages.map((p) => p.file));
    for (const file of Object.keys(state.pages)) {
      if (listed.has(file) || !state.pages[file]?.saved) continue;
      if ((await textAt(this.#ws, `${site.uri}/${file}`)) === undefined) continue;
      pages.push({ page: { file, title: file }, state: "left", statements: 0, files: 0 });
    }
    return { contents, pages };
  }

  #standing(page: SitePage, record: PageRecord | undefined, text: string | undefined): PageState {
    if (record?.mark === "failed") return "failed";
    const saved = record?.saved;
    if (text === undefined) return "planned";
    // a file of that name nobody wrote here is a person's
    if (!saved) return "edited";
    if (record?.mark === "outdated") return "outdated";
    if (JSON.stringify(saved.topics) !== JSON.stringify(page.topics.map((t) => t.key)))
      return "outdated";
    if (hashOf(text) !== saved.hash) return "edited";
    return record?.mark === "nothing" ? "nothing" : "current";
  }

  // ---- the jobs ----

  /** Starts writing a site: the job, or the one that writes it already. A job that waits for the
   * files to rest gives way to a person's. */
  async start(
    title: string,
    params: WriteParams,
    jobs: SiteJobsApi = this.#jobs(),
  ): Promise<{ job: string } | { busy: string }> {
    const ws = this.#ws;
    // neither brings a page up to date: a change of files still starts what does
    const aside = params.mode === "measure" || params.mode === "health";
    const job = await this.active(params.site);
    if (job) {
      const begun = (await this.state(params.site)).run?.job === job.id;
      if (params.auto || begun || job.starter) return { busy: job.id };
      await ws.require(Jobs).cancel(job.id);
      await this.#jobs().ended(params.site, job.id);
    }
    if (!aside) this.#started.set(params.site, Date.now());
    const id = await jobs.start(title, params);
    if (aside && job) this.#pending.add(params.site);
    this.#tell(params.site);
    return { job: id };
  }

  /** Has a site written once the job that runs on it ends. */
  later = (site: SitePlace): void => void this.#pending.add(site.uri);

  /** Whether `job` writes the site: another one may have taken its place. */
  async #owns(site: string, job: string): Promise<boolean> {
    const active = await this.#jobs().active(site);
    return !active || active === job;
  }

  /** Takes the steps of a site's run one after the other: a host that gave this runtime up for
   * asleep runs a step again while the first still works, and both would move the same run on. */
  #inTurn<T>(site: string, step: () => Promise<T>): Promise<T> {
    const turn = (this.#turns.get(site) ?? Promise.resolve()).then(step);
    const done = turn.catch(() => {});
    this.#turns.set(site, done);
    void done.then(() => {
      if (this.#turns.get(site) === done) this.#turns.delete(site);
    });
    return turn;
  }

  begin = (job: string, params: WriteParams): Promise<Begun> =>
    this.#inTurn(params.site, () => this.#begin(job, params));
  work = (
    job: string,
    params: WriteParams,
    caller: string | undefined,
    user: string,
    runtime: Runs,
  ): Promise<Worked> =>
    this.#inTurn(params.site, () => this.#work(job, params, caller, user, runtime));
  finish = (job: string, params: WriteParams & { error?: string }) =>
    this.#inTurn(params.site, () => this.#finish(job, params));

  /** Remembers the text a page was added with. */
  given = (site: string, file: string, text: string, sources: string): Promise<void> =>
    this.#inTurn(site, async () => {
      const state = await this.state(site);
      state.pages[file] = {
        ...emptyPage(),
        given: { blocks: blockHashes(text, sources), sources },
      };
      await this.#keep(site, state);
      this.#tell(site);
    });

  /** Adds a line to a site's log. */
  note = (
    site: SitePlace,
    by: Doer,
    what: (say: Say, contents: Contents) => readonly string[],
  ): Promise<void> =>
    this.#inTurn(site.uri, async () => this.#note(await this.now(site), by, what));

  async #note(
    { site, contents, corpus, say }: Pick<SiteNow, "site" | "contents" | "corpus" | "say">,
    by: Doer,
    what: (say: Say, contents: Contents) => readonly string[],
  ): Promise<void> {
    const before = await textAt(this.#ws, `${site.uri}/${LOG}`);
    // a person's own file of that name
    if (before?.trim() && !before.includes(KEPT_BY_SITE)) return;
    const kept = before && unnamed(before, corpus.files, say);
    const lines = what(say, contents).filter(Boolean);
    const title = contents.title || site.name;
    const text = lines.length
      ? logged(kept, { title, at: Date.now(), by, what: lines, say })
      : kept;
    if (text !== undefined && text !== before) await this.#file(site.uri, LOG).write(text);
  }

  /** Who a job is of. */
  async #doer(job: string): Promise<Doer> {
    const ws = this.#ws;
    if (!ws.registry.has(Jobs.id)) return {};
    const info = await ws
      .require(Jobs)
      .get(job)
      .catch(() => undefined);
    return { user: info?.starter ?? "", ...(info?.agent && { agent: agentOf(info.agent).name }) };
  }

  /** What is proposed for a site, as far as it can still be done. */
  proposals = async (site: SitePlace): Promise<{ now: SiteNow; proposals: Proposal[] }> => {
    const now = await this.now(site);
    return { now, proposals: await this.health.proposals(now) };
  };

  /** Does what was accepted, but for the topics, which its contents have by now (`added`: their
   * pages), and never proposes again what was refused. For `caller`: whether pages are to be
   * written. */
  decide = (
    site: SitePlace,
    { links, claims, topics }: Accepted,
    o: { refused: readonly string[]; added: readonly string[]; by: Doer; caller?: string },
  ): Promise<boolean> =>
    this.#inTurn(site.uri, async () => {
      const now = await this.now(site);
      const renewed = claims.filter((p) => renew(now, p));
      const led = new Map<string, string[]>();
      for (const { a, b } of links)
        for (const [from, to] of [[a, b] as const, [b, a] as const])
          led.set(from, [...(led.get(from) ?? []), to]);
      const linked: string[] = [];
      for (const [file, to] of led)
        if (await this.#lead(now, file, to, o.caller)) linked.push(file);
      await this.#keep(site.uri, now.state);
      const done = [...links, ...claims, ...topics].map((p) => p.id);
      await this.health.settle(now, done, o.refused);
      await this.#health(now);
      const pages = [...new Set(renewed.map((p) => p.file))];
      await this.#note(now, o.by, (say, contents) => [
        o.added.length ? say("log.topics", { pages: pagesNamed(contents, o.added) }) : "",
        linked.length ? say("log.linked", { pages: pagesNamed(contents, linked) }) : "",
        pages.length ? say("log.renewed", { pages: pagesNamed(contents, pages) }) : "",
        o.refused.length ? say("log.refused", { count: o.refused.length }) : "",
      ]);
      this.#tell(site.uri);
      return renewed.length > 0 || o.added.length > 0;
    });

  /** Has a page lead to others: at once, with no request to the model. */
  async #lead(
    { site, contents, state, say }: SiteNow,
    file: string,
    to: readonly string[],
    caller?: string,
  ): Promise<boolean> {
    const uri = `${site.uri}/${file}`;
    const text = await textAt(this.#ws, uri);
    if (text === undefined) return false;
    state.pages[file] ??= emptyPage();
    const record = state.pages[file] as PageRecord;
    const files = [...new Set([...(record.also?.files ?? []), ...to])];
    const sources = (record.saved ?? record.given)?.sources ?? say("page.sources");
    // those its own text leads to need no other link
    const before = record.also?.line;
    const theirs = pagesLinked(before ? text.replace(before, "") : text);
    const line = alsoLine(files, contents, (pages) => say("page.also", { pages }), theirs);
    const next = withAlso(text, before, line, sources);
    if (next === text) return false;
    if (caller) this.#ws.require(Access).assert(addressOf(uri), "write", { caller });
    await this.#ws.resource(addressOf(uri)).requireFor(FileContent, caller).write(next);
    record.also = { files, line };
    for (const page of [record.saved, record.given])
      if (page)
        page.blocks = [
          ...new Set([...page.blocks, ...oursOf({ ...record, also: { files, line } })]),
        ];
    // the page is as it was saved, but for this line
    if (record.saved?.hash === hashOf(text)) record.saved.hash = hashOf(next);
    return true;
  }

  /** The report of a site's health, as the site is now. */
  async #health(now: SiteNow): Promise<void> {
    const { pages } = await this.status(now.site);
    await this.health.report(now, waitingIn(now.say, pages, ["planned", "failed"]));
  }

  /** Takes what would run as code out of the pages written before `${` was kept out of them, for
   * `caller`; false while the site is being written. */
  withoutCode = (site: SitePlace, caller?: string): Promise<boolean> =>
    this.#inTurn(site.uri, async () => {
      const state = await this.state(site.uri);
      const { run } = state;
      const found = [];
      for (const [file, { saved }] of Object.entries(state.pages)) {
        const text = saved && (await textAt(this.#ws, `${site.uri}/${file}`));
        const next = saved && text !== undefined && withoutCode(text, saved);
        if (next) found.push({ file, saved, next, same: hashOf(text) === saved.hash });
      }
      if (!found.length) return true;
      if (run && (await this.active(site.uri))?.id === run.job) return false;
      for (const { file, saved, next, same } of found) {
        const uri = addressOf(`${site.uri}/${file}`);
        await this.#ws.resource(uri).requireFor(FileContent, caller).write(next.text);
        saved.blocks = next.blocks;
        if (same) saved.hash = hashOf(next.text);
      }
      await this.#keep(site.uri, state);
      this.#tell(site.uri);
      return true;
    });

  async #begin(job: string, params: WriteParams): Promise<Begun> {
    if (!(await this.#owns(params.site, job))) return { ok: false };
    if (params.mode === "measure") {
      if (await this.measuring.runs(params.site, job)) return { ok: true };
      const site = await siteAt(this.#ws, addressOf(params.site));
      if (!site) return { ok: false };
      await this.measuring.begin(job, await this.now(site));
      this.#tell(site.uri);
      return { ok: true };
    }
    if (params.mode === "health") {
      const site = await siteAt(this.#ws, addressOf(params.site));
      if (!site) return { ok: false };
      await this.health.begin(job, await this.now(site));
      this.#tell(site.uri);
      return { ok: true };
    }
    const state = await this.state(params.site);
    // the step ran before, and its answer was lost
    if (state.run?.job === job) return { ok: true };
    if (params.auto) {
      const quiet = Number(await this.setting(QUIET.key, QUIET.default)) * TIMES.minute;
      const left = (this.#touched.get(params.site) ?? 0) + quiet - Date.now();
      if (left > 0) return { ok: true, wait: Math.ceil(left / 1000) };
    }
    const site = await siteAt(this.#ws, addressOf(params.site));
    if (!site) return { ok: false };
    // another's that was stopped
    await this.#leave(site.uri, state);
    const run = newRun(job, await this.contents(site), params);
    if (params.facts) run.pages = await this.measuring.give(await this.now(site));
    state.run = run;
    await this.#keep(site.uri, state);
    this.#tell(site.uri);
    return { ok: true };
  }

  /** Ends a run where it is: a page's text that was not written yet is given up. */
  async #leave(site: string, state: SiteState): Promise<void> {
    const file = state.run?.put && state.run.pages[state.run.at];
    if (file) takeBack(state, await textAt(this.#ws, `${site}/${file}`));
    state.run = undefined;
  }

  async #work(
    job: string,
    params: WriteParams,
    caller: string | undefined,
    user: string,
    runtime: Runs,
  ): Promise<Worked> {
    const log: string[] = [];
    const over = (error?: string): Worked => ({
      done: true,
      pages: 0,
      total: 0,
      log,
      ...(error !== undefined && { error }),
    });
    const ws = this.#ws;
    if (params.mode === "measure" || params.mode === "health")
      try {
        const [site, model] = await Promise.all([siteAt(ws, addressOf(params.site)), this.model()]);
        if (!site) return over();
        if (!model) return over("No model answers");
        const aside = params.mode === "health" ? this.health : this.measuring;
        return await aside.work(job, await this.now(site), model, user);
      } catch (e) {
        return over(failure(e));
      }
    const state = await this.state(params.site);
    const { run } = state;
    if (run?.job !== job) return over();
    const before = this.#states.get(params.site)?.text;
    try {
      const site = await siteAt(ws, addressOf(params.site));
      if (!site) return over();
      const [contents, model, limit, say] = await Promise.all([
        this.contents(site),
        this.model(),
        this.setting(LIMIT.key, LIMIT.default),
        sayIn(ws),
      ]);
      if (!model) throw new Error("No model answers");
      const at = run.at;
      const corpus = await corpusOf(ws, site, contents.sources);
      const repository = await codeOf(ws, site, corpus);
      const save = async (file: string, text: string) => {
        const uri = addressOf(`${site.uri}/${file}`);
        if (caller) ws.require(Access).assert(uri, "write", { caller });
        await this.#file(site.uri, file).write(text);
      };
      const writer = new Writer({
        site,
        contents,
        corpus,
        state,
        params,
        model,
        caller: user,
        texts: pageTexts(say),
        limit: Number(limit),
        read: (file) => textAt(ws, `${site.uri}/${file}`),
        save,
        ...(repository && { repository }),
        commit: () => commitOf(runtime, ws, site.project),
        ...((await isNotebooks(ws, site)) && { charts: this.#data(site, corpus, save) }),
        chartTitle: ({ x, y, by }) =>
          by ? say("chart.title.by", { x, y, by }) : say("chart.title", { x, y }),
        log: (line) => log.push(line),
      });
      let next = await writer.step();
      // the same step ran elsewhere meanwhile (this runtime was given up for asleep): its word
      // stands, and the run goes on from there
      if ((await textAt(ws, `${site.uri}/${STATE}`)) !== before) {
        this.#states.delete(site.uri);
        return { done: false, pages: at, total: run.pages.length, log };
      }
      await this.#keep(site.uri, state);
      if (run.at !== at) this.#tell(site.uri);
      // the pages are done: what came since, and rests in no topic, may ask for a new one
      if (next === "done" && !params.only && !params.facts) {
        const now = { site, contents, corpus, state, say };
        if (await this.health.fresh(now, model, user, (line) => log.push(line))) next = "more";
      }
      return {
        done: next === "done",
        pages: Math.min(run.at, run.pages.length),
        total: run.pages.length,
        log,
      };
    } catch (e) {
      await this.#keep(params.site, state).catch(() => {});
      return over(failure(e));
    }
  }

  async #finish(job: string, params: WriteParams & { error?: string }) {
    const ws = this.#ws;
    if (params.mode === "measure") {
      const site = await siteAt(ws, addressOf(params.site));
      if (!site) return null;
      await this.measuring.finish(job, await this.now(site), params.error);
      await this.#jobs().ended(site.uri, job);
      this.#tell(site.uri);
      return null;
    }
    if (params.mode === "health") return this.#checked(job, params);
    const state = await this.state(params.site);
    const { run } = state;
    if (run?.job !== job) return null;
    const site = await siteAt(ws, addressOf(params.site));
    if (!site) return null;
    const say = await sayIn(ws);
    await this.#leave(site.uri, state);
    state.checked = Date.now();
    const corpus = await corpusOf(ws, site, (await this.contents(site)).sources);
    // the pages this run did not look at may rest on what went, or was hidden, since
    for (const record of Object.values(state.pages)) {
      const said = (record.saved?.written ?? []).flatMap(([, w]) => statementsOf(w));
      const facts = said.flatMap((s) => s.facts.map((id) => record.facts[id]));
      const tables = record.charts?.drawn.map((c) => c.path) ?? [];
      if (facts.some((f) => !f || !corpus.stands(f)) || !tables.every((t) => corpus.tables.has(t)))
        record.mark ??= "outdated";
      forget(record, corpus);
    }
    if (Object.keys(state.data ?? {}).length) {
      const readers = new Set([...Object.keys(state.pages), ...(await readersIn(ws, site))]);
      await followTables(state, this.#data(site, corpus), [...readers]);
    }
    await this.#keep(site.uri, state);
    await this.#jobs().ended(site.uri, job);
    const { contents, pages } = await this.status(site);
    const marked = pages.filter((p) => p.state === "outdated").length;
    const title = contents.title || site.name;
    if (params.mode === "write") {
      await this.#file(site.uri, REPORT).write(
        renderReport({
          title,
          folder: site.folder,
          contents,
          state,
          waiting: waitingIn(say, pages, ["planned", "outdated", "failed", "edited"]),
          unread: corpus.unread,
          stands: corpus.stands,
          say,
        }),
      );
    }
    if (params.mode === "write" && (await isNotebooks(ws, site)))
      await asNotebooks(ws, site, contents, Object.keys(state.pages)).catch((e) =>
        console.error(`${ID}: the menu of ${site.uri} was not brought up to date:`, e),
      );
    await this.measuring.refresh(await this.now(site));
    const count = run.written.length;
    const by = await this.#doer(job);
    const { came, proposed } = await this.health.written(
      await this.now(site),
      !params.only && !params.facts && !params.error,
    );
    await this.#health(await this.now(site));
    await this.#note({ site, contents, corpus, say }, by, () => [
      came.length
        ? say("log.read", { count: came.length, files: filesNamed(site.folder, came) })
        : "",
      count ? say("log.written", { count, pages: pagesNamed(contents, run.written) }) : "",
      params.mode === "mark" && marked ? say("log.marked", { count: marked }) : "",
      params.error ? say("log.failed", { error: escaped(params.error) }) : "",
    ]);
    if (proposed) this.#propose(site, title, proposed);
    const text = params.error
      ? say("notice.failed", { site: title, error: params.error })
      : params.mode === "mark"
        ? marked && say("notice.marked", { site: title, count: marked })
        : run.left
          ? say("notice.left", { site: title, count, left: run.left })
          : count && say("notice.written", { site: title, count });
    // whoever started it is told of its end by the jobs' own notice
    if (text && params.auto && ws.registry.has(Workbench.id))
      ws.require(Workbench).notify(
        params.error ? "error" : params.mode === "mark" ? "info" : "success",
        ({ sees }) => (sees(addressOf(site.uri)) ? text : undefined),
        {
          setting: `${ID}/${NOTIFY}`,
          ...(params.mode === "write" && {
            actions: [
              {
                label: say("notice.report"),
                command: "system.files/open",
                args: { uri: addressOf(`${site.uri}/${REPORT}`) },
              },
            ],
          }),
        },
      );
    this.#tell(site.uri);
    return { written: count, left: run.left };
  }

  /** Ends a check of its health. */
  async #checked(job: string, params: WriteParams & { error?: string }): Promise<null> {
    const site = await siteAt(this.#ws, addressOf(params.site));
    if (!site) return null;
    const count = await this.health.finish(job, await this.now(site), params.error);
    if (count === undefined) return null;
    const now = await this.now(site);
    const by = await this.#doer(job);
    await this.#health(now);
    await this.#note(now, by, (say) => [
      params.error
        ? say("log.failed", { error: escaped(params.error) })
        : say("log.checked", { count }),
    ]);
    await this.#jobs().ended(site.uri, job);
    // whoever started it is told of its end by the jobs' own notice
    if (count && !by.user) this.#propose(site, now.contents.title || site.name, count);
    this.#tell(site.uri);
    return null;
  }

  /** Tells the members that there is something to decide on. */
  #propose(site: SitePlace, title: string, count: number): void {
    const ws = this.#ws;
    if (!ws.registry.has(Workbench.id)) return;
    void sayIn(ws).then((say) =>
      ws
        .require(Workbench)
        .notify(
          "info",
          ({ sees }) =>
            sees(addressOf(site.uri)) ? say("notice.proposed", { site: title, count }) : undefined,
          {
            setting: `${ID}/${NOTIFY}`,
            actions: [
              {
                label: say("notice.report"),
                command: "system.files/open",
                args: { uri: addressOf(`${site.uri}/${HEALTH}`) },
              },
            ],
          },
        ),
    );
  }

  /** The explorer asks again about a site's pages, and the Sites view about the sites. */
  #tell(site: string): void {
    const uris = [addressOf(site), addressOf(`${site}/${CONTENTS}`)];
    const pages = Object.keys(this.#states.get(site)?.state.pages ?? {});
    uris.push(...pages.map((file) => addressOf(`${site}/${file}`)));
    this.#ws.publish(FileInfoChanged, { uris });
    this.#ws.publish(SitesChanged, {});
  }

  // ---- what a change of files starts ----

  /** Follows the files of the sites written here; returns what stops it. */
  follow(): () => void {
    const ws = this.#ws;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** What changed, and when. */
    const uris = new Map<string, number>();
    const look = async () => {
      const changed = [...uris];
      uris.clear();
      const known = await this.#jobs().known();
      for (const uri of known) {
        if (stopped) return;
        const site = await siteAt(ws, addressOf(uri));
        if (!site) {
          await this.#jobs().forget(uri);
          continue;
        }
        const { sources } = await this.contents(site);
        const mine = changed.filter(
          ([u]) =>
            under(u, site.project) &&
            // no site is a source of another: two would start each other for ever
            !known.some((other) => under(u, other)) &&
            // a folder moved or removed: any file of it
            (chosen(sources, u.slice(site.project.length + 1)) || !/\.[^./]+$/.test(u)),
        );
        const last = Math.max(0, ...mine.map(([, at]) => at));
        if (last <= (this.#started.get(site.uri) ?? 0)) continue;
        this.#touched.set(site.uri, last);
        await this.#update(site);
      }
    };
    const offChanges = ws.registry.has(ProjectChanges.id)
      ? ws.require(ProjectChanges).subscribe((batch) => {
          const moved = batch.uris.map(plainUri);
          for (const uri of moved) if (!uri.includes("/.site/")) uris.set(uri, Date.now());
          this.#moved(moved);
          if (!uris.size) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            look().catch((e) => console.error(`${ID}: a change was not followed:`, e));
          }, TIMES.look);
        })
      : () => {};
    const offJobs = ws.registry.has(Jobs.id)
      ? ws.require(Jobs).onChange(({ job, ended }) => {
          if (!ended || job.fragment !== ID) return;
          const [site] = job.resources ?? [];
          if (!site) return;
          void (async () => {
            await this.#jobs().ended(site, job.id);
            this.#tell(site);
            if (stopped || !this.#pending.delete(site)) return;
            const place = await siteAt(ws, addressOf(site));
            if (place) await this.#update(place);
          })().catch((e) => console.error(`${ID}: a job's end was not followed:`, e));
        })
      : () => {};
    // a member's new level gives or takes the rows and buttons of a view that stays open
    const offMembers = ws.registry.has(Members.id)
      ? ws.require(Members).onChange(() => void ws.publish(SitesChanged, {}))
      : () => {};
    // a site made or copied in shows once the chain read its contents page
    const read = new Map<string, string>();
    const offProducts = ws.requireFor(Products, undefined).onChange((project) => {
      void sitesIn(ws, project)
        .then((found) => {
          const now = found.map((site) => site.uri).join("\n");
          if ((read.get(project) ?? "") !== now) ws.publish(SitesChanged, {});
          read.set(project, now);
        })
        .catch(() => {});
    });
    return () => {
      stopped = true;
      offProducts();
      offMembers();
      clearTimeout(timer);
      offChanges();
      offJobs();
    };
  }

  /** A contents page, or a page of a site, changed, or a folder went: the Sites view reads again. */
  #moved(uris: readonly string[]): void {
    const sites = [...this.#states.keys()];
    const own = (uri: string) =>
      uri.endsWith(`/${CONTENTS}`) || sites.some((site) => under(uri, site) || under(site, uri));
    if (uris.some((uri) => !uri.includes("/.site/") && own(uri)))
      this.#ws.publish(SitesChanged, {});
  }

  async #update(site: SitePlace): Promise<void> {
    const [contents, model, say] = await Promise.all([
      this.contents(site),
      this.model(),
      sayIn(this.#ws),
    ]);
    // no page of the owner's holds the model's key now: the next change, or Write, does it
    if (!model) return;
    const started = await this.start(say("job.auto", { site: contents.title || site.name }), {
      site: site.uri,
      mode: contents.onChange === "mark" ? "mark" : "write",
      auto: true,
    });
    if ("busy" in started) this.#pending.add(site.uri);
  }
}

/** Evidence that went is not kept: a reader of the site may not open its file any more. What it was
 * found in is judged anew, should it come back. */
function forget(record: PageRecord, corpus: Corpus): void {
  for (const [id, fact] of Object.entries(record.facts))
    if (!corpus.stands(fact)) delete record.facts[id];
  if (record.charts)
    record.charts.dropped = record.charts.dropped.filter((c) => corpus.tables.has(c.path));
  if (record.flow) {
    const stands = (s: { facts: string[] }) => s.facts.every((id) => record.facts[id]);
    record.flow.steps = record.flow.steps.filter(stands);
    record.flow.dropped = record.flow.dropped.filter(stands);
  }
  for (const topic of Object.values(record.topics)) {
    topic.seen = topic.seen.filter(corpus.has);
    topic.facts = topic.facts.filter((id) => record.facts[id]);
  }
}

const all = new WeakMap<Workspace, Sites>();
export function sitesOf(ws: Workspace): Sites {
  const own = all.get(ws) ?? new Sites(ws);
  all.set(ws, own);
  return own;
}
