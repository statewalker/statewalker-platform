// The builds of a workspace (statewalker/statewalker-root#859, the projects ADR's decision 11):
// which builder builds which project (its natures, its manifest's `builders`), when (the change
// stream touched it, or someone asked), and where each stands. A build is the runtime's own work:
// it reads every file of the project and writes its output folder, whatever a member sees; what
// a caller reads back (status, problems) is filtered by their access.
//
// Each (builder, project) has one webrun-builder engine, opened once per wake from the state the
// builder fragment's instance keeps (so a build resumes after the runtime sleeps), its sources
// synced in full on its first run and then only for the paths the change stream names.

import {
  Access,
  type CommandScope,
  type ProjectData,
  Projects,
  Views,
  type Workspace,
} from "@statewalker/core.kernel";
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
  type BuildTarget,
  ID,
  outputFolder,
  PROBLEMS_VIEW_PREFIX,
  type Problem,
  ShowProblems,
  SOURCES,
} from "./api.js";
import {
  ignoreOf,
  openEngine,
  problemsOf,
  readText,
  runEngine,
  syncSources,
  writeBytes,
} from "./builder.js";
import { type BuildRunner, localRunner } from "./runner.js";
import { NOTICES } from "./texts.js";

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
  /** What to sync before the next run: every file, or these paths. */
  dirty: Set<string> | "all";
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
}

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

/** The manifest's entry for a builder: `builders: ["<id>"]` or `[{ id: "<id>", … }]`. */
export function configOf(project: ProjectData, id: string): Record<string, unknown> | undefined {
  const list = Array.isArray(project.manifest?.builders) ? project.manifest.builders : [];
  for (const b of list) {
    if (b === id) return {};
    if (b && typeof b === "object" && (b as { id?: unknown }).id === id) {
      const { id: _, ...config } = b as Record<string, unknown>;
      return config;
    }
  }
  return undefined;
}

/** The output folder, relative to the project (the api's `outputFolder`). */
export const outputOf = (project: ProjectData): string => outputFolder(project);

/** The output folder's URI, or undefined while the manifest names one outside the project. */
const outputUriOf = (project: ProjectData): string | undefined => {
  try {
    return `${project.uri}/${outputFolder(project)}`;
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
  heard: (path: string) => void,
): FilesApi {
  const refuse = (p: string) =>
    new Error(`The output "${p}" exists and no build wrote it: it is left as it is`);
  /** The path to write, or undefined when a file no build wrote is there: it is kept. */
  const mayWrite = async (path: string) => {
    const p = norm(path);
    if (!known.has(p) && (await files.exists(`/${p}`))) {
      kept.add(p);
      return undefined;
    }
    kept.delete(p);
    return p;
  };
  const removeKnown = async (path: string) => {
    const p = norm(path);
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
          await value.call(target, path, content);
          known.add(p);
          heard(p);
        };
      if (prop === "createExclusive")
        return async (path: string, content: unknown) => {
          const done = await value.call(target, path, content);
          if (done) {
            known.add(norm(path));
            heard(norm(path));
          }
          return done;
        };
      if (prop === "remove") return removeKnown;
      if (prop === "move" || prop === "copy")
        return async (from: string, to: string) => {
          if (prop === "move" && !known.has(norm(from))) throw refuse(norm(from));
          const p = await mayWrite(to);
          if (p === undefined) return false;
          const done = await value.call(target, from, to);
          known.add(p);
          heard(p);
          if (prop === "move") {
            known.delete(norm(from));
            heard(norm(from));
          }
          return done;
        };
      if (prop === "mkdir")
        return (path: string) => {
          heard(norm(path));
          return value.call(target, path);
        };
      return value.bind(target);
    },
  });
}

export class Builds {
  #ws: Workspace;
  #runner: BuildRunner;
  #entries = new Map<string, Entry>();
  #active = false;
  #version = 0;
  #listeners = new Set<() => void>();
  /** The members told an entry's build failed (by entry): each is told of a failure, then of the
   * recovery, nothing in between, as they see it (#415). */
  #failed = new Map<string, Set<string>>();

