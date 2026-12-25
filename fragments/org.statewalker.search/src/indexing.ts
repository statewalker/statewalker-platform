// How the indexes follow the files (statewalker/statewalker-root#862): one index per project (a
// folder with `.project/manifest.json`, or a declared one: core.sdk's `Projects`), and one for
// each mount's files outside its projects. Files are read through their mount's FilesApi (the
// files fragment's `ProjectFiles`) as the runtime, so an index is the same whoever used it last;
// what each caller may read is decided at search (`access.check`).
//
// An index is brought up to date by a scan when first used while the runtime is awake (a file
// whose mtime and size are unchanged is not read again, one whose text hashes the same is not
// split again, a file gone leaves it), and again once its last scan is older than `RESCAN_MS`.
// Where vectors are made (search by meaning), a project that never had a scan has its first one when
// the runtime wakes, or when it is made: its vectors take a while, and are ready sooner.
// In between it follows the change stream (`ProjectChanges`): what changed in an index used since
// the runtime woke is indexed again in the background, and a search waits for it.

import { type Mount, Projects as ProjectsToken, type Workspace } from "@statewalker/core.sdk";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { type FilesApi, readText } from "@statewalker/webrun-files";
import type { IndexReport, UnreadReason } from "./api.js";
import { at, blocksOf, entered, hashOf, indexable, listed } from "./blocks.js";
import type { ServerPart, StoredDoc } from "./server.js";

/** The largest file indexed, and the most files an index holds. */
const MAX_SIZE = 2 * 1024 * 1024;
/** The most files a scan lists (a test lowers it). */
export const LIMITS = { files: 5000 };
/** An index used after its last scan is this old (ms) is scanned again: what changed outside the
 * runtime with no watcher reporting it. */
export const RESCAN_MS = 60_000;

/** A project's files as its index sees them. */
export interface ProjectScope {
  /** Its folder's URI (`resource://<mount>[/<path>]`): the index's name. */
  project: string;
  mount: Mount;
  files: FilesApi;
  /** Its folder in its mount's FilesApi: "" for the mount's root, else "apps/site". */
  folder: string;
  /** Its projects' folders inside it (paths in it), whose files are theirs. */
  nested: string[];
}

const trim = (uri: string) => uri.replace(/\/+$/, "");

/** Every index's scope: the projects, and each mount's root unless a project is there. */
export async function scopesOf(ws: Workspace): Promise<ProjectScope[]> {
  const projects = ws.registry.has(ProjectsToken.id)
    ? (await ws.require(ProjectsToken).list()).map((p) => trim(p.uri))
    : [];
  const out: ProjectScope[] = [];
  for (const mount of ws.mounts()) {
    const files = mount.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = trim(mount.root);
    const mine = projects.filter((p) => p === root || p.startsWith(`${root}/`));
    const roots = mine.includes(root) ? mine : [root, ...mine];
    for (const project of roots) {
      const folder = project === root ? "" : project.slice(root.length + 1);
      const nested = roots
        .filter((p) => p !== project && p.startsWith(`${project}/`))
        .map((p) => p.slice(project.length + 1));
      out.push({ project, mount, files, folder, nested });
    }
  }
  return out.sort((a, b) => a.project.localeCompare(b.project));
}

/** The scope holding `uri` (the deepest), and `uri`'s path in it ("" for its folder). */
export function scopeOf(
  scopes: readonly ProjectScope[],
  uri: string,
): { scope: ProjectScope; path: string } | undefined {
  const u = trim(uri);
  let best: ProjectScope | undefined;
  for (const s of scopes)
    if (
      (u === s.project || u.startsWith(`${s.project}/`)) &&
      s.project.length > (best?.project.length ?? -1)
    )
      best = s;
  return best && { scope: best, path: u === best.project ? "" : u.slice(best.project.length + 1) };
}

interface ScopeFile {
  /** In the project: "guide/setup.md". */
  path: string;
  mtime: number;
  size: number;
}

/** A file its index leaves out. */
interface UnreadFile {
  path: string;
  reason: UnreadReason;
}

/** A project's indexable files at or under `prefix` (a file's path or a folder's), recursively,
 * dot folders, node_modules and nested projects skipped; `truncated` when the walk stopped at the
 * file cap (`LIMITS.files`), so files it did not reach are not known to be gone; `unread`, the
 * project's files left out and why (as many as the cap). */
