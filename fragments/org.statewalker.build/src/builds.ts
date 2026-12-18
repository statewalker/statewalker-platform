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
import { ignoreOf, openEngine, problemsOf, runEngine, syncSources } from "./builder.js";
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
  /** Whether a source's path rules are narrower than the output folder's. */
  narrower?: (path: string) => boolean;
  /** The project's own files, walked to sync the sources (the builders read them hidden). */
  files?: FilesApi;
}

/** The mark of an output folder a build owns: a build writes only into a folder that is new or
 * empty when it first builds, or holds this, and Clean removes only such a folder. */
export const OUTPUT_MARK = ".statewalker-build";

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

/** Wraps a FilesApi to hear the paths written and removed through it. */
function recording(files: FilesApi, heard: (path: string) => void): FilesApi {
  const writes = new Set(["write", "remove", "mkdir", "createExclusive"]);
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (writes.has(String(prop)))
        return (path: string, ...rest: unknown[]) => {
          heard(path);
          return value.call(target, path, ...rest);
        };
      if (prop === "move" || prop === "copy")
        return (from: string, to: string) => {
          if (prop === "move") heard(from);
          heard(to);
          return value.call(target, from, to);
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
  /** The last transition notified per entry: a failure, then the recovery, nothing in between. */
  #failed = new Set<string>();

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
      if (out && (uri === out || uri.startsWith(`${out}/`))) continue;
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
        runs.push(this.#submit(entry).catch(() => {}));
      }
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
          entry.problems = await problemsOf(engine, entry.spec.id);
          this.#count(entry);
        } catch (e) {
          entry.info.error = failure(e);
        }
    return entries;
  }

  /** Forgets the entries' state and empties their output folders. */
  async clean(entries: Entry[]): Promise<string[]> {
    const cleaned: string[] = [];
    for (const entry of entries) {
      this.#runner.cancel(entry.key);
      await this.#forget(entry);
      entry.engine = undefined;
      entry.version = undefined;
      entry.dirty = "all";
      entry.problems = [];
      entry.info = { ...entry.info, state: "idle", problems: 0, errors: 0, executed: 0 };
      delete entry.info.at;
      delete entry.info.error;
      if (!entry.info.output) continue; // an output folder outside the project: nothing of ours
      // only a folder a build owns: never one the manifest merely names
      if (!(await this.owns(entry.project))) continue;
      const { files, path } = this.#filesOf(entry.project);
      const out = `/${[path, outputOf(entry.project)].filter(Boolean).join("/")}`;
      if (await files.exists(out)) {
        await files.remove(out);
        this.#ws.changed(entry.info.output);
      }
      cleaned.push(entry.info.output);
    }
    this.#notifyViews();
    return cleaned;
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
    const output = recording(new CompositeFilesApi(files, `/${outputPath}`), (p) => written.add(p));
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
    const engine = await openEngine(
      spec.storage,
      this.#folderOf(entry),
      spec.pipeline(target),
      version,
    );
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

  /** The output folder is the build's: new or empty when it first builds (then marked), or
   * marked. A folder holding files no build wrote is refused (the manifest may name any folder). */
  async #own(entry: Entry): Promise<void> {
    const { files: mountFiles, path } = this.#filesOf(entry.project);
    const folder = `/${[path, outputOf(entry.project)].filter(Boolean).join("/")}`;
    if (await mountFiles.exists(`${folder}/${OUTPUT_MARK}`)) return;
    if (await mountFiles.exists(folder))
      for await (const _ of mountFiles.list(folder))
        throw new Error(
          `The manifest's output folder "${outputOf(entry.project)}" holds files no build wrote: it must be a new or empty folder`,
        );
    await mountFiles.write(`${folder}/${OUTPUT_MARK}`, [
      new TextEncoder().encode(
        "This folder is a build's output: a build may rewrite or remove it.\n",
      ),
    ]);
  }

  /** Whether the output folder is a build's (marked). */
  async owns(project: ProjectData): Promise<boolean> {
    const { files: mountFiles, path } = this.#filesOf(project);
    const folder = `/${[path, outputOf(project)].filter(Boolean).join("/")}`;
    return mountFiles.exists(`${folder}/${OUTPUT_MARK}`);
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
      const engine = await this.#open(entry);
      const target = entry.target as BuildTarget;
      await this.#own(entry);
      // the rules may have changed since: a source now narrower goes (its output disposed), and
      // one left out before is looked at again
      const narrower = entry.narrower ?? (() => false);
      for (const key of await engine.keys(SOURCES))
        if (narrower(key)) await engine.remove(SOURCES, key);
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
      entry.problems = [...(await problemsOf(engine, entry.spec.id)), ...this.#leftOut(entry)];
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

  /** A notification when a build starts failing, and when it recovers, in the workspace's
   * language: no project name in it (every connection shows it); its button opens the clicker's
   * own Problems view. */
  #notify(entry: Entry) {
    const ws = this.#ws;
    if (!ws.registry.has(Workbench.id)) return;
    const failed = entry.info.state === "failed";
    if (failed === this.#failed.has(entry.key)) return;
    if (failed) this.#failed.add(entry.key);
    else this.#failed.delete(entry.key);
    const translator = ws.registry.has(L10n.id)
      ? ws.require(L10n).translator(ID)
      : Promise.resolve((_: string, english: string) => english);
    translator
      .then((t) => {
        const workbench = ws.require(Workbench);
        const builder = entry.info.title;
        const count = entry.info.errors;
        if (!failed) workbench.notify("success", t("notify.ok", NOTICES["notify.ok"], { builder }));
        else
          workbench.notify(
            "error",
            count
              ? t(
                  "notify.failed",
                  count === 1 ? NOTICES["notify.failed.one"] : NOTICES["notify.failed.other"],
                  { builder, count },
                )
              : t("notify.failed", NOTICES["notify.failed"], { builder }),
            {
              actions: [
                {
                  label: t("notify.problems", NOTICES["notify.problems"]),
                  command: ShowProblems.id,
                },
              ],
            },
          );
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
