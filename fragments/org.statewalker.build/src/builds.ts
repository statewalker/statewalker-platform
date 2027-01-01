// The builds of a workspace (statewalker/statewalker-root#859, the projects ADR's decision 11):
// which builder builds which project (its natures, its manifest's `builders`), when (the change
// stream touched it, or someone asked), and where each stands. A build is the runtime's own work:
// it reads every file of the project and writes its output folder, whatever a member sees; what
// a caller reads back (status, problems) is filtered by their access.
//
// Each (builder, project) has one webrun-builder engine, opened once per wake from the state the
// builder fragment's instance keeps (so a build resumes after the runtime sleeps), its sources
// synced in full on its first run and then only for the paths the change stream names.
//
// A build runs as a job (statewalker/statewalker-root#882): the fragment's Workflow "build"
// (workflow.ts), one job at a time per (builder, project), started through its adapter
// (`BuildJobs`) as the caller's (a Build) or the runtime's own (the change stream). Its steps call back here: `begin`
// syncs the sources, each `task` runs the engine's next task, `finish` reads the problems and
// tells the members. A submission while a job has not synced yet joins it; one after waits for
// the next job, which starts when this one ends. The server half keeps which job runs each build,
// so after a sleep or a host restart the runtime finds it again. Every move of a build is
// announced as `BuildsChanged`, which reloads the open Problems views.

import {
  Access,
  type CommandScope,
  childUri,
  type JobInfo,
  Jobs,
  type ProjectData,
  type ProjectManifest,
  Projects,
  pathIn,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import type { BuildEngine } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import {
  Builder,
  type BuilderSpec,
  type BuildInfo,
  BuildJobs,
  type BuildJobsApi,
  BuildsChanged,
  type BuildTarget,
  ID,
  outputFolder,
  type Problem,
  ProblemSource,
  type ProblemSourceSpec,
  ShowProblems,
  SOURCES,
} from "./api.js";
import { ignoreOf, openEngine, problemsOf, readText, syncSources, writeBytes } from "./builder.js";
import { NOTICES } from "./texts.js";
import type { Begun, BuildParams, TaskDone } from "./workflow.js";
import { Writing } from "./writing.js";

/** A promise and what settles it. */
interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

const deferred = (): Deferred => {
  let resolve = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/** How many times a build that was asked for goes on after changes ended its run. */
const RESUMED = 20;

/** The job that runs an entry's build now: its id once started, whether its `begin` synced the
 * sources (a submission after that waits for the next job), and its end. */
interface Run {
  id?: string;
  started?: Promise<string | undefined>;
  synced: boolean;
  done: Deferred;
  /** Its job is a member's: its steps act as them, and with no step of theirs acting, what it
   * reads is hidden and what it writes refused (fail closed). */
  member?: boolean;
}

interface Entry {
  key: string;
  spec: BuilderSpec;
  project: ProjectData;
  info: BuildInfo;
  engine?: BuildEngine;
  /** What the engine was opened for: the builder's version, its config, the output folder. */
  version?: string;
  ignored?: (path: string) => boolean;
  target?: BuildTarget;
  /** The engine being opened: whoever needs it meanwhile waits for the same one. Two over one state
   * would each report what they write to a list of their own, and lose the other's rows. */
  opening?: Promise<unknown>;
  /** What to sync before the next run: every file, or these paths. */
  dirty: Set<string> | "all";
  /** The project changed since the run began, and it is one that ends then (`BuilderSpec.last`). */
  outdated?: boolean;
  problems: Problem[];
  /** Sources left out because their path rules are narrower than the output folder's. */
  excluded: Set<string>;
  /** Outputs left unbuilt because a file no build wrote is at their path (#373). */
  kept: Set<string>;
  /** Whether a source's path rules are narrower than the output folder's. */
  narrower?: (path: string) => boolean;
  /** The project's own files, walked to sync the sources (the builders read them hidden). */
  files?: FilesApi;
  /** The paths in the output folder this builder wrote ("a/b.js"), kept in its instance: the only
   * ones a build may overwrite or remove, and Clean removes. */
  outputs: Set<string>;
  /** Those being written now, kept there too: a host may stop before `outputs` names them. */
  writing?: Writing;
  /** The job that runs its build now, and the submissions waiting for the next one (with the
   * caller of the first: whose job it is). */
  run?: Run;
  next?: { done: Deferred; jobs?: BuildJobsApi };
  /** Looking for a job a former wake started (the server half's record), once per wake. */
  adopting?: Promise<void>;
  /** Why the running build failed (a task's engine error), for `finish`. */
  failure?: string;
  /** The tasks the running step ran ("<builder> <key>"). */
  ran: string[];
  /** Who the running steps act as: their job's starter (a handle per step, the newest last; an
   * attempt retried while the one before still runs has one of its own), none for a job of the
   * runtime's own. What they read and write is guarded as theirs. */
  callers: string[];
}

/** One task per step: a host that restarts goes on from the last task done. */
const TASKS_PER_STEP = 1;

/** Where a builder's instance records the output folders it took (new or empty when it first
 * built): members cannot write there, so a file in the folder can never claim it. */
const ownedRecord = (outputUri: string) => `/owned/${encodeURIComponent(outputUri)}`;

/** A FilesApi without the paths `hidden` names (as missing): what a builder may read. */
function hiding(files: FilesApi, hidden: (path: string) => boolean): FilesApi {
  const rel = (path: string) => String(path).replace(/^\/+/, "");
  const isHidden = (path: string) => {
    const parts = rel(path).split("/");
    for (let i = 1; i <= parts.length; i++) if (hidden(parts.slice(0, i).join("/"))) return true;
    return false;
  };
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "read")
        return (path: string, ...rest: unknown[]) =>
          isHidden(path) ? (async function* () {})() : value.call(target, path, ...rest);
      if (prop === "stats")
        return async (path: string) => (isHidden(path) ? undefined : value.call(target, path));
      if (prop === "exists")
        return async (path: string) => (isHidden(path) ? false : value.call(target, path));
      if (prop === "list")
        return (path: string, ...rest: unknown[]) =>
          isHidden(path)
            ? (async function* () {})()
            : (async function* () {
                for await (const e of value.call(target, path, ...rest) as AsyncIterable<{
                  path: string;
                }>)
                  if (!isHidden(e.path)) yield e;
              })();
      return value.bind(target);
    },
  });
}

const failure = (e: unknown) => String((e as Error)?.message ?? e);

const isEntryOf = (id: string) => (b: unknown) =>
  b === id || (!!b && typeof b === "object" && (b as { id?: unknown }).id === id);

const buildersOf = (manifest: ProjectManifest | undefined): unknown[] =>
  Array.isArray(manifest?.builders) ? manifest.builders : [];