export async function filesOf(
  scope: ProjectScope,
  prefix: string,
): Promise<{ files: ScopeFile[]; unread: UnreadFile[]; truncated: boolean; more: boolean }> {
  const base = scope.folder ? `/${scope.folder}` : "";
  const start = prefix ? `${base}/${prefix}` : base || "/";
  const stats = await scope.files.stats(start);
  if (!stats) return { files: [], unread: [], truncated: false, more: false };
  const found: ScopeFile[] = [];
  const unread: UnreadFile[] = [];
  let truncated = false;
  let more = false;
  /** Keeps a file: among those indexed, or those left out. */
  const add = (file: ScopeFile) => {
    const { path, size } = file;
    if (scope.nested.some((n) => path === n || path.startsWith(`${n}/`)) || !listed(path)) return;
    if (indexable(path) && size <= MAX_SIZE) found.push(file);
    else if (unread.length < LIMITS.files)
      unread.push({ path, reason: indexable(path) ? "size" : "kind" });
    else more = true;
  };
  if (stats.kind === "file") {
    add({ path: prefix, mtime: stats.lastModified ?? 0, size: stats.size ?? 0 });
    return { files: found, unread, truncated, more };
  }
  const walk = async (dir: string) => {
    for await (const e of scope.files.list(dir)) {
      if (found.length >= LIMITS.files) {
        truncated = true;
        return;
      }
      const full = e.path.startsWith("/") ? e.path : `/${e.path}`;
      const path = full.slice(base.length + 1);
      const name = path.split("/").pop() ?? "";
      if (e.kind === "directory") {
        if (entered(name) && !scope.nested.includes(path)) await walk(full);
      } else add({ path, mtime: e.lastModified, size: e.size });
    }
  };
  await walk(start);
  const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);
  return { files: found.sort(byPath), unread: unread.sort(byPath), truncated, more };
}

/** What a sync did, with the paths it saw and touched (in the project), so that what is reported
 * to a caller counts only what they may see. */
export interface Synced extends IndexReport {
  paths: { documents: string[]; added: string[]; updated: string[]; removed: string[] };
}

/** Brings a project's index up to date with its files at or under `prefix`. */
export async function sync(
  /** The server part as the runtime: the index is not the caller's. */
  server: ServerPart,
  scope: ProjectScope,
  prefix = "",
  force = false,
): Promise<Synced> {
  const [{ files, truncated }, stored] = await Promise.all([
    filesOf(scope, prefix),
    server.docs({ project: scope.project, prefix }),
  ]);
  const known = new Map(stored.map((d) => [d.path, d]));
  const report: Synced = {
    project: scope.project,
    documents: files.length,
    added: 0,
    updated: 0,
    removed: 0,
    paths: { documents: files.map((f) => f.path), added: [], updated: [], removed: [] },
  };
  const put: StoredDoc[] = [];
  const base = scope.folder ? `/${scope.folder}` : "";
  for (const file of files) {
    const before = known.get(file.path);
    known.delete(file.path);
    if (!force && before && before.mtime === file.mtime && before.size === file.size) continue;
    let text: string;
    try {
      text = await readText(scope.files, `${base}/${file.path}`);
    } catch {
      continue; // gone between the listing and the read: the next change or scan sees it
    }
    const hash = hashOf(text);
    if (!force && before?.hash === hash) {
      // touched, not changed: its new mtime only
      await server.touch(scope.project, file.path, file.mtime, file.size);
      continue;
    }
    put.push({
      path: file.path,
      hash,
      mtime: file.mtime,
      size: file.size,
      blocks: blocksOf(file.path, text),
    });
    if (before) {
      report.updated++;
      report.paths.updated.push(file.path);
    } else {
      report.added++;
      report.paths.added.push(file.path);
    }
  }
  // a walk cut off at the cap did not see every file: only those whose file is gone leave
  const gone: string[] = [];
  for (const path of known.keys())
    if (!truncated || !(await scope.files.stats(`${base}/${path}`))) gone.push(path);
  report.removed = gone.length;
  report.paths.removed = gone;
  await server.apply(scope.project, put, gone);
  if (!prefix) await server.scanned(scope.project, Date.now());
  return report;
}

/** The indexes of one workspace while its runtime is awake: which were scanned when, what the
 * change stream reported since, and one piece of work at a time per index. */
