// The draft of a conversation (statewalker/statewalker-root#1243): under Review, what its agent writes,
// moves or removes with its own tools and in the shell stays here, over the files as they are. The
// agent reads it back; nobody else sees it, until its member accepts it (review.ts). The server
// part keeps it, so it survives the runtime's sleep.

import { Access, type CommandScope, childUri, pathIn, type Workspace } from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { ProjectFiles } from "@statewalker/system.files/api";
import {
  comparePaths,
  dirname,
  type FileInfo,
  type FileStats,
  type FilesApi,
  type ListOptions,
  mergeInPathOrder,
  normalizePath,
  type ReadOptions,
  tryReadFile,
} from "@statewalker/webrun-files";
import {
  AGENT,
  type DraftEntry,
  Drafts,
  MAX_DRAFT,
  MAX_DRAFT_ENTRIES,
  MAX_DRAFT_FILE,
  type WaitingFile,
} from "./api.js";

/** What a draft works with. */
export interface DraftOptions {
  /** The files as they are, as the agent may reach them. */
  base: FilesApi;
  /** Where the entries are kept, for one member and one conversation. */
  kept: {
    entries(): Promise<DraftEntry[]>;
    content(path: string): Promise<Uint8Array | null>;
    put(entry: Omit<DraftEntry, "thread">, content?: Uint8Array): Promise<boolean>;
    drop(paths: string[]): Promise<void>;
  };
  /** Whether a path is drafted: others (the agent's scratch folder) are written as they are. */
  covers(path: string): boolean;
  /** Whether the agent may see a path. */
  visible(path: string): boolean;
  /** Throws where the agent may not write. */
  assertWrite(path: string): void;
  /** The files its turn is held to. */
  within: string[][];
}

/** The error of a file system: its code leads the message. */
const refused = (code: string, message: string) =>
  Object.assign(new Error(`${code}: ${message}`), { code });