  constructor(workspace: Workspace, runner: BuildRunner = localRunner()) {
    this.#ws = workspace;
    this.#runner = runner;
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

  /** Whether `spec` builds `project`, and with which config. */
  applies(spec: BuilderSpec, project: ProjectData): Record<string, unknown> | undefined {
    const config = configOf(project, spec.id);
    if (config) return config;
    return project.natures.includes(spec.nature ?? spec.id) ? {} : undefined;
  }

  /** The (builder, project) entries of `projects`, made as they are first needed; an entry whose
   * project's data changed (its manifest) keeps its state and takes the new data. */
  entriesOf(projects: ProjectData[], builder?: string): Entry[] {
    const out: Entry[] = [];
    for (const project of projects)
      for (const spec of this.specs()) {
        if (builder && spec.id !== builder) continue;
        if (!this.applies(spec, project)) continue;
        const key = `${spec.id}|${project.uri}`;
        let entry = this.#entries.get(key);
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
            info: {
              project: project.uri,
              name: project.name,
              builder: spec.id,
              title: spec.title ?? spec.id,
              state: "idle",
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

  /** From now on, the change stream builds what it touches (once per wake). */
  activate(): void {
    if (this.#active) return;
    this.#active = true;
    const ws = this.#ws;
    if (!ws.registry.has(ProjectChanges.id)) return;
    ws.require(ProjectChanges).subscribe((batch) => {
      this.#changed(batch.uris).catch((e) => console.error(`${Builder.id}: a build failed:`, e));
    });
  }

  async #changed(uris: readonly string[]) {
    const projects = await this.projects();
    const touched = new Map<string, { project: ProjectData; paths: Set<string> }>();
    const freed = new Set<Entry>();
    for (const uri of uris) {
      // the innermost project holding it (projects do not nest, but be sure)
      const project = projects
        .filter((p) => uri === p.uri || uri.startsWith(`${p.uri}/`))
        .sort((a, b) => b.uri.length - a.uri.length)[0];
      if (!project) continue;
      const path = uri.slice(project.uri.length + 1);
      // its own output (written by a build) is no source: a build never builds again on the
      // echo of what it wrote. `.project/` is its configuration, which the manifest carries.
      const out = outputUriOf(project);
      if (out && (uri === out || uri.startsWith(`${out}/`))) {
        // ...but a file in the way of an output left unbuilt may have gone (#411)
        const at = uri.slice(out.length + 1);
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
    const runs: Promise<unknown>[] = [];
    for (const { project, paths } of touched.values())
      for (const entry of this.entriesOf([project])) {
        if (entry.dirty !== "all") {
          // the whole project when its root changed (a mount re-read)
          if (paths.has("")) entry.dirty = "all";
          else for (const p of paths) entry.dirty.add(p);
        }
        freed.delete(entry);
        runs.push(this.#submit(entry).catch(() => {}));
      }
    // the run looks at its kept outputs again (#411)
    for (const entry of freed) runs.push(this.#submit(entry).catch(() => {}));
    await Promise.all(runs);
  }

  /** Builds the entries now; `full` runs every task again. Resolves with their infos. */
  async build(entries: Entry[], full = false): Promise<BuildInfo[]> {
    this.activate();
    await Promise.all(
      entries.map(async (entry) => {
        if (full) {
          entry.dirty = "all";
          entry.version = undefined; // opened again: every task invalidated
          entry.engine = undefined;
          await this.#forget(entry);
        }
        await this.#submit(entry).catch(() => {});
      }),
    );
    return entries.map((e) => ({ ...e.info }));
  }

  /** Reads the entries' last state without building (their engines opened once per wake). */
  async load(entries: Entry[]): Promise<Entry[]> {
    for (const entry of entries) await this.#localize(entry);
    for (const entry of entries)
      if (!entry.engine && !this.#runner.busy(entry.key))
        try {
          const engine = await this.#open(entry);
          entry.problems = [...(await problemsOf(engine, entry.spec.id)), ...this.#keptOut(entry)];
          this.#count(entry);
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
      this.#runner.cancel(entry.key);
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
        .then((r) => r.outputs)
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
        this.#ws.changed(`${entry.info.output}/${p}`);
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
    const access = scope.caller
      ? this.#ws.require(Access).of({ caller: scope.caller })
      : () => "admin" as const;
    return entries.flatMap((e) =>
      e.problems
        .filter((p) => access(p.path ? `${e.project.uri}/${p.path}` : e.project.uri) !== "hidden")
        .map((p) => ({
          ...p,
          project: e.project.uri,
          uri: p.path ? `${e.project.uri}/${p.path}` : e.project.uri,
        })),
    );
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

  #submit(entry: Entry): Promise<void> {
    if (entry.info.state !== "running") entry.info.state = "queued";
    return this.#runner.submit({ key: entry.key, run: (signal) => this.#run(entry, signal) });
  }

  #filesOf(project: ProjectData): { files: FilesApi; path: string } {
    const resource = this.#ws.resource(project.uri);
    return { files: resource.mount.require(ProjectFiles).files, path: resource.path };
  }

  async #open(entry: Entry): Promise<BuildEngine> {
    const { project, spec } = entry;
    const config = this.applies(spec, project) ?? {};
    const outputPath = outputOf(project);
    const version = JSON.stringify([spec.version ?? "", config, outputPath]);
    if (entry.engine && entry.version === version) return entry.engine;
    const { files: mountFiles, path } = this.#filesOf(project);
    const files = path ? new CompositeFilesApi(mountFiles, `/${path}`) : mountFiles;
    const written = new Set<string>();
    ({ outputs: entry.outputs, kept: entry.kept } = await this.#loadOutputs(entry, outputPath));
    const output = guarded(
      new CompositeFilesApi(files, `/${outputPath}`),
      entry.outputs,
      entry.kept,
      (p) => written.add(p),
    );
    // a build is the runtime's own work, and its output is read by whoever reads the output
    // folder: a source whose path rules are narrower than the folder's is no source, and no
    // builder reads it (its content would reach people it is hidden from)
    const ws = this.#ws;
    const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
    const outputUri = `${project.uri}/${outputPath}`;
    const narrower = (p: string) =>
      !!p && !!access?.covers && !access.covers(`${project.uri}/${p}`, outputUri);
    entry.narrower = narrower;
    entry.files = files;
    const target: BuildTarget = {
      project: { name: project.name, uri: project.uri },
      config,
      files: hiding(files, narrower),
      output,
      outputPath,
    };
    const pipeline = spec.pipeline(target);
    this.#defs.set(
      entry.key,
      pipeline.map((d) => d.id),
    );
    const engine = await openEngine(spec.storage, this.#folderOf(entry), pipeline, version);
    entry.engine = engine;
    entry.version = version;
    entry.target = target;
    const ignored = await ignoreOf(files, outputPath);
    entry.ignored = (p: string) => {
      if (ignored(p)) return true;
      if (narrower(p)) {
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
      message:
        "Left out of the build: its path rules are narrower than the output folder's, so its output would show it to more people",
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
          `The manifest's output folder "${outputOf(entry.project)}" holds files no build wrote: it must be a new or empty folder`,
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
  ): Promise<{ outputs: Set<string>; kept: Set<string> }> {
    const raw = await readText(entry.spec.storage, this.#outputsFile(entry));
    const record = raw
      ? (JSON.parse(raw) as { output?: string; paths?: string[]; kept?: string[] })
      : undefined;
    if (record?.output === outputPath)
      return { outputs: new Set(record.paths ?? []), kept: new Set(record.kept ?? []) };
    if (record?.output) {
      const old = ownedRecord(`${entry.project.uri}/${record.output}`);
      if (await entry.spec.storage.exists(old)) await entry.spec.storage.remove(old);
    }
    await writeBytes(
      entry.spec.storage,
      this.#outputsFile(entry),
      JSON.stringify({ output: outputPath, paths: [] }),
    );
    return { outputs: new Set(), kept: new Set() };
  }

  /** Keeps the paths the builder wrote, and those it left unbuilt (#411), with their output
   * folder, in its instance. */
  async #saveOutputs(entry: Entry): Promise<void> {
    await writeBytes(
      entry.spec.storage,
      this.#outputsFile(entry),
      JSON.stringify({
        output: entry.target?.outputPath ?? outputOf(entry.project),
        paths: [...entry.outputs].sort(),
        kept: [...entry.kept].sort(),
      }),
    );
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

  async #run(entry: Entry, signal: AbortSignal): Promise<void> {
    await this.#localize(entry).catch(() => {});
    entry.info.state = "running";
    entry.info.executed = 0;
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
      if (dirty !== "all") for (const p of entry.excluded) dirty.add(p);
      else entry.excluded.clear();
      entry.dirty = new Set();
      await syncSources(
        engine,
        entry.files ?? target.files,
        entry.ignored ?? (() => false),
        dirty === "all" ? undefined : [...dirty],
      );
      await runEngine(engine, {
        signal,
        onProgress: (p) => {
          entry.info.executed = (entry.info.executed ?? 0) + p.executed;
          this.#notifyViews();
        },
      });
      entry.problems = [
        ...(await problemsOf(engine, entry.spec.id)),
        ...this.#leftOut(entry),
        ...this.#keptOut(entry),
      ];
      this.#count(entry);
      entry.info.state = entry.info.errors ? "failed" : "ok";
    } catch (e) {
      entry.info.error = failure(e);
      entry.info.state = "failed";
      // a run that could not start is the project's problem, at its manifest when it is about it
      entry.problems = [
        {
          builder: entry.spec.id,
          path: /manifest/.test(entry.info.error) ? ".project/manifest.json" : "",
          severity: "error",
          message: entry.info.error,
        },
      ];
      this.#count(entry);
      // the engine may be half-open: opened again on the next run
      entry.engine = undefined;
      entry.version = undefined;
    } finally {
      entry.info.at = Date.now();
      if (entry.engine) await this.#saveOutputs(entry).catch(() => {});
      this.#report(entry);
      this.#notify(entry);
      this.#notifyViews();
    }
  }

  /** The output written reaches the change stream (a preview reloads; the stream's own
   * consumers skip it as a source). */
  #report(entry: Entry) {
    const written = this.#written.get(entry.key);
    if (!written?.size) return;
    for (const path of written)
      this.#ws.changed(`${entry.info.output}/${path.replace(/^\/+/, "")}`.replace(/\/+$/, ""));
    written.clear();
  }

  /** A notification to each member when the build starts failing for them, and when it
   * recovers, in the workspace's language: no project name in it; its count is the errors they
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
    const builder = entry.info.title;
    translator
      .then((t) => {
        const told = this.#failed.get(key) ?? new Set<string>();
        this.#failed.set(key, told);
        const failedText = (count: number) =>
          count
            ? t(
                "notify.failed",
                count === 1 ? NOTICES["notify.failed.one"] : NOTICES["notify.failed.other"],
                { builder, count },
              )
            : t("notify.failed", NOTICES["notify.failed"], { builder });
        const okText = t("notify.ok", NOTICES["notify.ok"], { builder });
        const failing = new Set<string>();
        ws.require(Workbench).notify(
          "error",
          ({ user, sees }) => {
            if (!sees(project.uri)) return undefined;
            const errors = problems.filter(
              (p) =>
                p.severity === "error" && sees(p.path ? `${project.uri}/${p.path}` : project.uri),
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
            actions: [
              { label: t("notify.problems", NOTICES["notify.problems"]), command: ShowProblems.id },
            ],
          },
        );
        // those told it failed, for whom it no longer does (one who no longer sees the project
        // is told nothing more of it)
        ws.require(Workbench).notify("success", ({ user, sees }) => {
          if (!told.has(user) || failing.has(user)) return undefined;
          told.delete(user);
          return sees(project.uri) ? okText : undefined;
        });
      })
      .catch((e) => console.error(`${ID}: a notification failed:`, e));
  }

  /** Marks the open Problems views stale (their panels read them again, as their members). */
  #notifyViews() {
    this.#version++;
    for (const l of this.#listeners) l();
    const ws = this.#ws;
    if (!ws.registry.has(Views.id)) return;
    const views = ws.require(Views);
    views
      .list()
      .then((ids) => {
        for (const id of ids)
          if (id.startsWith(PROBLEMS_VIEW_PREFIX))
            views.update(id, { stale: this.#version }).catch(() => {});
      })
      .catch(() => {});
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
