// The language service of a file, as its caller sees it. A file's project is the folder holding
// `.project/manifest.json` above it (or a declared one), else its mount's root. The project's code
// files are read once per change of it (the change stream's version), as the runtime, and kept;
// each caller's service gets only those the caller may read (their path rules, an agent's too),
// so a hidden file is neither in their program nor named in an answer. One service per caller and
// project, the last few kept.

import { AuthError } from "@statewalker/core.app-runtime/access";
import { Access, type CommandScope, Projects, type Workspace } from "@statewalker/core.kernel";
import { FileContent, ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { tryReadText } from "@statewalker/webrun-files";
import { ID } from "./api.js";
import { hostLibs, loadLibs, typeScriptLibs } from "./libs.js";
import { hideNode } from "./not-node.js";
import type { TypeScriptProject } from "./service.js";

/** TypeScript itself (9 MB of JavaScript): evaluated on the first request, never at start, and
 * told it is not on Node while it evaluates (./not-node.ts). */
let loading: Promise<typeof import("./service.js")> | undefined;
const typescript = () => {
  if (!loading) {
    const restore = hideNode();
    loading = import("./service.js").finally(restore);
    loading.catch(() => {
      loading = undefined;
    });
  }
  return loading;
};

/** The files the service reads: code, and the project's tsconfig.json. */
const READ = /\.(?:[cm]?tsx?|[cm]?jsx?)$|(?:^|\/)tsconfig\.json$/;
/** Folders it does not enter. */
const SKIP = /(?:^|\/)(?:\.[^/]*|node_modules)(?:\/|$)/;
/** At most this many files, each at most this large. */
const MAX_FILES = 5000;
const MAX_SIZE = 1_000_000;
/** Services kept per runtime (one per caller and project). */
const KEEP = 8;

interface Snapshot {
  version: number;
  /** path in the project -> its text */
  files: Map<string, string>;
  stamps: Map<string, string>;
}

interface State {
  snapshots: Map<string, Promise<Snapshot>>;
  services: Map<string, Promise<TypeScriptProject>>;
}

const states = new WeakMap<Workspace, State>();
const stateOf = (workspace: Workspace): State => {
  let s = states.get(workspace);
  if (!s) {
    s = { snapshots: new Map(), services: new Map() };
    states.set(workspace, s);
  }
  return s;
};

/** The project folder holding `uri` as the caller sees it, else the mount's root. */
async function rootOf(scope: CommandScope, uri: string): Promise<string> {
  const { workspace, caller } = scope;
  const project = await workspace.require(Projects).of(uri, caller ? { caller } : {});
  return project?.uri ?? workspace.resource(uri).mount.root;
}

/** The project's code files as they are now: re-listed when the project changed, re-read only
 * where a file's size or time moved. Read as the runtime: callers get theirs filtered. */
async function snapshotOf(workspace: Workspace, root: string): Promise<Snapshot> {
  const state = stateOf(workspace);
  const version = workspace.require(ProjectChanges).version(root);
  const kept = state.snapshots.get(root);
  const before = kept ? await kept.catch(() => undefined) : undefined;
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
  state.snapshots.set(root, next);
  next.catch(() => state.snapshots.delete(root));
  return next;
}

/** The libraries a project's options name, beyond those every service starts from. */
async function librariesFor(workspace: Workspace, tsconfig: string | undefined) {
  const base = hostLibs();
  const loader = typeScriptLibs();
  if (!base || !loader) {
    const t = await workspace.require(L10n).translator(ID);
    throw new Error(
      t(
        "error.no-libs",
        "TypeScript's libraries are not set up on this host: there is no language service",
      ),
    );
  }
  const libs = await base;
  const service = await typescript();
  // the libraries the options name, else the target's default (`libsOf`), beyond those loaded
  const wanted = service.libsOf(service.compilerOptionsOf(tsconfig)).filter((l) => !libs.has(l));
  if (!wanted.length) return libs;
  const more = await loadLibs(loader, wanted);
  return new Map([...libs, ...more]);
}

/** Who answers: the caller's principal (a member, an agent of one), or the runtime itself. */
const whoOf = (scope: CommandScope) =>
  scope.caller ? JSON.stringify(scope.runtime.principal({ caller: scope.caller })) : "";

/** The service for the file `uri`, as the caller sees its project, and the file's path in it.
 * A file the caller may not read is a 404 (403 for one they see but may not read), naming
 * nothing. `text`: the file as an editor has it, unsaved. */
export async function serviceFor(
  scope: CommandScope,
  uri: string,
  text?: string,
): Promise<{ service: TypeScriptProject; root: string; path: string }> {
  const { workspace, caller } = scope;
  const access = workspace.require(Access);
  if (caller) access.assert(uri, "read", { caller });
  // a file that is not there is refused as a hidden one is: neither tells the other apart
  if (!(await workspace.resource(uri).require(FileContent).exists()))
    throw new AuthError(404, `No ${uri}`);
  const root = await rootOf(scope, uri);
  const path = uri.slice(root.length).replace(/^\/+/, "");
  const snapshot = await snapshotOf(workspace, root);
  const may = caller ? access.of({ caller }) : undefined;
  const visible = new Map<string, string>();
  for (const [p, t] of snapshot.files) if (may?.(`${root}/${p}`) !== "hidden") visible.set(p, t);

  const state = stateOf(workspace);
  const key = `${whoOf(scope)}\n${root}\n${visible.get("tsconfig.json") ?? ""}`;
  let made = state.services.get(key);
  if (!made) {
    made = librariesFor(workspace, visible.get("tsconfig.json")).then(async (libs) =>
      (await typescript()).createTypeScriptProject(libs),
    );
    made.catch(() => state.services.delete(key));
    state.services.set(key, made);
    // the oldest go first
    for (const old of [...state.services.keys()].slice(0, Math.max(0, state.services.size - KEEP)))
      state.services.delete(old);
  } else {
    // most recently used last
    state.services.delete(key);
    state.services.set(key, made);
  }
  const service = await made;
  service.setFiles(visible);
  if (text !== undefined) service.setFile(path, String(text));
  return { service, root, path };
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