/** Which version of a file this is: by its bytes, or by its size and time where it is large. */
export async function versionAt(files: FilesApi, path: string): Promise<string> {
  const stats = await files.stats(path);
  if (!stats) return "";
  if (stats.kind === "directory") return "folder";
  if (stats.size > MAX_DRAFT_FILE) return `${stats.size}:${stats.lastModified}`;
  const bytes = await tryReadFile(files, path);
  return bytes ? versionOf(bytes) : "";
}
export async function versionOf(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

const under = (path: string, folder: string) =>
  folder === "/" ? path !== "/" : path.startsWith(`${folder}/`);

/** The files as the agent of a conversation has them: its draft over what there is. */
export class DraftFiles implements FilesApi {
  readonly #o: DraftOptions;
  constructor(options: DraftOptions) {
    this.#o = options;
  }

  /** The entries the agent sees, by their paths. */
  async #entries(): Promise<Map<string, DraftEntry>> {
    const all = await this.#o.kept.entries();
    return new Map(
      all
        .filter(({ state, path }) => state === "waiting" && this.#o.visible(path))
        .map((e) => [e.path, e]),
    );
  }

  /** What is at a path, by the draft alone: undefined where the draft says nothing. */
  #said(entries: Map<string, DraftEntry>, path: string): FileStats | "gone" | undefined {
    const entry = entries.get(path);
    if (entry?.kind === "file") return { kind: "file", size: entry.size, lastModified: entry.at };
    if (entry?.kind === "folder") return { kind: "directory" };
    // a folder is there as long as something is in it
    for (const e of entries.values())
      if (e.kind !== "gone" && under(e.path, path)) return { kind: "directory" };
    return entry && "gone";
  }

  async stats(path: string): Promise<FileStats | undefined> {
    const at = normalizePath(path);
    const said = this.#said(await this.#entries(), at);
    return said === "gone" ? undefined : (said ?? this.#o.base.stats(at));
  }

  async exists(path: string): Promise<boolean> {
    return (await this.stats(path)) !== undefined;
  }

  async *read(path: string, options?: ReadOptions): AsyncIterable<Uint8Array> {
    const at = normalizePath(path);
    const entry = (await this.#entries()).get(at);
    if (!entry) return yield* this.#o.base.read(at, options);
    if (entry.kind !== "file") return;
    const bytes = await this.#o.kept.content(at);
    const start = options?.start ?? 0;
    const end = options?.length === undefined ? undefined : start + options.length;
    const part = bytes?.subarray(start, end);
    if (part?.length) yield part;
  }

  async *list(path: string, options: ListOptions = {}): AsyncIterable<FileInfo> {
    const at = normalizePath(path);
    const entries = await this.#entries();
    const added = new Map<string, FileInfo>();
    for (const e of entries.values()) {
      if (e.kind === "gone" || !under(e.path, at)) continue;
      const names = e.path.slice(at === "/" ? 1 : at.length + 1).split("/");
      for (let i = 1; i <= names.length; i++) {
        if (i > 1 && !options.recursive) break;
        const there = `${at === "/" ? "" : at}/${names.slice(0, i).join("/")}`;
        const name = names[i - 1] as string;
        const file = i === names.length && e.kind === "file";
        added.set(there, {
          name,
          path: there,
          ...(file ? { kind: "file", size: e.size, lastModified: e.at } : { kind: "directory" }),
        });
      }
    }
    const { base } = this.#o;
    const kept = async function* () {
      for await (const info of base.list(at, options))
        if (entries.get(info.path)?.kind !== "gone") yield info;
    };
    const { after } = options;
    const extra = async function* () {
      yield* [...added.values()]
        .filter(({ path }) => after === undefined || comparePaths(path, after) > 0)
        .sort((a, b) => comparePaths(a.path, b.path));
    };
    yield* mergeInPathOrder([extra(), kept()]);
  }

  async write(
    path: string,
    content: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  ): Promise<void> {
    const at = normalizePath(path);
    if (!this.#o.covers(at)) return this.#o.base.write(at, content);
    this.#o.assertWrite(at);
    const there = await this.stats(at);
    if (there?.kind === "directory") throw refused("EISDIR", `${at} is a folder`);
    if ((await this.stats(dirname(at)))?.kind === "file")
      throw refused("ENOTDIR", `${dirname(at)} is a file`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for await (const part of content) {
      size += part.length;
      if (size > MAX_DRAFT_FILE)
        throw refused(
          "EFBIG",
          `${at} is too large to wait for the person's review: at most ${MAX_DRAFT_FILE / 1_000_000} MB a file. Nothing was written. Tell them that a file this large can only be written when their policy for writes is Ask or Allow.`,
        );
      parts.push(new Uint8Array(part));
    }
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    const known = (await this.#entries()).get(at);
    const base = known?.base ?? (await versionAt(this.#o.base, at));
    // as it was again: nothing waits
    if (base && base === (await versionOf(bytes))) {
      if (known) await this.#o.kept.drop([at]);
      return this.#opened(at);
    }
    await this.#put({ path: at, kind: "file", size, base }, bytes);
    await this.#opened(at);
  }

  async mkdir(path: string): Promise<void> {
    const at = normalizePath(path);
    if (!this.#o.covers(at)) return this.#o.base.mkdir(at);
    const there = await this.stats(at);
    if (there?.kind === "directory") return;
    if (there) throw refused("EEXIST", `${at} is a file`);
    this.#o.assertWrite(at);
    const known = (await this.#entries()).get(at);
    // a folder that was removed is there again, empty
    if (known?.kind === "gone" && known.base === "folder") await this.#o.kept.drop([at]);
    else await this.#put({ path: at, kind: "folder", size: 0, base: known?.base ?? "" });
    await this.#opened(at);
  }

  async remove(path: string): Promise<boolean> {
    const at = normalizePath(path);
    if (!this.#o.covers(at)) return this.#o.base.remove(at);
    const there = await this.stats(at);
    if (!there) return false;
    this.#o.assertWrite(at);
    const all = [at];
    if (there.kind === "directory")
      for await (const { path: inside } of this.list(at, { recursive: true })) {
        this.#o.assertWrite(inside);
        all.push(inside);
      }
    const parent = dirname(at);
    for (const one of all) {
      const known = (await this.#entries()).get(one);
      const base = known?.base ?? (await versionAt(this.#o.base, one));
      if (base) await this.#put({ path: one, kind: "gone", size: 0, base });
      else if (known) await this.#o.kept.drop([one]);
    }
    // the folder it was in stays, also when the draft made it
    if (this.#o.covers(parent) && !(await this.exists(parent)))
      await this.#put({ path: parent, kind: "folder", size: 0, base: "" });
    return true;
  }

  async copy(source: string, target: string): Promise<boolean> {
    const [from, to] = [normalizePath(source), normalizePath(target)];
    const there = await this.stats(from);
    if (!there) return false;
    if (from === to) return true;
    if (there.kind === "file") {
      await this.write(to, this.read(from));
      return true;
    }
    if (under(to, from)) throw refused("EINVAL", `${to} is inside ${from}`);
    await this.mkdir(to);
    const inside: FileInfo[] = [];
    for await (const info of this.list(from, { recursive: true })) inside.push(info);
    for (const { path, kind } of inside) {
      const at = to + path.slice(from.length);
      if (kind === "directory") await this.mkdir(at);
      else await this.write(at, this.read(path));
    }
    return true;
  }

  async move(source: string, target: string): Promise<boolean> {
    const from = normalizePath(source);
    if (from === normalizePath(target)) return this.exists(from);
    // before anything is copied
    if (this.#o.covers(from) && (await this.exists(from))) this.#o.assertWrite(from);
    return (await this.copy(from, target)) && this.remove(from);
  }

  async #put(
    entry: Pick<DraftEntry, "path" | "kind" | "size" | "base">,
    content?: Uint8Array,
  ): Promise<void> {
    const { within } = this.#o;
    const kept = await this.#o.kept.put(
      { ...entry, at: Date.now(), state: "waiting", within },
      content,
    );
    if (!kept)
      throw refused(
        "ENOSPC",
        `the files that wait for the person's review are too many already: at most ${MAX_DRAFT / 1_000_000} MB and ${MAX_DRAFT_ENTRIES} files in a conversation. ${entry.path} was not changed. Stop, and ask them to review those first.`,
      );
  }

  /** Something is at `path` again: the folders above it are no longer gone, nor kept as empty. */
  async #opened(path: string): Promise<void> {
    const entries = await this.#entries();
    const above: string[] = [];
    for (let at = dirname(path); at !== "/"; at = dirname(at)) {
      const entry = entries.get(at);
      // (a file that was removed stays so: a folder took its place)
      if (entry && (entry.kind === "folder" || entry.base === "folder")) above.push(at);
    }
    if (above.length) await this.#o.kept.drop(above);
  }
}

/** The mount of an agent's path (`/<mount>/…`), and the path as an address. */
function placeOf(workspace: Workspace, path: string): { root: string; uri: string } | undefined {
  const [, name = "", ...rest] = path.split("/");
  const root = workspace.mounts().find((m) => m.name === name)?.root;
  return root === undefined ? undefined : { root, uri: childUri(root, rest.join("/")) };
}

/** An entry's address; undefined when its storage is gone. */
export const addressOf = (workspace: Workspace, { path }: DraftEntry): string | undefined =>
  placeOf(workspace, path)?.uri;

/** What `scope`'s member keeps for `thread`. */
const keptOf = (scope: CommandScope, user: string, thread: string): DraftOptions["kept"] => {
  const drafts = scope.workspace.requireFor(Drafts, scope.caller);
  return {
    entries: () => drafts.entries(user, thread),
    content: (path) => drafts.content(user, thread, path),
    put: (entry, content) => drafts.put(user, { ...entry, thread }, content),
    drop: (paths) => drafts.undraft(user, thread, paths),
  };
};

/** The files of a turn under Review in the conversation `thread`: `base`, those its agent reaches,
 * with what it writes kept in the draft. `scope` is the agent's. */
export function draftFiles(
  scope: CommandScope,
  user: string,
  thread: string,
  base: FilesApi,
): FilesApi {
  const { workspace, caller } = scope;
  const access = workspace.require(Access);
  const by = caller ? { caller } : {};
  const { agent = "" } = (caller && scope.runtime.principal({ caller })) || {};
  return new DraftFiles({
    base,
    kept: keptOf(scope, user, thread),
    covers: (path) => placeOf(workspace, path) !== undefined,
    visible: (path) => {
      const at = placeOf(workspace, path);
      return !!at && access.of(by)(at.uri) !== "hidden";
    },
    assertWrite: (path) => {
      const at = placeOf(workspace, path);
      if (at) access.assert(at.uri, "write", by);
    },
    within: agentOf(agent).within.map((files) => [...files]),
  });
}

/** The files among `entries` that wait, as their member is shown them. A folder is named only when
 * nothing in it is. */
export function waitingFiles(workspace: Workspace, entries: readonly DraftEntry[]): WaitingFile[] {
  const waiting = entries.filter(({ state }) => state === "waiting");
  return waiting.flatMap((e) => {
    const uri = placeOf(workspace, e.path)?.uri;
    const folder = e.kind === "folder" || e.base === "folder";
    if (!uri || (folder && waiting.some((o) => under(o.path, e.path)))) return [];
    return [
      {
        thread: e.thread,
        uri,
        change: e.kind === "gone" ? "deleted" : e.base ? "changed" : "new",
        at: e.at,
        ...(folder ? { folder: true as const } : {}),
        ...(e.failed ? { failed: e.failed } : {}),
      },
    ];
  });
}

/** The entries of a conversation's draft that `uris` name, and the folders that go with them: one that
 * is removed once all that waits in it is accepted too. */
export function chosenEntries(
  workspace: Workspace,
  entries: readonly DraftEntry[],
  uris: readonly string[],
): DraftEntry[] {
  const waiting = entries.filter(({ state }) => state === "waiting");
  const named = new Set(
    waiting.filter((e) => uris.includes(placeOf(workspace, e.path)?.uri ?? "")).map((e) => e.path),
  );
  return waiting.filter(
    (e) =>
      named.has(e.path) ||
      (e.base === "folder" &&
        waiting.every((o) => !under(o.path, e.path) || named.has(o.path) || o.base === "folder") &&
        waiting.some((o) => under(o.path, e.path) && named.has(o.path))),
  );
}

/** Accepted files, written where they belong. */
export interface DraftWrites {
  /** Those somebody changed since the agent did, by their addresses. */
  since(): Promise<string[]>;
  /** Writes them all, as the agent that made them: those that failed, with why. */
  write(): Promise<{ entry: DraftEntry; failed?: string }[]>;
}
export function draftWrites(
  scope: CommandScope,
  user: string,
  thread: string,
  entries: readonly DraftEntry[],
): DraftWrites {
  const { workspace, caller } = scope;
  const kept = keptOf(scope, user, thread);
  /** The storage of an entry, as its agent reaches it now. */
  const reached = (entry: DraftEntry) => {
    const place = placeOf(workspace, entry.path);
    const mount = workspace.mounts().find((m) => m.root === place?.root);
    if (!place || !mount) throw new Error(`${entry.path}: its storage is no longer here`);
    const held = caller && entry.within.reduce((token, files) => withinFiles(token, files), caller);
    const files = mount.require(ProjectFiles);
    return {
      uri: place.uri,
      path: `/${pathIn(place.root, place.uri) ?? ""}`,
      files: held ? files.as(asAgent(held, AGENT)) : files.files,
    };
  };
  const write = async (entry: DraftEntry) => {
    const { files, path } = reached(entry);
    if (entry.kind === "folder") return files.mkdir(path);
    if (entry.kind === "file") {
      const content = await kept.content(entry.path);
      if (!content) throw new Error(`${entry.path}: its text is no longer here`);
      return files.write(path, [content]);
    }
    // a folder only when nothing is in it any more
    if (entry.base === "folder") for await (const _ of files.list(path)) return;
    await files.remove(path);
  };
  const one = async (entry: DraftEntry) => {
    await write(entry);
    // open views and editors show it
    workspace.changed(reached(entry).uri);
  };
  // what is removed first, the deepest before what it is in; then the rest, folders before files in them
  const order = (e: DraftEntry) => (e.kind === "gone" ? 0 : 1);
  const sorted = [...entries].sort(
    (a, b) => order(a) - order(b) || (order(a) ? 1 : -1) * comparePaths(a.path, b.path),
  );
  return {
    async since() {
      const changed: string[] = [];
      for (const entry of sorted) {
        if (entry.base === "folder") continue;
        const { files, path, uri } = reached(entry);
        const now = await versionAt(files, path);
        if (now === entry.base) continue;
        // changed to the same, or removed already
        if (entry.kind === "gone" ? !now : entry.kind === "folder" && now === "folder") continue;
        const content = entry.kind === "file" && now && (await kept.content(entry.path));
        if (content && (await versionOf(content)) === now) continue;
        changed.push(uri);
      }
      return changed;
    },
    async write() {
      const written: { entry: DraftEntry; failed?: string }[] = [];
      for (const entry of sorted)
        written.push(
          await one(entry).then(
            () => ({ entry }),
            (e: unknown) => ({ entry, failed: String((e as Error)?.message ?? e) }),
          ),
        );
      return written;
    },
  };
}
