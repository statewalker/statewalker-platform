// The summaries of a workspace: what there is to sum up (the texts the build fragment's chain read of
// the files, in the projects an owner turned it on for), the job that does it a few at a time, and
// what starts that job. A summary is kept by the fingerprint of what it was made from: nothing is
// asked twice for the same text, wherever it lies.

import {
  type JobInfo,
  Jobs,
  Projects,
  plainUri,
  type RuntimeApi,
  type StepScope,
  type Workspace,
  within,
} from "@statewalker/core.sdk";
import { PIECES, type PiecesRow, Products, SPLIT } from "@statewalker/fragment.build/api";
import { ListCollections, ListDocuments, SUFFIX } from "@statewalker/fragment.collections/api";
import { Model, type ModelApi, Usage } from "@statewalker/system.agents/api";
import { Unanswered } from "@statewalker/system.agents/data";
import { ProjectChanges } from "@statewalker/system.files/api";
import { type Choice, ID, type Kept, type MakeParams, Store, SummariesChanged } from "./api.js";
import { STEP } from "./step.js";
import { sayIn } from "./texts.js";
import {
  collectionKey,
  type Folder,
  fileKey,
  foldersOf,
  partsOf,
  type TextFile,
  treeOf,
} from "./tree.js";
import type { Worked } from "./workflow.js";
import { describeFile, describeSet } from "./write.js";

/** After a change, how long files rest before they are summed up, and how soon a change is looked at
 * (ms). How long after it stopped the work is tried again when the runtime wakes. How many summaries
 * a step makes at once, and after how many the search is given them. How often a text is tried that the
 * model fails on, and how long between (ms). */
export const LIMITS = {
  restMs: 120_000,
  lookMs: 1000,
  againMs: 3_600_000,
  atOnce: 4,
  given: 100,
  tries: 3,
  betweenMs: 5000,
};

const extensionOf = (path: string) => /[^/]\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
/** Whether a project's choice takes a file; what names the documents of a collection is none. */
export const takes = ({ extensions, exclude = [] }: Choice, path: string): boolean =>
  !path.endsWith(SUFFIX) &&
  (!extensions?.length || extensions.includes(extensionOf(path))) &&
  !exclude.some((folder) => within(path, folder));

/** A summary to make. */
interface Missing {
  key: string;
  make(model: ModelApi): Promise<Kept>;
}

export class Summaries {
  #ws: Workspace;
  /** When a file of the projects changed last, and when the last job began. */
  #touched = 0;
  #started = 0;
  /** Made since the search was given them. */
  #fresh = 0;
  /** How often the model failed on each, in the job that works now. */
  #failures = new Map<string, number>();
  #job = "";

  constructor(ws: Workspace) {
    this.#ws = ws;
  }

