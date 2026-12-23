// What git says about files where they are listed (statewalker/statewalker-root#1075): a source of
// system.files' `FileStatus`. A changed, new or conflicting file has a status; a folder has the
// worst of those inside it, with their count. Only for those who may read the project's `.git`,
// and counting only the entries they see.
//
// A repository's status takes reading its whole tree, so one answer serves everybody (computed as
// the runtime, narrowed for each caller) until the project's files change, git writes, or it is
// `MAX_AGE` old: a commit made outside the runtime is on no change stream.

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
import { statusOf } from "./commands.js";
import { accessOf, GIT_DIR, onRepositoryWritten, projectOf, withRepo } from "./repo.js";
import { FILES } from "./texts.js";

/** How long an answer serves when nothing is heard to have changed (ms). */
export const MAX_AGE = 10_000;
/** An answer that took longer may have come too late for whoever asked: they are told to ask
 * again (system.files waits 5 s). */
const LATE = 4_000;

interface Known {
  version: number;
  /** When it was answered; undefined while it is being computed. */
  at?: number;
  entries: Promise<StatusEntry[]>;
}
const known = new WeakMap<Workspace, Map<string, Known>>();

const tell = (workspace: Workspace, root: string) =>
  workspace.publish(FileInfoChanged, { uris: [root] });

onRepositoryWritten((workspace, root) => {
  known.get(workspace)?.delete(root);
  tell(workspace, root);
});

/** The changed entries of the repository at `root`, every one of them. */
function entriesOf(workspace: Workspace, root: string): Promise<StatusEntry[]> {
  const byRoot = known.get(workspace) ?? new Map<string, Known>();
  known.set(workspace, byRoot);
  const version = workspace.registry.has(ProjectChanges.id)
    ? workspace.require(ProjectChanges).version(root)
    : 0;
  const hit = byRoot.get(root);
  if (hit?.version === version && (hit.at === undefined || Date.now() - hit.at < MAX_AGE))
    return hit.entries;
  const started = Date.now();
  const entries = withRepo({ workspace }, root, "read", statusOf).then((s) => s.entries);
  const mine: Known = { version, entries };
  byRoot.set(root, mine);
  entries.then(
    () => {
      mine.at = Date.now();
      if (mine.at - started > LATE && byRoot.get(root) === mine) tell(workspace, root);
    },
    () => {
      if (byRoot.get(root) === mine) byRoot.delete(root);
    },
  );
  return entries;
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
function repositories(workspace: Workspace) {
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
            const { visible } = accessOf({ workspace, caller }, projectOf({ workspace }, root));
            const entries = caller ? all.filter((e) => visible(e.path)) : all;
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
