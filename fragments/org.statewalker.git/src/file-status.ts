// What git says about files where they are listed (statewalker/statewalker-root#1075): a source of
// system.files' `FileStatus`. A changed, new or conflicting file has a status; a folder has the
// worst of those inside it, with their count. Only for those who may read the project's `.git`,
// and counting only the entries they see.
//
// A repository's status takes reading its whole tree, in the queue git's own commands wait in. So
// one answer serves everybody (computed as the runtime, narrowed for each caller) until the
// project's files change, git writes, or it is `MAX_AGE` old: a commit made outside the runtime is
// on no change stream. One reading at a time, with a rest after a long one: whoever asks meanwhile
// gets the answer before it, and is told to ask again once it is there.

import { Access, provide, type Workspace } from "@statewalker/core.sdk";
import {
  FileInfoChanged,
  FileStatus,
  type FileStatusEntry,
  ProjectChanges,
  ProjectFiles,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { type FileState, ID, ShowHistory, type StatusEntry } from "./api.js";
import { accessOf, GIT_DIR, onRepositoryWritten, projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { FILES } from "./texts.js";

/** How long an answer serves when nothing is heard to have changed (ms). */
export const MAX_AGE = 10_000;
/** How long a question waits for a new answer (ms): when there is none yet (system.files gives a
 * source 5 s), and when an older one can be given. */
const WAIT = { first: 3_000, again: 500 };

/** One repository's status, as last read and as being read. */
interface Known {
  /** Undefined until it is read, and once git wrote. A repository that cannot be read has no
   * entries. */
  answer?: { version: number; at: number; entries: StatusEntry[] };
  /** The next answer, while it is waited for or read. */
  next?: Promise<void>;
  /** How long the last reading took, and when it ended (ms). */
  took: number;
  ended: number;
  /** Somebody was given an older answer, or none: they are told when the next one is there. */
  owed: boolean;
}
const known = new WeakMap<Workspace, Map<string, Known>>();

const tell = (workspace: Workspace, root: string) =>
  workspace.publish(FileInfoChanged, { uris: [root] });

onRepositoryWritten((workspace, root) => {
  const of = known.get(workspace)?.get(root);
  if (of) {
    of.answer = undefined;
    of.took = 0;
  }
  tell(workspace, root);
});

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const versionOf = (workspace: Workspace, root: string) =>
  workspace.registry.has(ProjectChanges.id) ? workspace.require(ProjectChanges).version(root) : 0;

/** Reads the status of the repository at `root`, once it rested as long as the last reading
 * took: git's commands get their turn, however often the files change. */
async function readStatus(workspace: Workspace, root: string, of: Known) {
  const rest = of.ended + Math.min(of.took, MAX_AGE) - Date.now();
  if (rest > 0) await sleep(rest);
  let started = Date.now();
  let version = 0;
  let entries: StatusEntry[] = [];
  try {
    const status = await withRepo({ workspace }, root, "read", (repo) => {
      started = Date.now();
      version = versionOf(workspace, root);
      return repo.run("status", {});
    });
    entries = status.entries;
  } catch (e) {
    version = versionOf(workspace, root);
    console.error(`${ID}: the status of ${root} could not be read:`, e);
  }
  of.ended = Date.now();
  of.took = of.ended - started;
  of.answer = { version, at: of.ended, entries };
  of.next = undefined;
  if (of.owed) tell(workspace, root);
  of.owed = false;
}

/** The changed entries of the repository at `root`, every one of them, as far as they are known
 * in time. */
async function entriesOf(workspace: Workspace, root: string): Promise<StatusEntry[]> {
  const byRoot = known.get(workspace) ?? new Map<string, Known>();
  known.set(workspace, byRoot);
  const of: Known = byRoot.get(root) ?? { took: 0, ended: 0, owed: false };
  byRoot.set(root, of);
  const fresh = () =>
    of.answer?.version === versionOf(workspace, root) && Date.now() - of.answer.at < MAX_AGE;
  if (fresh()) return of.answer?.entries ?? [];
  of.next ??= readStatus(workspace, root, of);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((done) => {
    timer = setTimeout(done, of.answer ? WAIT.again : WAIT.first);
  });
  await Promise.race([of.next, late]);
  clearTimeout(timer);
  // (read before the last change, or still being read)
  if (!fresh()) of.owed = true;
  return of.answer?.entries ?? [];
}

const above = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** The state of `path`: its own, or that of the new folder it is in (git tells of a new folder as
 * one entry, "docs/", not of what it holds). */
function stateOf(states: ReadonlyMap<string, FileState>, path: string): FileState | undefined {
  const own = states.get(path) ?? states.get(`${path}/`);
  if (own) return own;
  for (let at = above(path); at; at = above(at)) {
    const state = states.get(`${at}/`);
    if (state) return state;
  }
  return undefined;
}

/** The nearest folder at or above `uri` that is a repository, per lookup of one question. */
export function repositories(workspace: Workspace) {
  const asked = new Map<string, Promise<boolean>>();
  const isRepository = (uri: string) => {
    let found = asked.get(uri);
    if (!found) {
      const { mount, path } = workspace.resource(uri);
      const at = path ? `/${path}` : "";
      found = mount.require(ProjectFiles).files.exists(`${at}/${GIT_DIR}/HEAD`);
      asked.set(uri, found);
    }
    return found;
  };
  return async (uri: string): Promise<string | undefined> => {
    const { mount, path } = workspace.resource(uri);
    // what is inside a `.git` is git's own
    if (path.split("/").includes(GIT_DIR)) return undefined;
    for (let at = path; ; at = above(at)) {
      const root = at ? `${mount.root}/${at}` : mount.root;
      if (await isRepository(root)) return root;
      if (!at) return undefined;
    }
  };
}

type Kind = "conflict" | "new" | "changed";
const kindOf = (state: FileState): Kind =>
  state === "conflicting"
    ? "conflict"
    : state === "added" || state === "untracked"
      ? "new"
      : "changed";

/** How many entries are in or under each path ("" the project), and how many conflict. */
function countsOf(entries: readonly StatusEntry[]) {
  const counts = new Map<string, { all: number; conflicts: number }>();
  for (const { path, state } of entries)
    for (let at = path.replace(/\/$/, ""); at; ) {
      at = above(at);
      const count = counts.get(at) ?? { all: 0, conflicts: 0 };
      count.all++;
      if (state === "conflicting") count.conflicts++;
      counts.set(at, count);
    }
  return counts;
}

export const fileStatus = () =>
  provide(FileStatus, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, { caller }) {
        const repositoryOf = repositories(workspace);
        const access = caller ? workspace.require(Access).of({ caller }) : undefined;
        const byRoot = new Map<string, string[]>();
        await Promise.all(
          uris.map(async (uri) => {
            const root = await repositoryOf(uri);
            if (!root || access?.(`${root}/${GIT_DIR}`) === "hidden") return;
            byRoot.set(root, [...(byRoot.get(root) ?? []), uri]);
          }),
        );
        const out: Record<string, FileStatusEntry[]> = {};
        if (!byRoot.size) return out;
        const t = await workspace.require(L10n).translator(ID);
        const text = (key: keyof typeof FILES, args?: Record<string, string>) =>
          t(key, FILES[key], args);
        await Promise.all(
          [...byRoot].map(async ([root, asked]) => {
            const all = await entriesOf(workspace, root);
            const { tells } = accessOf({ workspace, caller }, projectOf({ workspace }, root));
            const told = await Promise.all(all.map((e) => tells(e.path)));
            const entries = all.filter((_, i) => told[i]);
            if (!entries.length) return;
            const states = new Map(entries.map((e) => [e.path, e.state]));
            const counts = countsOf(entries);
            const { mount, path } = workspace.resource(root);
            const run = {
              title: text("files.open"),
              command: ShowHistory.id,
              args: { project: path ? root : mount.name },
            };
            for (const uri of asked) {
              const at = uri.slice(root.length + 1);
              const state = stateOf(states, at);
              if (state) {
                const kind = kindOf(state);
                out[uri] = [
                  {
                    severity: kind === "conflict" ? "conflict" : "changed",
                    word: text(`files.${kind}`),
                    text: text(`files.${kind}.text`),
                    run,
                  },
                ];
                continue;
              }
              const count = counts.get(at);
              if (!count) continue;
              const { all: n, conflicts } = count;
              out[uri] = [
                {
                  severity: conflicts ? "conflict" : "changed",
                  word: conflicts
                    ? text("files.conflicts", { count: String(conflicts) })
                    : text("files.changes", { count: String(n) }),
                  text: conflicts
                    ? text("files.conflicts.text", { count: String(conflicts), all: String(n) })
                    : text("files.changes.text", { count: String(n) }),
                  run,
                },
              ];
            }
          }),
        );
        return out;
      },
    }),
  });