export class Indexes {
  #ws: Workspace;
  #server: ServerPart;
  #scanned = new Map<string, number>();
  #dirty = new Set<string>();
  #queues = new Map<string, Promise<unknown>>();
  #flushing: Promise<void> | undefined;
  #ahead = false;

  constructor(ws: Workspace, server: ServerPart) {
    this.#ws = ws;
    this.#server = server;
    if (ws.registry.has(ProjectChanges.id))
      ws.require(ProjectChanges).subscribe((batch) => {
        for (const uri of batch.uris) this.#dirty.add(uri);
        this.#flushing ??= Promise.resolve().then(() => this.#flush());
      });
  }

  /** Runs `fn` after every earlier piece of work on `project`'s index. */
  #serial<T>(project: string, fn: () => Promise<T>): Promise<T> {
    const before = this.#queues.get(project) ?? Promise.resolve();
    const run = before.then(fn, fn);
    this.#queues.set(
      project,
      run.catch(() => {}),
    );
    return run;
  }

  /** Indexes again what the change stream reported, in the indexes scanned since the runtime
   * woke (the others are scanned when first used). */
  async #flush(): Promise<void> {
    try {
      while (this.#dirty.size) {
        const uris = [...this.#dirty];
        this.#dirty.clear();
        const scopes = await scopesOf(this.#ws);
        // a `.project` change may add or remove a project: those indexes are scanned again
        if (uris.some((u) => u.split("/").includes(".project"))) {
          this.#scanned.clear();
          if (this.#ahead)
            void this.#first().catch((e) => console.error("indexing a new project failed:", e));
        }
        const work = new Map<string, { scope: ProjectScope; paths: Set<string> }>();
        for (const uri of uris) {
          const found = scopeOf(scopes, uri);
          if (!found || !this.#scanned.has(found.scope.project)) continue;
          const w = work.get(found.scope.project) ?? { scope: found.scope, paths: new Set() };
          w.paths.add(found.path);
          work.set(found.scope.project, w);
        }
        for (const { scope, paths } of work.values())
          await this.#serial(scope.project, async () => {
            // a path under another reported is covered by it
            const all = [...paths].sort();
            for (const path of all.filter((p, i) => !all.slice(0, i).some((q) => at(q)(p))))
              await sync(this.#server, scope, path).catch((e) =>
                console.error(`${scope.project}: indexing ${path} failed:`, e),
              );
          });
      }
    } finally {
      this.#flushing = undefined;
      if (this.#dirty.size) this.#flushing = this.#flush();
    }
  }

  /** The indexes `scopes` names, up to date: scanned when not since the runtime woke or not for
   * `RESCAN_MS`, and with what the change stream reported. */
  async ready(scopes: readonly ProjectScope[]): Promise<void> {
    await this.#flushing;
    for (const scope of scopes) {
      const last = this.#scanned.get(scope.project);
      if (last !== undefined && Date.now() - last < RESCAN_MS) {
        await this.#queues.get(scope.project);
        continue;
      }
      await this.reindex(scope);
    }
  }

  /** Reads the projects ahead of their first use, those there are and those made later. */
  ahead(): Promise<void> {
    this.#ahead = true;
    return this.#first();
  }

  /** Scans the projects whose index never was. */
  async #first(): Promise<void> {
    const scopes = await scopesOf(this.#ws);
    const known = await this.#server.scans(scopes.map((s) => s.project));
    for (const [i, scope] of scopes.entries())
      if (known[i] === null && !this.#scanned.has(scope.project)) await this.reindex(scope);
  }

  /** Brings an index up to date with the files at or under `prefix` (all: a scan). */
  reindex(scope: ProjectScope, prefix = "", force = false): Promise<Synced> {
    return this.#serial(scope.project, async () => {
      const report = await sync(this.#server, scope, prefix, force);
      if (!prefix) this.#scanned.set(scope.project, Date.now());
      return report;
    });
  }
}

const byWorkspace = new WeakMap<Workspace, Indexes>();
/** The workspace's indexes, following its change stream from their first use; `server` is the
 * server part acting as the runtime. */
export function indexesOf(ws: Workspace, server: ServerPart): Indexes {
  let indexes = byWorkspace.get(ws);
  if (!indexes) {
    indexes = new Indexes(ws, server);
    byWorkspace.set(ws, indexes);
  }
  return indexes;
}