/** What a manifest says of a builder: `builders: ["<id>"]` or `[{ id: "<id>", on?, … }]`, the rest
 * its config. `on: false` turns off a builder that the project's nature brings. */
export function entryIn(
  manifest: ProjectManifest | undefined,
  id: string,
): { on: boolean; config: Record<string, unknown> } | undefined {
  const entry = buildersOf(manifest).find(isEntryOf(id));
  if (entry === undefined) return undefined;
  if (typeof entry === "string") return { on: true, config: {} };
  const { id: _, on, ...config } = entry as Record<string, unknown>;
  return { on: on !== false, config };
}

/** `manifest` with a builder turned on or off, or given another config; what is not said stays,
 * and so does the builder's place among the others. */
export function configured(
  manifest: ProjectManifest,
  id: string,
  change: { on?: boolean; config?: Record<string, unknown> },
): ProjectManifest {
  const now = entryIn(manifest, id);
  // a config alone turns nothing off or on: a builder that is off stays so
  const on = change.on ?? now?.on ?? true;
  const { id: _, on: __, ...config } = change.config ?? now?.config ?? {};
  const entry =
    on && !Object.keys(config).length ? id : { id, ...(on ? {} : { on: false }), ...config };
  const list = buildersOf(manifest);
  const at = list.findIndex(isEntryOf(id));
  return { ...manifest, builders: at < 0 ? [...list, entry] : list.with(at, entry) };
}

/** `files`, written only once `mayWrite` did not throw. */
function writable(files: FilesApi, mayWrite: () => void): FilesApi {
  const asked =
    <A extends unknown[], T>(write: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      mayWrite();
      return write(...args);
    };
  return {
    read: (...a) => files.read(...a),
    list: (...a) => files.list(...a),
    stats: (...a) => files.stats(...a),
    exists: (...a) => files.exists(...a),
    write: asked((...a: Parameters<FilesApi["write"]>) => files.write(...a)),
    mkdir: asked((...a: Parameters<FilesApi["mkdir"]>) => files.mkdir(...a)),
    remove: asked((...a: Parameters<FilesApi["remove"]>) => files.remove(...a)),
    move: asked((...a: Parameters<FilesApi["move"]>) => files.move(...a)),
    copy: asked((...a: Parameters<FilesApi["copy"]>) => files.copy(...a)),
  };
}

/** The output folder, relative to the project (the api's `outputFolder`). */
export const outputOf = (project: ProjectData): string => outputFolder(project);

/** The output folder's URI, or undefined while the manifest names one outside the project. */
const outputUriOf = (project: ProjectData): string | undefined => {
  try {
    return childUri(project.uri, outputFolder(project));
  } catch {
    return undefined;
  }
};

const norm = (path: string) => String(path).replace(/^\/+|\/+$/g, "");

/** The output folder as a builder writes it: every path written heard, and a build never
 * overwrites or removes a file it did not write (`known`, kept in the builder's instance): a
 * member may have put one there that others may not read or write. Such an output is left
 * unbuilt (`kept`), never a failure of its source: a source's readers may not see that file, and
 * a failed build would tell them it exists (#373). */
function guarded(
  files: FilesApi,
  known: Set<string>,
  kept: Set<string>,
  writing: Writing,
  heard: (path: string) => void,
  /** Throws unless the build may change this path (its starter's write access). */
  mayChange: (path: string) => void = () => {},
): FilesApi {
  const refuse = (p: string) =>
    new Error(`The output "${p}" exists and no build wrote it: it is left as it is`);
  /** The path to write, or undefined when a file no build wrote is there: it is kept. */
  const mayWrite = async (path: string) => {
    const p = norm(path);
    mayChange(p);
    if (!known.has(p) && (await files.exists(`/${p}`))) {
      kept.add(p);
      return undefined;
    }
    kept.delete(p);
    return p;
  };
  /** Runs `write`, which makes the output `p`: the build's own from before it is there. */
  const making = <T>(
    p: string,
    write: () => Promise<T>,
    made: (done: T) => boolean = () => true,
  ) => {
    const run = async () => {
      const done = await write();
      if (made(done)) known.add(p);
      return done;
    };
    return known.has(p) ? run() : writing.during(p, run);
  };
  const removeKnown = async (path: string) => {
    const p = norm(path);
    mayChange(p);
    for (const k of [...kept]) if (k === p || k.startsWith(`${p}/`)) kept.delete(k);
    let removed = false;
    for (const k of [...known])
      if (k === p || k.startsWith(`${p}/`)) {
        removed = (await files.remove(`/${k}`)) || removed;
        known.delete(k);
        heard(k);
      }
    return removed;
  };
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "write")
        return async (path: string, content: unknown) => {
          const p = await mayWrite(path);
          if (p === undefined) return;
          await making(p, async () => value.call(target, path, content));
          heard(p);
        };
      if (prop === "createExclusive")
        return async (path: string, content: unknown) => {
          const p = norm(path);
          mayChange(p);
          if (await files.exists(`/${p}`)) return false;
          const create = async (): Promise<boolean> => value.call(target, path, content);
          const done = await making(p, create, (made) => made);
          if (done) heard(p);
          return done;
        };
      if (prop === "remove") return removeKnown;
      if (prop === "move" || prop === "copy")
        return async (from: string, to: string) => {
          if (prop === "move" && !known.has(norm(from))) throw refuse(norm(from));
          const p = await mayWrite(to);
          if (p === undefined) return false;
          const done = await making(p, async () => value.call(target, from, to));
          heard(p);
          if (prop === "move") {
            known.delete(norm(from));
            heard(norm(from));
          }
          return done;
        };
      if (prop === "mkdir")
        return (path: string) => {
          mayChange(norm(path));
          heard(norm(path));
          return value.call(target, path);
        };
      return value.bind(target);
    },
  });
}

export class Builds {
  #ws: Workspace;
  #entries = new Map<string, Entry>();
  #active = false;
  #following = false;
  /** Changes heard whose files are not marked to be synced yet: a build asked for waits for them. */
  #marking = new Set<Promise<void>>();
  #version = 0;
  #listeners = new Set<() => void>();
  /** The members told an entry's build failed (by entry): each is told of a failure, then of the
   * recovery, nothing in between, as they see it (#415). */
  #failed = new Map<string, Set<string>>();

  constructor(workspace: Workspace) {
    this.#ws = workspace;
  }

