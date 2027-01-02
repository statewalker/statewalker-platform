// The language service of a file, as its caller sees it. A file's project is the folder holding
// `.project/manifest.json` above it (or a declared one), else its mount's root. The project's code
// files are read once per change of it (the change stream's version), as the runtime, and kept;
// each caller's service gets only those the caller may read (their path rules, an agent's too),
// so a hidden file is neither in their program nor named in an answer. The service itself runs in
// the server part (./programs.ts), one program per caller and project, the last few kept.

import { Access, type Ctx, childUri, Projects, type Workspace } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { FileContent, ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { type FilesApi, tryReadText } from "@statewalker/webrun-files";
import { ModuleTypes, type ModuleTypesApi } from "./api.js";
import type { Answers, OwnTypes } from "./halves.js";
import { DECLARATIONS, MAX_DECLARATIONS } from "./packages.js";
import { ask, getTypes } from "./programs.js";

/** The files the service reads: code, the project's tsconfig.json, and what it asks its packages at. */
const READ = /\.(?:[cm]?tsx?|[cm]?jsx?)$|(?:^|\/)(?:tsconfig|package)\.json$/;
/** Folders it does not enter. */
const SKIP = /(?:^|\/)(?:\.[^/]*|node_modules)(?:\/|$)/;
/** At most this many files, each at most this large. */
const MAX_FILES = 5000;
const MAX_SIZE = 1_000_000;
interface Snapshot {
  version: number;
  /** path in the project -> its text */
  files: Map<string, string>;
  stamps: Map<string, string>;
  /** The packages looked for in the project's node_modules: their declarations, by name; none for
   * one that is not there. */
  packages: Map<string, Promise<OwnPackage | undefined>>;
}
interface OwnPackage {
  /** Its package.json's size and time. */
  stamp: string;
  files: Map<string, string>;
  size: number;
}

/** The most characters of declarations taken from the project's node_modules, as from the registry. */
const MAX_OWN = 16_000_000;

/** The fragment's setting: whether the types of packages the project does not hold come from the npm
 * registry. */
export const PACKAGE_TYPES = "package-types";
/** The questions answered at once with the types there are; the others wait a while for those of
 * the packages a file imports. */
const AT_ONCE = new Set<keyof Answers>(["symbols", "completions", "format", "signatures"]);
export const waiting = { ms: 6000 };

const kept = new WeakMap<Workspace, Map<string, Promise<Snapshot>>>();

/** The JavaScript a build writes in the project's output folder, no source of it: seen as one, it
 * would declare everything twice. */
function builtBy(project: { manifest?: { output?: unknown } }): (path: string) => boolean {
  const output = String(project.manifest?.output ?? "build").replace(/^\/+|\/+$/g, "");
  return (path) => path.startsWith(`${output}/`) && /\.[cm]?js$/.test(path);
}

/** The project folder holding `uri` as the caller sees it, else the mount's root, and which of its
 * files a build wrote. */
async function rootOf(ctx: Ctx, uri: string) {
  const { workspace, caller } = ctx;
  const project = await ctx.get(Projects).of(uri, caller ? { caller } : {});
  return {
    root: project?.uri ?? workspace.resource(uri).mount.root,
    built: project ? builtBy(project) : () => false,
  };
}

/** The project's code files as they are now: re-listed when the project changed, re-read only
 * where a file's size or time moved. Read as the runtime: callers get theirs filtered. */
async function snapshotOf(ctx: Ctx, root: string): Promise<Snapshot> {
  const { workspace } = ctx;
  const snapshots = kept.get(workspace) ?? new Map<string, Promise<Snapshot>>();
  kept.set(workspace, snapshots);
  const version = ctx.get(ProjectChanges).version(root);
  const before = await snapshots.get(root)?.catch(() => undefined);
  if (before && before.version === version) return before;
  const next = (async (): Promise<Snapshot> => {
    const resource = workspace.resource(root);
    const files = resource.mount.require(ProjectFiles).files;
    const base = resource.path ? `/${resource.path}` : "";
    const texts = new Map<string, string>();
    const stamps = new Map<string, string>();
    let count = 0;
    for await (const entry of files.list(base || "/", { recursive: true })) {
      if (entry.kind !== "file" || entry.size > MAX_SIZE) continue;
      const path = entry.path.slice(base.length).replace(/^\/+/, "");
      if (SKIP.test(path) || !READ.test(path)) continue;
      if (++count > MAX_FILES) break;
      const stamp = `${entry.size}:${entry.lastModified}`;
      const text =
        before?.stamps.get(path) === stamp
          ? before.files.get(path)
          : await tryReadText(files, entry.path);
      if (text === undefined) continue;
      texts.set(path, text);
      stamps.set(path, stamp);
    }
    const packages: Snapshot["packages"] = new Map();
    for (const [name, had] of before?.packages ?? []) {
      const own = await had;
      if (own && own.stamp === (await stampOf(files, `${base}/node_modules/${name}`)))
        packages.set(name, had);
    }
    return { version, files: texts, stamps, packages };
  })();
  snapshots.set(root, next);
  next.catch(() => snapshots.delete(root));
  return next;
}

/** What tells one install of a package from another; none when it is not there. */
async function stampOf(files: FilesApi, folder: string): Promise<string | undefined> {
  const stats = await files.stats(`${folder}/package.json`).catch(() => undefined);
  return stats?.kind === "file" ? `${stats.size}:${stats.lastModified}` : undefined;
}

/** A package of the project's node_modules: its declarations, not those of packages inside it. */
async function ownPackage(files: FilesApi, folder: string): Promise<OwnPackage | undefined> {
  const stamp = await stampOf(files, folder);
  if (!stamp) return undefined;
  const texts = new Map<string, string>();
  let size = 0;
  for await (const { kind, path } of files.list(folder, { recursive: true })) {
    const inside = path.slice(folder.length).replace(/^\/+/, "");
    if (kind !== "file" || !DECLARATIONS.test(inside) || SKIP.test(inside)) continue;
    const text = (await tryReadText(files, path)) ?? "";
    size += text.length;
    if (texts.size >= MAX_FILES || size > MAX_DECLARATIONS) return undefined;
    texts.set(inside, text);
  }
  return { stamp, files: texts, size };
}

/** Who answers: the caller's principal (a member, an agent of one), or the runtime itself. */
const whoOf = (ctx: Ctx) =>
  ctx.caller ? JSON.stringify(ctx.runtime.principal({ caller: ctx.caller })) : "";

/** A file of a project, as its caller sees the project. */
export interface ProjectFile {
  /** The project's folder, and the file's path in it. */
  root: string;
  path: string;
  /** The file's text: the editor's, else the saved one; none when it is not code. */
  text: string | undefined;
  /** A file of the project as the language service reads it: the text its answers are about. */
  read(path: string): string | undefined;
  /** Forgets what was read of the project: something in it changed and nobody told. */
  forget(): void;
  /** Asks the language service about it. */
  ask<N extends keyof Answers>(name: N, offset?: number): Promise<ReturnType<Answers[N]>>;
}

/** The file `uri` for the caller. A file they may not read is a 404 (403 for one they see but may
 * not read), naming nothing. `text`: the file as an editor has it, unsaved. `language`:
 * the text is code that stands inside the file, which is no code itself. */
export async function fileFor(
  ctx: Ctx,
  uri: string,
  text?: string,
  language?: "javascript" | "typescript",
): Promise<ProjectFile> {
  const { workspace, caller } = ctx;
  const access = ctx.get(Access);
  if (caller) access.assert(uri, "read", { caller });
  // a file that is not there is refused as a hidden one is: neither tells the other apart
  if (!(await workspace.resource(uri).require(FileContent).exists()))
    throw new AuthError(404, `No ${uri}`);
  const { root, built } = await rootOf(ctx, uri);
  const own = workspace
    .resource(uri)
    .path.slice(workspace.resource(root).path.length)
    .replace(/^\/+/, "");
  // a module of its own beside the file, which only this text is in
  const path =
    language && text !== undefined && !READ.test(own)
      ? `${own}.${language === "typescript" ? "ts" : "js"}`
      : own;
  const snapshot = await snapshotOf(ctx, root);
  const may = caller ? access.of({ caller }) : undefined;
  const visible = new Map<string, string>();
  for (const [p, t] of snapshot.files)
    if ((p === path || !built(p)) && may?.(childUri(root, p)) !== "hidden") visible.set(p, t);
  const key = `${whoOf(ctx)}\n${root}`;
  const sees = (p: string) => may?.(childUri(root, p)) !== "hidden";
  /** The files with those packages of the project's node_modules that were needed so far. */
  const withPackages = async () => {
    const all = new Map(visible);
    let size = 0;
    for (const [name, own] of snapshot.packages) {
      const got = await own;
      // one too many is left out: its imports have no types
      if (!got || size + got.size > MAX_OWN) continue;
      size += got.size;
      for (const [p, t] of got.files) {
        const at = `node_modules/${name}/${p}`;
        if (sees(at)) all.set(at, t);
      }
    }
    return all;
  };
  /** Looks for `names` in the project's node_modules: whether one is there that was not seen before, and
   * those that are not, for this caller. */
  const look = async (names: string[]) => {
    const { mount, path: folder } = workspace.resource(root);
    const { files } = mount.require(ProjectFiles);
    const base = `${folder ? `/${folder}` : ""}/node_modules`;
    let found = false;
    const others: string[] = [];
    const any = await files.exists(base).catch(() => false);
    await Promise.all(
      names.map(async (name) => {
        const known = snapshot.packages.get(name);
        const own =
          known ?? (any ? ownPackage(files, `${base}/${name}`).catch(() => undefined) : undefined);
        snapshot.packages.set(name, Promise.resolve(own));
        const has = (await own) && sees(`node_modules/${name}/package.json`);
        if (has && !known) found = true;
        if (!has) others.push(name);
      }),
    );
    return { found, others };
  };
  /** Gets the types of `names`: the project's own packages, else the registry's when the setting
   * says so. Whether there may be more to answer with. */
  const get = async (names: string[]): Promise<boolean> => {
    const { found, others } = await look(names);
    const own: OwnTypes = {};
    for (const p of workspace.registry.match(workspace, ModuleTypes.id)) {
      const its = p.create(workspace) as ModuleTypesApi | undefined;
      for (const name of its ? [its.package].flat() : [])
        if (its && others.includes(name)) own[name] = await its.files(name);
    }
    const wanted = (await ctx.setting<boolean>(PACKAGE_TYPES)) ? others : Object.keys(own);
    if (!wanted.length) return found;
    await getTypes(workspace, key, wanted, own);
    return true;
  };
  return {
    root,
    path,
    text: text ?? visible.get(path),
    read: (p) => visible.get(p),
    forget: () => void kept.get(workspace)?.delete(root),
    ask: async (name, offset) => {
      const until = Date.now() + waiting.ms;
      const asked = new Set<string>();
      for (;;) {
        const { answer, missing, given } = await ask(workspace, key, await withPackages(), {
          name,
          args: offset === undefined ? [path] : [path, offset],
          ...(text === undefined ? {} : { text }),
        });
        // one the registry gave may have been installed since
        const unseen = given.filter((name) => !snapshot.packages.has(name));
        if (unseen.length && (await look(unseen)).found) continue;
        if (missing.every((name) => asked.has(name))) return answer;
        for (const name of missing) asked.add(name);
        const more = get(missing).catch(() => false);
        // they come meanwhile, for the next question
        if (AT_ONCE.has(name)) return answer;
        // with them the program may import others: until it has all, or the wait is over
        if (!(await within(more, until - Date.now()))) return answer;
      }
    },
  };
}

/** What `work` gives, or nothing after `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A position's offset in `text`: `offset`, else a 1-based line and column. */
export function offsetOf(
  text: string,
  at: { offset?: number; line?: number; column?: number },
): number {
  if (typeof at.offset === "number") return Math.max(0, Math.min(text.length, at.offset));
  const line = Math.max(1, Math.floor(Number(at.line) || 1));
  const column = Math.max(1, Math.floor(Number(at.column) || 1));
  let start = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return text.length;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return Math.min(start + column - 1, end < 0 ? text.length : end);
}