  get #store() {
    return this.#ws.requireFor(Store, undefined);
  }
  get #products() {
    return this.#ws.requireFor(Products, undefined);
  }

  /** The model, when the owner chose one. */
  async model(): Promise<ModelApi | undefined> {
    const { registry } = this.#ws;
    const model = registry.has(Model.id) ? this.#ws.requireFor(Model, undefined) : undefined;
    return model && (await model.ready()) ? model : undefined;
  }

  /** The files of a project that `choice` takes and that hold text. `now`: as they were last read;
   * brought up to date first otherwise. */
  async files(project: string, choice: Choice, now = false): Promise<TextFile[]> {
    if (!now) await this.#products.ready(project, [SPLIT]);
    const rows = await this.#products.rows<PiecesRow>(project, PIECES);
    return rows.flatMap(({ path, value: { hash, pieces } }) =>
      pieces && takes(choice, path) ? [{ path, hash, pieces }] : [],
    );
  }

  /** The projects it is on for. */
  async chosen(): Promise<[project: string, choice: Choice][]> {
    const all = await this.#store.projects();
    return all.flatMap(([project, choice]): [string, Choice][] =>
      choice ? [[project, choice]] : [],
    );
  }

  /** The projects it is on for, without those that are not there now. */
  async projects(): Promise<{ project: string; choice: Choice }[]> {
    const all = await this.chosen();
    const there = new Set((await this.places()).keys());
    return all.flatMap(([project, choice]) => (there.has(project) ? [{ project, choice }] : []));
  }
  /** Every place the chain reads, with its name: the mounts, and the projects. */
  async places(): Promise<Map<string, string>> {
    const ws = this.#ws;
    const at = (uri: string) => plainUri(uri).replace(/\/+$/, "");
    const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
    return new Map([
      ...ws.storages().map((m): [string, string] => [at(m.root), m.name]),
      ...projects.map((p): [string, string] => [at(p.uri), p.name]),
    ]);
  }

  async kept(keys: readonly string[]): Promise<Map<string, Kept>> {
    const found = await this.#store.get([...keys]);
    return new Map(keys.flatMap((key, i): [string, Kept][] => (found[i] ? [[key, found[i]]] : [])));
  }

  /** The documents of a collection among the files of `trees`, by the text they hold. */
  static documentsIn(
    documents: readonly { uri: string; path: string }[],
    files: ReadonlyMap<string, TextFile>,
  ): { path: string; hash: string }[] {
    return documents.flatMap(({ uri, path }) => {
      const file = files.get(plainUri(uri));
      return file ? [{ path, hash: file.hash }] : [];
    });
  }

  /** What there is, with what is missing of it: files, then folders, whose summaries are made from
   * those, then collections. `keys`: all that is in use. */
  async #plan(scope: Pick<StepScope, "runtime">) {
    const files = new Map<string, TextFile & { project: string }>();
    const trees: { project: string; tree: Folder }[] = [];
    for (const { project, choice } of await this.projects()) {
      const own = await this.files(project, choice);
      for (const file of own) files.set(`${project}/${file.path}`, { ...file, project });
      trees.push({ project, tree: treeOf(own) });
    }
    const missing = new Map<string, Missing>();
    const known = new Map<string, Kept>();
    const keys: string[] = [];
    const look = async (all: Missing[]) => {
      const kept = await this.kept(all.map((m) => m.key));
      for (const one of all) {
        if (known.has(one.key) || missing.has(one.key)) continue;
        keys.push(one.key);
        const found = kept.get(one.key);
        if (found) known.set(one.key, found);
        else missing.set(one.key, one);
      }
    };
    const textOf = (key: string) => {
      const kept = known.get(key);
      return kept && !kept.failed ? { text: kept.text } : {};
    };
    const set = (
      key: string,
      parts: { path: string; key: string }[],
      questions = false,
    ): Missing => ({
      key,
      make: (model) =>
        describeSet(
          model,
          parts.map(({ path, key }) => ({ path, ...textOf(key) })),
          questions,
        ),
    });
    await look(
      [...files.values()].map(({ hash, path, project }) => ({
        key: fileKey(hash),
        make: async (model) =>
          describeFile(model, (await this.#products.pieces(project, path)) ?? []),
      })),
    );
    const plan = (done: boolean) => ({ keys, missing: [...missing.values()], done });
    if (missing.size) return plan(false);
    for (const { tree } of trees) {
      const folders = foldersOf(tree);
      await look(folders.map((f) => set(f.key as string, partsOf(f))));
      // one is made from those in it: until they are there, it waits
      for (const f of folders)
        if (partsOf(f).some(({ key }) => missing.has(key)))
          missing.set(f.key as string, { key: "", make: async () => ({ text: "", topics: [] }) });
    }
    const ready = [...missing.values()].filter((m) => m.key);
    if (ready.length) return { ...plan(false), missing: ready };
    if (this.#ws.registry.command(ListCollections.id) && files.size) {
      const { collections } = await scope.runtime.run(ListCollections, {});
      const all: Missing[] = [];
      for (const { uri } of collections) {
        const found = await scope.runtime
          .run(ListDocuments, { collection: uri })
          .catch(() => undefined);
        const documents = Summaries.documentsIn(found?.documents ?? [], files);
        const key = collectionKey(documents);
        if (key)
          all.push(
            set(
              key,
              documents.map((d) => ({ path: d.path, key: fileKey(d.hash) })),
              true,
            ),
          );
      }
      await look(all);
    }
    return plan(!missing.size);
  }

  // ---- the job ----

  /** One step of the job: a few of the missing summaries. */
  async make(scope: StepScope, params: MakeParams): Promise<Worked> {
    const over = { done: true, made: 0, total: 0 };
    const active = await this.#store.active();
    if (active && active !== scope.job.id) return over;
    if (params.auto) {
      const left = this.#touched + LIMITS.restMs - Date.now();
      if (left > 0) return { ...over, done: false, wait: Math.ceil(left / 1000) };
    }
    this.#started = Date.now();
    const { keys, missing, done } = await this.#plan(scope);
    if (done) {
      // a storage that is out of reach just now keeps what was made of it
      const all = await this.chosen();
      if ((await this.projects()).length === all.length) await this.#store.keep(keys);
      await this.#give();
      return { ...over, made: keys.length, total: keys.length };
    }
    const model = await this.model();
    if (!model) throw new Error("No model is chosen, or its key can't be had now");
    if (this.#job !== scope.job.id) {
      this.#job = scope.job.id;
      this.#failures.clear();
    }
    // what failed comes after the others
    const failures = ({ key }: Missing) => this.#failures.get(key) ?? 0;
    const now = missing.sort((a, b) => failures(a) - failures(b)).slice(0, LIMITS.atOnce);
    const made = await Promise.allSettled(
      now.map(async ({ key, make }): Promise<[string, Kept]> => {
        try {
          return [key, await make(model)];
        } catch (e) {
          // the model answered, but nothing of use: not asked again and again
          if (e instanceof Unanswered) return [key, { text: "", topics: [], failed: true }];
          throw e;
        }
      }),
    );
    const kept = made.flatMap((m) => (m.status === "fulfilled" ? [m.value] : []));
    const refused = made.flatMap((m, i) =>
      m.status === "rejected" ? [{ key: (now[i] as Missing).key, why: m.reason as unknown }] : [],
    );
    for (const { key } of refused) this.#failures.set(key, (this.#failures.get(key) ?? 0) + 1);
    const last = refused.filter(({ key }) => (this.#failures.get(key) ?? 0) >= LIMITS.tries);
    // the model answers others: these texts are at fault, and hold up nothing else
    const answers = kept.length > 0 || (last.length > 0 && (await this.#answers(model)));
    if (answers)
      for (const { key, why } of last) {
        console.warn(`${ID}: the model gave no summary of one text:`, why);
        kept.push([key, { text: "", topics: [], failed: true }]);
      }
    await this.#store.put(kept);
    this.#fresh += kept.length;
    if (this.#fresh >= LIMITS.given) await this.#give();
    this.#ws.publish(SummariesChanged, {});
    if (refused[0] && !kept.length) throw refused[0].why;
    const total = keys.length;
    return {
      done: false,
      ...(refused.length > last.length ? { wait: LIMITS.betweenMs / 1000 } : {}),
      made: total - missing.length + kept.length,
      total,
    };
  }
  /** Whether the model answers at all. */
  async #answers(model: ModelApi): Promise<boolean> {
    try {
      await model.step(
        { messages: [{ role: "user", text: "Answer with the word yes." }] },
        { for: ID, use: "fast", maxTokens: 20 },
      );
      return true;
    } catch {
      return false;
    }
  }

  async finish(scope: StepScope, why: string | null): Promise<null> {
    await this.#give();
    await this.#store.ended(scope.job.id, why);
    this.#ws.publish(SummariesChanged, {});
    return null;
  }

  /** Has the chain take the summaries there are now, for the search. */
  async #give(): Promise<void> {
    if (!this.#fresh) return;
    this.#fresh = 0;
    await this.refresh();
  }
  async refresh(): Promise<void> {
    await this.#store.bump();
    this.#products.refresh();
    // projects nobody searches just now have their indexes brought up to date all the same
    for (const [project] of await this.#store.projects())
      void this.#products
        .ready(project, [STEP])
        .catch((e) => console.error(`${ID}: ${project} was not given its summaries:`, e));
  }

  /** Whether a job works now; one that ended unheard is forgotten. */
  async working(): Promise<boolean> {
    const id = await this.#store.active();
    if (!id) return false;
    if (!this.#ws.registry.has(Jobs.id)) return false;
    const job = await this.#ws
      .require(Jobs)
      .get(id)
      .catch(() => undefined);
    if (job && job.ended === undefined) return true;
    await this.#store.ended(id, null);
    return false;
  }

  /** Whether what is missing is being made, or will be soon: something changed since the last job
   * began, and there is a model. */
  async coming(): Promise<boolean> {
    return (await this.working()) || (this.#touched > this.#started && !!(await this.model()));
  }

  /** Starts the job, unless one works. */
  async start(params: MakeParams = {}): Promise<boolean> {
    if (await this.working()) return false;
    const say = await sayIn(this.#ws);
    await this.#store.start(say("job.make"), params);
    this.#ws.publish(SummariesChanged, {});
    return true;
  }

  /** Whether the owner's monthly limit is reached: a job would only fail. */
  async #spent(): Promise<boolean> {
    const { registry } = this.#ws;
    if (!registry.has(Usage.id)) return false;
    const { tokens, limit } = await this.#ws.requireFor(Usage, undefined).month();
    return limit !== undefined && tokens >= limit;
  }

  /** Starts the job when something is missing. */
  async look(runtime: RuntimeApi): Promise<void> {
    if (!(await this.projects()).length || (await this.working())) return;
    if (!(await this.model()) || (await this.#spent())) return;
    if (!(await this.#plan({ runtime })).done) await this.start({ auto: true });
  }

  /** Follows the files of the projects it is on for; answers what stops that. */
  follow(runtime: RuntimeApi): () => void {
    const ws = this.#ws;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const soon = (ms = LIMITS.lookMs) => {
      clearTimeout(timer);
      if (stopped) return;
      timer = setTimeout(() => {
        this.look(runtime).catch((e) => console.error(`${ID}: a change was not followed:`, e));
      }, ms);
    };
    const offs: (() => void)[] = [];
    if (ws.registry.has(ProjectChanges.id))
      offs.push(
        ws.requireFor(ProjectChanges, undefined).subscribe(({ uris }) => {
          void this.projects().then((all) => {
            const own = uris.map(plainUri).some((uri) =>
              // a collection may take documents of any project
              uri.endsWith(SUFFIX) ? all.length > 0 : all.some((p) => within(uri, p.project)),
            );
            if (!own) return;
            this.#touched = Date.now();
            soon();
          });
        }),
      );
    if (ws.registry.has(Jobs.id))
      offs.push(
        ws.require(Jobs).onChange(({ job, ended }) => {
          if (ended && job.fragment === ID) void this.#over(job, soon);
        }),
      );
    // what stopped goes on some time after: another month, another key
    void this.#store
      .stopped()
      .then((s) => {
        if (s && Date.now() - s.at > LIMITS.againMs) soon();
      })
      .catch(() => {});
    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const off of offs) off();
    };
  }

  async #over(job: JobInfo, soon: () => void): Promise<void> {
    await this.#store.ended(job.id, null);
    this.#ws.publish(SummariesChanged, {});
    // what changed while it worked; a person who stopped it stopped that too, until the next change
    if (job.status !== "cancelled" && this.#touched > this.#started) soon();
  }
}

const all = new WeakMap<Workspace, Summaries>();
export function summariesOf(ws: Workspace): Summaries {
  const own = all.get(ws) ?? new Summaries(ws);
  all.set(ws, own);
  return own;
}