  /** The fragment's adapter acting as the runtime: its own builds' jobs (the change stream's),
   * and its record of which job runs each build (an explicit `asRuntime` in the adapter). */
  #jobs(): BuildJobsApi | undefined {
    return this.#ws.getFor(BuildJobs, undefined);
  }

  /** The builders contributed here, each owned by its fragment (its id, or "<id>/<name>"). */
  specs(): BuilderSpec[] {
    const ws = this.#ws;
    const out: BuilderSpec[] = [];
    for (const p of ws.registry.match(ws, Builder.id)) {
      const spec = p.create(ws) as BuilderSpec | undefined;
      if (!spec?.id) continue;
      if (spec.id !== p.source && !spec.id.startsWith(`${p.source}/`)) {
        console.warn(`${p.source} contributes the builder "${spec.id}", not its own`);
        continue;
      }
      if (!out.some((s) => s.id === spec.id)) out.push(spec);
    }
    return out;
  }

  /** The projects the runtime sees (all of them: building is its own work). */
  async projects(): Promise<ProjectData[]> {
    const ws = this.#ws;
    return ws.registry.has(Projects.id) ? ws.require(Projects).list({}) : [];
  }

  /** The page that a builder of its project makes of the file `uri`. */
  async pageOf(uri: string): Promise<{ project: string; page: string } | undefined> {
    const inner = (await this.projects())
      .filter((p) => uri.startsWith(`${p.uri}/`))
      .sort((a, b) => b.uri.length - a.uri.length)[0];
    const path = inner && pathIn(inner.uri, uri);
    if (!inner || !path) return undefined;
    const out = outputUriOf(inner);
    if (!out) return undefined;
    for (const spec of this.specs()) {
      const page = this.applies(spec, inner) && spec.pageOf?.(path);
      if (page)
        return (await this.#isSource(inner, path, out)) ? { project: inner.uri, page } : undefined;
    }
    return undefined;
  }

  /** Whether the builds take the project's file `path`: not what the project ignores, nor what is
   * hidden from someone who reads the output (`#opened`). */
  async #isSource(project: ProjectData, path: string, outputUri: string): Promise<boolean> {
    const ws = this.#ws;
    const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
    if (access?.covers && !access.covers(childUri(project.uri, path), outputUri)) return false;
    const at = this.#filesOf(project);
    const files = at.path ? new CompositeFilesApi(at.files, `/${at.path}`) : at.files;
    return !(await ignoreOf(files, outputOf(project)))(path);
  }

  /** Whether `spec` builds `project`, and with which config. */
  applies(spec: BuilderSpec, project: ProjectData): Record<string, unknown> | undefined {
    const entry = entryIn(project.manifest, spec.id);
    if (entry) return entry.on ? entry.config : undefined;
    return project.natures.includes(spec.nature ?? spec.id) ? {} : undefined;
  }

  /** The (builder, project) entries of `projects`, made as they are first needed; an entry whose
   * project's data changed (its manifest) keeps its state and takes the new data. `off`: those of
   * the builders that do not build the project too. */
  entriesOf(projects: ProjectData[], builder?: string, off = false): Entry[] {
    const out: Entry[] = [];
    for (const project of projects)
      for (const spec of this.specs()) {
        if (builder && spec.id !== builder) continue;
        const key = `${spec.id}|${project.uri}`;
        let entry = this.#entries.get(key);
        if (!this.applies(spec, project)) {
          // what changes meanwhile is not followed: once it builds again, it looks at every file
          if (entry) entry.dirty = "all";
          if (!off) continue;
        }
        if (!entry) {
          entry = {
            key,
            spec,
            project,
            dirty: "all",
            problems: [],
            excluded: new Set(),
            kept: new Set(),
            outputs: new Set(),
            ran: [],
            callers: [],
            info: {
              project: project.uri,
              name: project.name,
              builder: spec.id,
              title: spec.title ?? spec.id,
              state: "idle",
              ...(spec.last ? { last: true } : {}),
              problems: 0,
              errors: 0,
              output: outputUriOf(project) ?? "",
            },
          };
          this.#entries.set(key, entry);
        } else {
          entry.project = project;
          entry.spec = spec;
          entry.info.name = project.name;
          entry.info.output = outputUriOf(project) ?? "";
        }
        out.push(entry);
      }
    return out;
  }

  /** The entries that may have built something in `projects`: also the builders turned off since. */
  async builtIn(projects: ProjectData[], builder?: string): Promise<Entry[]> {
    const on = new Set(this.entriesOf(projects, builder));
    const all = await Promise.all(
      this.entriesOf(projects, builder, true).map(async (entry) =>
        on.has(entry) || (await entry.spec.storage.exists(this.#outputsFile(entry))) ? [entry] : [],
      ),
    );
    return all.flat();
  }

  /** From now on, the change stream builds what it touches (once per wake). */
  activate(): void {
    this.#active = true;
    this.follow();
  }

  /** From now on, the change stream builds what it touches of the projects built before: until
   * someone asks for a build or looks at them (`activate`), the others are left alone. */
  follow(): void {
    if (this.#following) return;
    this.#following = true;
    const ws = this.#ws;
    if (!ws.registry.has(ProjectChanges.id)) return;
    ws.require(ProjectChanges).subscribe((batch) => {
      this.#changed(batch.uris).catch((e) => console.error(`${Builder.id}: a build failed:`, e));
    });
  }

  async #changed(uris: readonly string[]) {
    const marked = deferred();
    this.#marking.add(marked.promise);
    let runs: Promise<unknown>[];
    try {
      runs = await this.#marked(uris);
    } finally {
      this.#marking.delete(marked.promise);
      marked.resolve();
    }
    await Promise.all(runs);
  }

  /** What changed, marked to be synced; the builds it started. */
  async #marked(uris: readonly string[]): Promise<Promise<unknown>[]> {
    const projects = await this.projects();
    const touched = new Map<string, { project: ProjectData; paths: Set<string> }>();
    const freed = new Set<Entry>();
    for (const uri of uris) {
      // the innermost project holding it (projects do not nest, but be sure)
      const project = projects
        .filter((p) => uri === p.uri || uri.startsWith(`${p.uri}/`))
        .sort((a, b) => b.uri.length - a.uri.length)[0];
      if (!project) continue;
      const path = pathIn(project.uri, uri) ?? "";
      // its own output (written by a build) is no source: a build never builds again on the
      // echo of what it wrote. `.project/` is its configuration, which the manifest carries.
      const out = outputUriOf(project);
      if (out && (uri === out || uri.startsWith(`${out}/`))) {
        // ...but a file in the way of an output left unbuilt may have gone (#411)
        const at = pathIn(out, uri);
        for (const entry of this.entriesOf([project]))
          if ([...entry.kept].some((k) => !at || k === at || k.startsWith(`${at}/`)))
            freed.add(entry);
        continue;
      }
      let t = touched.get(project.uri);
      if (!t) {
        t = { project, paths: new Set() };
        touched.set(project.uri, t);
      }
      t.paths.add(path);
    }
    if (!this.#active)
      for (const [uri, { project }] of touched)
        if (!(await this.owns(project))) touched.delete(uri);
    const runs: Promise<unknown>[] = [];
    for (const { project, paths } of touched.values()) {
      const entries = this.entriesOf([project]);
      for (const entry of entries) {
        if (entry.dirty !== "all") {
          // the whole project when its root changed (a mount re-read)
          if (paths.has("")) entry.dirty = "all";
          else for (const p of paths) entry.dirty.add(p);
        }
        if (entry.spec.last) entry.outdated = true;
        freed.delete(entry);
      }
      runs.push(this.#inOrder(entries, (entry) => this.#submit(entry).catch(() => {})));
    }
    // the run looks at its kept outputs again (#411)
    for (const entry of freed) runs.push(this.#submit(entry).catch(() => {}));
    return runs;
  }

  /** Builds a project's entries, those that judge the others (`BuilderSpec.last`) after them, and
   * only if none of the others failed: it says why, and the next change builds again. A run of
   * theirs that this change ended waits for nothing then: it is no longer queued. */
  async #inOrder(entries: Entry[], build: (entry: Entry) => Promise<unknown>): Promise<void> {
    const first = entries.filter((e) => !e.spec.last);
    const last = entries.filter((e) => e.spec.last);
    await Promise.all(first.map(build));
    if (!first.some((e) => e.info.state === "failed")) await Promise.all(last.map(build));
    else {
      await Promise.all(last.map((e) => e.run?.done.promise));
      const waiting = last.filter((e) => e.info.state === "queued" && !e.run);
      for (const e of waiting) e.info.state = "idle";
      const old = last.filter((e) => e.outdated && !e.run && !e.info.waits);
      for (const e of old) {
        e.info.waits = true;
        e.problems = [];
        this.#count(e);
      }
      if (waiting.length || old.length) this.#notifyViews();
    }
  }

  /** Builds the entries now, as jobs of the caller `jobs` acts for (none: the runtime's own);
   * `full` runs every task again. Resolves with their infos once their jobs end. */
  async build(entries: Entry[], full = false, jobs?: BuildJobsApi): Promise<BuildInfo[]> {
    this.activate();
    // what was written before this was asked for is in it
    await Promise.all(this.#marking);
    const byProject = new Map<string, Entry[]>();
    for (const entry of entries)
      byProject.set(entry.project.uri, [...(byProject.get(entry.project.uri) ?? []), entry]);
    const build = async (entry: Entry) => {
      if (full) {
        await entry.opening;
        entry.dirty = "all";
        entry.version = undefined; // opened again: every task invalidated
        entry.engine = undefined;
        await this.#forget(entry);
      }
      await this.#submit(entry, jobs);
      // a change ended the run (`BuilderSpec.last`): asked for, it goes on over the newer sources,
      // for as many changes as a person makes meanwhile, not without end
      for (let i = 0; i < RESUMED && entry.outdated; i++) await this.#submit(entry, jobs);
    };
    await Promise.all([...byProject.values()].map((own) => this.#inOrder(own, build)));
    return entries.map((e) => ({ ...e.info }));
  }

  /** Reads the entries' last state without building (their engines opened once per wake). */
  async load(entries: Entry[]): Promise<Entry[]> {
    for (const entry of entries) await this.#localize(entry);
    for (const entry of entries) await this.#adopt(entry).catch(() => {});
    for (const entry of entries)
      if (!entry.engine && !entry.run)
        try {
          const engine = await this.#open(entry);
          entry.problems = [...(await problemsOf(engine, entry.spec.id)), ...this.#keptOut(entry)];
          this.#count(entry);
          // what an earlier start of the runtime built is built
          if (entry.info.state === "idle" && entry.outputs.size)
            entry.info.state = entry.info.errors ? "failed" : "ok";
        } catch (e) {
          entry.info.error = failure(e);
        }
    return entries;
  }

  /** Forgets the entries' state and removes what they wrote in their output folders (only
   * that: never a file no build wrote). */
  async clean(entries: Entry[]): Promise<string[]> {
    const cleaned: string[] = [];
    for (const entry of entries) {
      await this.#cancel(entry);
      const removed = await this.#wipe(entry);
      entry.engine = undefined;
      entry.version = undefined;
      entry.dirty = "all";
      entry.problems = [];
      entry.info = { ...entry.info, state: "idle", problems: 0, errors: 0, executed: 0 };
      delete entry.info.at;
      delete entry.info.error;
      if (removed && entry.info.output) cleaned.push(entry.info.output);
    }
    this.#notifyViews();
    return cleaned;
  }

  /** Removes what the entry's builder wrote in the output folder (and the folders it leaves
   * empty), and forgets its engine's state. Answers whether it removed anything. */
  async #wipe(entry: Entry): Promise<boolean> {
    await entry.opening;
    let outputPath: string | undefined;
    try {
      outputPath = outputOf(entry.project);
    } catch {
      outputPath = undefined; // an output folder outside the project: nothing of ours there
    }
    // what was written belongs to the folder it was written in: the paths in memory are the open
    // engine's folder's, which the manifest may have moved since; then the record decides (none
    // in the new folder), never the paths of another folder
    if (!outputPath) entry.outputs = new Set();
    else if (!entry.engine || entry.target?.outputPath !== outputPath)
      entry.outputs = await this.#loadOutputs(entry, outputPath)
        .then(({ outputs, writing }) => {
          entry.writing = writing;
          return outputs;
        })
        .catch(() => new Set<string>());
    let removed = false;
    const folder = outputPath
      ? `/${[this.#filesOf(entry.project).path, outputPath].filter(Boolean).join("/")}`
      : undefined;
    if (folder) {
      const { files } = this.#filesOf(entry.project);
      const dirs = new Set<string>();
      for (const p of entry.outputs) {
        if (await files.remove(`${folder}/${p}`)) removed = true;
        this.#ws.changed(childUri(entry.info.output, p));
        for (let d = p.lastIndexOf("/"); d > 0; d = p.lastIndexOf("/", d - 1))
          dirs.add(p.slice(0, d));
      }
      // the folders it leaves empty, the deepest first, then the output folder itself
      for (const d of [...dirs]
        .sort((a, b) => b.length - a.length)
        .map((d) => `${folder}/${d}`)
        .concat(folder))
        if (await files.exists(d)) {
          let empty = true;
          for await (const _ of files.list(d)) {
            empty = false;
            break;
          }
          if (empty) await files.remove(d);
        }
    }
    entry.outputs.clear();
    entry.kept.clear();
    if (folder) await this.#saveOutputs(entry).catch(() => {});
    await this.#forget(entry);
    return removed;
  }

  /** The problems of the entries, as `caller` may read them: a problem of a file they do not
   * see is left out (one about no file, of a project they see, stays). */
  problemsFor(entries: Entry[], scope: CommandScope) {
    const seen = this.#seenBy(scope);
    return entries.flatMap((e) => seen(e.project.uri, e.problems));
  }

  /** Those that other fragments know of (`ProblemSource`), as `caller` may read them. */
  async problemsBeside(projects: ProjectData[], scope: CommandScope) {
    const seen = this.#seenBy(scope);
    const sources = this.#ws.registry
      .match(this.#ws, ProblemSource.id)
      .flatMap((p) => (p.create(this.#ws) as ProblemSourceSpec | undefined) ?? []);
    const found = projects.flatMap(({ uri }) =>
      sources.map(async (source) =>
        seen(
          uri,
          await source.problems(uri).catch((e) => {
            console.error(`${ID}: the problems beside the builds of ${uri} were not read:`, e);
            return [];
          }),
        ),
      ),
    );
    return (await Promise.all(found)).flat();
  }

  #seenBy(scope: CommandScope) {
    const access = scope.caller
      ? this.#ws.require(Access).of({ caller: scope.caller })
      : () => "admin" as const;
    return (project: string, problems: Problem[]) =>
      problems
        .filter((p) => access(childUri(project, p.path)) !== "hidden")
        .map((p) => ({ ...p, project, uri: childUri(project, p.path) }));
  }

  /** Hears every change of a build's state (a batch done, a build ended). */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get version(): number {
    return this.#version;
  }

  // ---- one build ----

  // ---- the jobs (statewalker/statewalker-root#882) ----

  /** The entry's build, now or once the job running it has synced (`next`): resolves when the
   * job that covers this submission ends. */
  async #submit(entry: Entry, jobs?: BuildJobsApi): Promise<void> {
    await this.#adopt(entry).catch(() => {});
    const run = entry.run;
    if (run && !run.synced) return run.done.promise;
    if (run) {
      entry.next ??= { done: deferred(), ...(jobs ? { jobs } : {}) };
      return entry.next.done.promise;
    }
    return this.#start(entry, deferred(), jobs);
  }

  /** Starts a job for the entry's build, as the caller `jobs` acts for (none: the runtime's
   * own). */
  async #start(entry: Entry, done: Deferred, jobs?: BuildJobsApi): Promise<void> {
    const run: Run = { synced: false, done };
    entry.run = run;
    if (entry.info.state !== "running") entry.info.state = "queued";
    this.#notifyViews();
    run.started = (async () => {
      const via = jobs ?? this.#jobs();
      if (!via) throw new Error(`${ID} is not started in this workspace`);
      await this.#localize(entry).catch(() => {});
      const title = await this.#jobTitle(entry);
      const params: BuildParams = { builder: entry.spec.id, project: entry.project.uri };
      const id = await via.start(title, entry.key, params);
      run.id ??= id;
      return id;
    })().catch((e) => {
      // no job: the build could not start (a host that runs no Workflows)
      this.#fail(entry, e);
      this.#done(entry, run);
      return undefined;
    });
    await run.started;
    return done.promise;
  }

  /** A job a former wake started for the entry and that has not ended (the server half's
   * record), taken as the entry's run: waited for, cancelled by Clean, never run beside. */
  #adopt(entry: Entry): Promise<void> {
    entry.adopting ??= (async () => {
      const jobs = this.#jobs();
      const ws = this.#ws;
      if (entry.run || !jobs || !ws.registry.has(Jobs.id)) return;
      const id = await jobs.active(entry.key);
      if (!id || entry.run) return;
      const job = await ws
        .require(Jobs)
        .get(id)
        .catch(() => undefined);
      if (job && job.ended === undefined && !entry.run) {
        entry.run = { id, synced: true, done: deferred() };
        entry.info.state = "running";
      } else if (!job || job.ended !== undefined) await jobs.ended(entry.key, id);
    })();
    return entry.adopting;
  }

  /** Stops the entry's running build (its job cancelled: the running task ends, no other starts)
   * and waits for its end; the submissions waiting for the next one are answered. */
  async #cancel(entry: Entry): Promise<void> {
    await this.#adopt(entry).catch(() => {});
    const next = entry.next;
    entry.next = undefined;
    next?.done.resolve();
    const run = entry.run;
    if (!run) return;
    const id = run.id ?? (await run.started);
    const ws = this.#ws;
    if (id && ws.registry.has(Jobs.id))
      await ws
        .require(Jobs)
        .cancel(id)
        .catch((e) => console.error(`${ID}: a build's job was not cancelled:`, e));
    await run.done.promise;
  }

  /** The entry a job's step builds, its run that job's (one a former wake started, after a
   * restart); undefined when another job runs that build now (this one is stale). */
  async #stepEntry(job: string, { builder, project }: BuildParams): Promise<Entry | undefined> {
    const p = (await this.projects()).find((x) => x.uri === project);
    const entry = p ? this.entriesOf([p], builder)[0] : undefined;
    if (!entry) return undefined;
    if (!entry.run) entry.run = { id: job, synced: false, done: deferred() };
    entry.run.id ??= job;
    return entry.run.id === job ? entry : undefined;
  }

  /** A job's run ended: the finish step, or how the job ended (a cancel, an error) when no
   * finish ran. Its submissions are answered, and the next job starts for those after them. */
  #done(entry: Entry, run: Run) {
    if (entry.run !== run) return;
    entry.run = undefined;
    entry.failure = undefined;
    if (run.id)
      void this.#jobs()
        ?.ended(entry.key, run.id)
        .catch(() => {});
    run.done.resolve();
    const next = entry.next;
    entry.next = undefined;
    if (next) void this.#start(entry, next.done, next.jobs);
  }

  /** A job of this fragment ended (the runtime's job index, heard by the fragment's start). */
  jobEnded(job: JobInfo): void {
    for (const entry of this.#entries.values()) {
      const run = entry.run;
      if (run?.id !== job.id) continue;
      if (job.status === "errored") {
        this.#fail(entry, new Error(job.error ?? "The build's job failed"));
        this.#ended(entry);
      } else if (job.status === "cancelled" && entry.info.state !== "idle") {
        entry.info.state = entry.info.at ? (entry.info.errors ? "failed" : "ok") : "idle";
        this.#notifyViews();
      }
      this.#done(entry, run);
    }
  }

  /** The build failed as a whole: its error is its one problem (at the manifest when it is
   * about it), and the engine is opened again on the next run (it may be half-open). */
  #fail(entry: Entry, e: unknown) {
    entry.info.error = failure(e);
    entry.info.state = "failed";
    entry.problems = [
      {
        builder: entry.spec.id,
        path: /manifest/.test(entry.info.error) ? ".project/manifest.json" : "",
        severity: "error",
        message: entry.info.error,
      },
    ];
    this.#count(entry);
    entry.engine = undefined;
    entry.version = undefined;
  }

  /** The job's title, in the workspace's language. */
  async #jobTitle(entry: Entry): Promise<string> {
    const vars = { project: entry.project.name, builder: entry.info.title };
    const ws = this.#ws;
    if (!ws.registry.has(L10n.id))
      return NOTICES["job.title"].replace(/\{(\w+)\}/g, (_, k: "project" | "builder") => vars[k]);
    const t = await ws.require(L10n).translator(ID);
    return t("job.title", NOTICES["job.title"], vars);
  }

  /** The job's first step: the sources synced into the engine, the build running. */
  async begin(job: string, params: BuildParams, caller?: string): Promise<Begun> {
    const entry = await this.#stepEntry(job, params);
    if (!entry) return { ok: false };
    return this.#as(entry, caller, () => this.#begin(entry));
  }

  /** Runs a step of the entry's job as `caller` (its starter; none: the runtime's own). */
  async #as<T>(entry: Entry, caller: string | undefined, step: () => Promise<T>): Promise<T> {
    if (!caller) return step();
    if (entry.run) entry.run.member = true;
    entry.callers.push(caller);
    try {
      return await step();
    } finally {
      entry.callers.splice(entry.callers.lastIndexOf(caller), 1);
    }
  }

  /** Who the entry's build acts as now: the newest step's caller; none for a job of the
   * runtime's own; refused (403) for a member's job with none of its steps acting. */
  #callerOf(entry: Entry): string | undefined {
    const caller = entry.callers[entry.callers.length - 1];
    if (!caller && entry.run?.member)
      throw new AuthError(403, "No step of the build's starter is running");
    return caller;
  }

  /** The workspace is replaced (a fragment installed, removed or upgraded): its builds' waiters
   * are answered with where they stand; their jobs go on, in the next workspace's builds. */
  release(): void {
    for (const entry of this.#entries.values()) {
      const next = entry.next;
      entry.next = undefined;
      next?.done.resolve();
      entry.run?.done.resolve();
    }
  }

  async #begin(entry: Entry): Promise<Begun> {
    const run = entry.run as Run;
    await this.#localize(entry).catch(() => {});
    entry.info.state = "running";
    entry.info.executed = 0;
    entry.failure = undefined;
    delete entry.info.error;
    this.#notifyViews();
    try {
      let engine = await this.#open(entry);
      await this.#own(entry);
      // the rules may have changed since: a source now narrower may be in any output (a bundle
      // mixes them, and keeps its last good one): everything written goes, and all is built
      // again without it. One left out before is looked at again.
      const narrower = entry.narrower ?? (() => false);
      if ((await engine.keys(SOURCES)).some(narrower)) {
        await this.#wipe(entry);
        entry.engine = undefined;
        entry.version = undefined;
        engine = await this.#open(entry);
      }
      const target = entry.target as BuildTarget;
      // an output left unbuilt whose file in the way went (removed while no one listened, the
      // runtime asleep): its tasks run again, and it is built now (#411)
      let freed = false;
      for (const p of [...entry.kept])
        if (!(await target.output.exists(`/${p}`).catch(() => true))) {
          entry.kept.delete(p);
          freed = true;
        }
      if (freed) for (const def of this.#defs.get(entry.key) ?? []) await engine.invalidate(def);
      const dirty = entry.dirty;
      entry.outdated = false;
      delete entry.info.waits;
      if (dirty !== "all") for (const p of entry.excluded) dirty.add(p);
      else entry.excluded.clear();
      entry.dirty = new Set();
      run.synced = true;
      await syncSources(
        engine,
        entry.files ?? target.files,
        entry.ignored ?? (() => false),
        dirty === "all" ? undefined : [...dirty],
      );
      return { ok: true };
    } catch (e) {
      run.synced = true;
      entry.failure = failure(e);
      return { ok: false };
    }
  }

  /** One step of the job: the engine's next task (committed with its state), its output reported
   * to the change stream at once. Done when nothing is left, or the build failed. */
  async task(job: string, params: BuildParams, caller?: string): Promise<TaskDone> {
    const entry = await this.#stepEntry(job, params);
    // outdated: what is left runs in the next one, which the change asked for
    if (!entry || entry.failure || entry.outdated)
      return { done: true, tasks: [], count: 0, queued: 0 };
    return this.#as(entry, caller, () => this.#task(entry));
  }

  async #task(entry: Entry): Promise<TaskDone> {
    if (entry.run) entry.run.synced = true;
    try {
      // opened again after the runtime slept or the host restarted: its state is the instance's
      const engine = await this.#open(entry);
      entry.ran = [];
      const steps = engine.steps();
      let next: IteratorResult<{ tasks: number; released: number; executed: number }>;
      try {
        next = await steps.next();
      } finally {
        await steps.return(undefined as never);
      }
      if (next.done) return { done: true, tasks: [], count: 0, queued: 0 };
      entry.info.executed = (entry.info.executed ?? 0) + next.value.executed;
      await this.#saveOutputs(entry).catch(() => {});
      this.#report(entry);
      this.#notifyViews();
      const status = await engine.status();
      const queued = Object.values(status.queued).reduce((n, q) => n + q, 0);
      return {
        done: false,
        tasks: entry.ran,
        count: next.value.tasks - next.value.released,
        queued,
      };
    } catch (e) {
      entry.failure = failure(e);
      return { done: true, tasks: [], count: 0, queued: 0 };
    }
  }

  /** The job's last step: the problems read, where the build stands, the members told. */
  async finish(job: string, params: BuildParams, caller?: string): Promise<BuildInfo | null> {
    const entry = await this.#stepEntry(job, params);
    if (!entry) return null;
    return this.#as(entry, caller, () => this.#finish(entry));
  }

  async #finish(entry: Entry): Promise<BuildInfo> {
    const run = entry.run as Run;
    try {
      if (entry.failure) throw new Error(entry.failure);
      const engine = await this.#open(entry);
      entry.problems = [
        ...(await problemsOf(engine, entry.spec.id)),
        ...this.#leftOut(entry),
        ...this.#keptOut(entry),
      ];
      this.#count(entry);
      entry.info.state = entry.outdated ? "queued" : entry.info.errors ? "failed" : "ok";
    } catch (e) {
      this.#fail(entry, e);
    }
    this.#ended(entry);
    this.#done(entry, run);
    return { ...entry.info };
  }

  /** Where a build stands once it ended: when, what it wrote kept and reported, the members
   * told, the views marked stale. */
  #ended(entry: Entry) {
    entry.info.at = Date.now();
    if (entry.engine) void this.#saveOutputs(entry).catch(() => {});
    this.#report(entry);
    this.#notify(entry);
    this.#notifyViews();
  }

  #filesOf(project: ProjectData): { files: FilesApi; path: string } {
    const resource = this.#ws.resource(project.uri);
    return { files: resource.mount.require(ProjectFiles).files, path: resource.path };
  }

  /** The entry's engine, opened if need be: one opening at a time. */
  #open(entry: Entry): Promise<BuildEngine> {
    const before = entry.opening ?? Promise.resolve();
    const opened = before.then(() => this.#opened(entry));
    entry.opening = opened.catch(() => {});
    return opened;
  }

  async #opened(entry: Entry): Promise<BuildEngine> {
    const { project, spec } = entry;
    const config = this.applies(spec, project) ?? {};
    const outputPath = outputOf(project);
    // the project's name too: a builder may write it (a site's title)
    const version = JSON.stringify([spec.version ?? "", config, outputPath, project.name]);
    if (entry.engine && entry.version === version) return entry.engine;
    const { files: mountFiles, path } = this.#filesOf(project);
    const files = path ? new CompositeFilesApi(mountFiles, `/${path}`) : mountFiles;
    const written = new Set<string>();
    const loaded = await this.#loadOutputs(entry, outputPath);
    Object.assign(entry, loaded);
    // a build's step acts as its job's starter (statewalker/statewalker-root#882): a source hidden
    // from them is no source of theirs, and the output is written only where they may write (a
    // step reads `entry.callers` as it runs; a job of the runtime's own has none)
    const ws = this.#ws;
    const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
    const outputUri = childUri(project.uri, outputPath);
    const hiddenFromCaller = (p: string) => {
      if (!p || !access) return false;
      let caller: string | undefined;
      try {
        caller = this.#callerOf(entry);
      } catch {
        return true; // a member's build with none of their steps acting reads nothing
      }
      return !!caller && access.of({ caller })(childUri(project.uri, p)) === "hidden";
    };
    const output = guarded(
      new CompositeFilesApi(files, `/${outputPath}`),
      entry.outputs,
      entry.kept,
      loaded.writing,
      (p) => written.add(p),
      (p) => {
        const caller = this.#callerOf(entry);
        if (caller) access?.assert(childUri(outputUri, p), "write", { caller });
      },
    );
    // its output is read by whoever reads the output folder: a source whose path rules are
    // narrower than the folder's is no source, and no builder reads it (its content would reach
    // people it is hidden from)
    const narrower = (p: string) =>
      !!p && !!access?.covers && !access.covers(childUri(project.uri, p), outputUri);
    entry.narrower = narrower;
    entry.files = files;
    const target: BuildTarget = {
      project: { name: project.name, uri: project.uri },
      config,
      files: hiding(files, (p) => narrower(p) || hiddenFromCaller(p)),
      output,
      outputPath,
      place: (at) => {
        if (!/^\.[^/]+$/.test(at) || at === "." || at === "..")
          throw new Error(`Not a hidden folder of the project: "${at}"`);
        return writable(new CompositeFilesApi(files, `/${at}`), () => {
          const caller = this.#callerOf(entry);
          if (caller) access?.assert(childUri(project.uri, at), "write", { caller });
        });
      },
    };
    // each task heard as it runs: the job's log names them
    const pipeline = spec.pipeline(target).map((d) => ({
      ...d,
      run: (ctx: Parameters<typeof d.run>[0]) => {
        entry.ran.push(`${d.id} ${ctx.key}`);
        return d.run(ctx);
      },
    }));
    this.#defs.set(
      entry.key,
      pipeline.map((d) => d.id),
    );
    const engine = await openEngine(spec.storage, this.#folderOf(entry), pipeline, version, {
      batchSize: TASKS_PER_STEP,
    });
    entry.engine = engine;
    entry.version = version;
    entry.target = target;
    const ignored = await ignoreOf(files, outputPath);
    entry.ignored = (p: string) => {
      if (ignored(p)) return true;
      // left out with a warning: one narrower than the output folder, or hidden from the starter
      if (narrower(p) || hiddenFromCaller(p)) {
        entry.excluded.add(p);
        return true;
      }
      entry.excluded.delete(p);
      return false;
    };
    entry.dirty = "all";
    this.#written.set(entry.key, written);
    return engine;
  }

  #written = new Map<string, Set<string>>();
  /** The ids of each entry's pipeline's builders (what `invalidate` takes). */
  #defs = new Map<string, string[]>();

  /** The outputs left unbuilt, as warnings about the file that is there: only those who may
   * read it learn of it (the runtime drops the problem for others), never at the source (#373). */
  #keptOut(entry: Entry): Problem[] {
    const out = outputOf(entry.project);
    return [...entry.kept].sort().map((p) => ({
      builder: entry.spec.id,
      path: `${out}/${p}`,
      severity: "warning" as const,
      message: "Left as it is: a file no build wrote is there, so it was not built over",
    }));
  }

  /** The sources left out for their path rules, as warnings (only those who read them see them). */
  #leftOut(entry: Entry): Problem[] {
    return [...entry.excluded].sort().map((path) => ({
      builder: entry.spec.id,
      path,
      severity: "warning" as const,
      message: entry.narrower?.(path)
        ? "Left out of the build: its path rules are narrower than the output folder's, so its output would show it to more people"
        : "Left out of the build: it is hidden from the one who started the build",
    }));
  }

  /** The output folder is the builds': new or empty when one first builds into it, then
   * recorded in that builder's instance (where no member writes). A folder holding files no build
   * wrote is refused: the manifest, which editors write, may name any folder. */
  async #own(entry: Entry): Promise<void> {
    const outputUri = entry.info.output;
    if (await this.owns(entry.project)) {
      await writeBytes(entry.spec.storage, ownedRecord(outputUri), entry.spec.id);
      return;
    }
    const { files: mountFiles, path } = this.#filesOf(entry.project);
    const folder = `/${[path, outputOf(entry.project)].filter(Boolean).join("/")}`;
    if (await mountFiles.exists(folder))
      for await (const _ of mountFiles.list(folder))
        throw new Error(
          `The manifest's output folder "${outputOf(entry.project)}" holds files no build wrote: empty it, or name a new one`,
        );
    await writeBytes(entry.spec.storage, ownedRecord(outputUri), entry.spec.id);
  }

  /** Whether a builder here took the project's output folder (its instance's record). */
  async owns(project: ProjectData): Promise<boolean> {
    const uri = outputUriOf(project);
    if (!uri) return false;
    for (const spec of this.specs())
      if (await spec.storage.exists(ownedRecord(uri)).catch(() => false)) return true;
    return false;
  }

  /** Where the builder's instance keeps the paths it wrote for a project, with the output
   * folder they are in: beside its engine's state, not in it (a full build forgets the state,
   * never what was written). */
  #outputsFile(entry: Entry): string {
    return `/outputs/${encodeURIComponent(entry.spec.id)}/${encodeURIComponent(entry.project.uri)}.json`;
  }

  /** The paths the builder wrote in `outputPath`. Written for another folder (the manifest's
   * output moved): none here, and the old folder is no longer the builder's (its record goes;
   * what it wrote there stays, as anyone's). */
  async #loadOutputs(
    entry: Entry,
    outputPath: string,
  ): Promise<{ outputs: Set<string>; kept: Set<string>; writing: Writing }> {
    const { storage } = entry.spec;
    const writing = new Writing(storage, `${this.#outputsFile(entry)}.writing`, outputPath);
    const { files, path } = this.#filesOf(entry.project);
    const left = await writing.left(
      new CompositeFilesApi(files, `/${path ? `${path}/` : ""}${outputPath}`),
    );
    const raw = await readText(entry.spec.storage, this.#outputsFile(entry));
    const record = raw
      ? (JSON.parse(raw) as { output?: string; paths?: string[]; kept?: string[] })
      : undefined;
    if (record?.output === outputPath)
      return {
        outputs: new Set([...(record.paths ?? []), ...left]),
        kept: new Set(record.kept ?? []),
        writing,
      };
    if (record?.output) {
      const old = ownedRecord(childUri(entry.project.uri, record.output));
      if (await entry.spec.storage.exists(old)) await entry.spec.storage.remove(old);
    }
    await writeBytes(
      entry.spec.storage,
      this.#outputsFile(entry),
      JSON.stringify({ output: outputPath, paths: [] }),
    );
    return { outputs: new Set(left), kept: new Set(), writing };
  }

  /** Keeps the paths the builder wrote, and those it left unbuilt (#411), with their output
   * folder, in its instance. */
  async #saveOutputs(entry: Entry): Promise<void> {
    const save = () =>
      writeBytes(
        entry.spec.storage,
        this.#outputsFile(entry),
        JSON.stringify({
          output: entry.target?.outputPath ?? outputOf(entry.project),
          paths: [...entry.outputs].sort(),
          kept: [...entry.kept].sort(),
        }),
      );
    await (entry.writing ? entry.writing.saved(save) : save());
  }

  #folderOf(entry: Entry): string {
    return `/${encodeURIComponent(entry.spec.id)}/${encodeURIComponent(entry.project.uri)}`;
  }

  async #forget(entry: Entry): Promise<void> {
    const folder = this.#folderOf(entry);
    if (await entry.spec.storage.exists(folder)) await entry.spec.storage.remove(folder);
  }

  #count(entry: Entry) {
    entry.info.problems = entry.problems.length;
    entry.info.errors = entry.problems.filter((p) => p.severity === "error").length;
  }

  /** The builder's title in the workspace's language: its fragment's `builder.title`. */
  async #localize(entry: Entry): Promise<void> {
    const ws = this.#ws;
    if (!ws.registry.has(L10n.id)) return;
    // the builder fragment's own text (its sidecar has it), not this fragment's
    const ofBuilder = await ws.require(L10n).translator(entry.spec.id);
    entry.info.title = ofBuilder("builder.title", entry.spec.title ?? entry.spec.id);
  }

  /** The output written reaches the change stream (a preview reloads; the stream's own
   * consumers skip it as a source). */
  #report(entry: Entry) {
    const written = this.#written.get(entry.key);
    if (!written?.size) return;
    for (const path of written)
      this.#ws.changed(childUri(entry.info.output, path.replace(/^\/+|\/+$/g, "")));
    written.clear();
  }

  /** A notification to each member when the build starts failing for them, and when it
   * recovers, in the workspace's language: told to those who see the project, its name with it; its count is the errors they
   * see, and a member who sees none of the failing files is told nothing, as `BuildStatus` counts
   * for them (#373, #415). Its button opens the clicker's own Problems view. */
  #notify(entry: Entry) {
    const ws = this.#ws;
    if (!ws.registry.has(Workbench.id)) return;
    const translator = ws.registry.has(L10n.id)
      ? ws.require(L10n).translator(ID)
      : Promise.resolve((_: string, english: string) => english);
    const { project, problems, key } = entry;
    const error = entry.info.error;
    const names = { project: project.name, builder: entry.info.title };
    translator
      .then((t) => {
        const told = this.#failed.get(key) ?? new Set<string>();
        this.#failed.set(key, told);
        const { last } = entry.spec;
        const failedText = (count: number) =>
          count && last
            ? t(
                "notify.found",
                count === 1 ? NOTICES["notify.found.one"] : NOTICES["notify.found.other"],
                { ...names, count },
              )
            : count
              ? t(
                  "notify.failed",
                  count === 1 ? NOTICES["notify.failed.one"] : NOTICES["notify.failed.other"],
                  { ...names, count },
                )
              : t("notify.failed", NOTICES["notify.failed"], names);
        const okText = last
          ? t("notify.none", NOTICES["notify.none"], names)
          : t("notify.ok", NOTICES["notify.ok"], names);
        const failing = new Set<string>();
        // a line for each project's builder: "failed", then in its place "works again"
        const subject = `${ID}/${key}`;
        ws.require(Workbench).notify(
          "error",
          ({ user, sees }) => {
            if (!sees(project.uri)) return undefined;
            const errors = problems.filter(
              (p) => p.severity === "error" && sees(childUri(project.uri, p.path)),
            ).length;
            // failed for them: a run that could not start (the build's, shown to all), or
            // errors they see
            if (!error && !errors) return undefined;
            failing.add(user);
            if (told.has(user)) return undefined;
            told.add(user);
            return failedText(errors);
          },
          {
            setting: `${ID}/notify`,
            key: subject,
            actions: [
              { label: t("notify.problems", NOTICES["notify.problems"]), command: ShowProblems.id },
            ],
          },
        );
        // those told it failed, for whom it no longer does (one who no longer sees the project
        // is told nothing more of it)
        ws.require(Workbench).notify(
          "success",
          ({ user, sees }) => {
            if (!told.has(user) || failing.has(user)) return undefined;
            told.delete(user);
            return sees(project.uri) ? okText : undefined;
          },
          { setting: `${ID}/notify`, key: subject },
        );
      })
      .catch((e) => console.error(`${ID}: a notification failed:`, e));
  }

  /** Announces that the builds moved on: the open Problems views reload (`on`), and their
   * panels read them again, as their members. */
  #notifyViews() {
    this.#version++;
    for (const l of this.#listeners) l();
    this.#ws.publish(BuildsChanged, { version: this.#version });
  }
}

const builds = new WeakMap<Workspace, Builds>();

/** The workspace's builds (one per workspace, made on first use). */
export function buildsOf(workspace: Workspace): Builds {
  let b = builds.get(workspace);
  if (!b) {
    b = new Builds(workspace);
    builds.set(workspace, b);
  }
  return b;
}
