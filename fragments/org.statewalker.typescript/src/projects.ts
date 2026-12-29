// The language service of a file, as its caller sees it. A file's project is the folder holding
// `.project/manifest.json` above it (or a declared one), else its mount's root. The project's code
// files are read once per change of it (the change stream's version), as the runtime, and kept;
// each caller's service gets only those the caller may read (their path rules, an agent's too),
// so a hidden file is neither in their program nor named in an answer. The service itself runs in
// the server part (./programs.ts), one program per caller and project, the last few kept.

import { Access, type Ctx, childUri, Projects, type Workspace } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { FileContent, ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { tryReadText } from "@statewalker/webrun-files";
import type { Answers } from "./halves.js";
import { ask } from "./programs.js";

/** The files the service reads: code, and the project's tsconfig.json. */
const READ = /\.(?:[cm]?tsx?|[cm]?jsx?)$|(?:^|\/)tsconfig\.json$/;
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
}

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
    return { version, files: texts, stamps };
  })();
  snapshots.set(root, next);
  next.catch(() => snapshots.delete(root));
  return next;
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
 * not read), naming nothing. `text`: the file as an editor has it, unsaved. */
export async function fileFor(ctx: Ctx, uri: string, text?: string): Promise<ProjectFile> {
  const { workspace, caller } = ctx;
  const access = ctx.get(Access);
  if (caller) access.assert(uri, "read", { caller });
  // a file that is not there is refused as a hidden one is: neither tells the other apart
  if (!(await workspace.resource(uri).require(FileContent).exists()))
    throw new AuthError(404, `No ${uri}`);
  const { root, built } = await rootOf(ctx, uri);
  const path = workspace
    .resource(uri)
    .path.slice(workspace.resource(root).path.length)
    .replace(/^\/+/, "");
  const snapshot = await snapshotOf(ctx, root);
  const may = caller ? access.of({ caller }) : undefined;
  const visible = new Map<string, string>();
  for (const [p, t] of snapshot.files)
    if ((p === path || !built(p)) && may?.(childUri(root, p)) !== "hidden") visible.set(p, t);
  return {
    root,
    path,
    text: text ?? visible.get(path),
    read: (p) => visible.get(p),
    forget: () => void kept.get(workspace)?.delete(root),
    ask: (name, offset) =>
      ask(workspace, `${whoOf(ctx)}\n${root}`, visible, {
        name,
        args: offset === undefined ? [path] : [path, offset],
        ...(text === undefined ? {} : { text }),
      }),
  };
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
