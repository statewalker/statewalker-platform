// What git says about files where they are listed (statewalker/statewalker-root#1075, platform#806),
// for system.files: `FileStatus`, a changed, new or conflicting file's letter and colour, a folder's
// count of those inside it, and what is ignored; `FileMarks`, the branch of a repository's folder and
// how it stands to its remote; `FileActions`, what git can do with them. Only for those who may read
// the project's `.git`, and telling only of the entries they see.
//
// A repository's status takes reading its whole tree, in the queue git's own commands wait in. So
// one answer serves everybody (computed as the runtime, narrowed for each caller) until the
// project's files change, git writes, or it is `MAX_AGE` old: a commit made outside the runtime is
// on no change stream. One reading at a time, with a rest after a long one: whoever asks meanwhile
// gets the answer before it, and is told to ask again once it is there.

import {
  Access,
  type Ctx,
  childUri,
  pathIn,
  provide,
  Settings,
  type Workspace,
} from "@statewalker/core.sdk";
import { Compare } from "@statewalker/fragment.compare/api";
import {
  type AskedBy,
  type FileAction,
  FileActions,
  FileInfoChanged,
  FileMarks,
  FileStatus,
  type FileStatusEntry,
  type Mark,
  ProjectChanges,
  ProjectFiles,
  type Tone,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  Discard,
  ExportBundle,
  type FileState,
  ID,
  Ignore,
  ImportBundle,
  Init,
  OpenChanges,
  Resolve,
  ShowHistory,
  Stage,
  type StatusEntry,
  Sync,
  Unstage,
} from "./api.js";
import { accessOf, GIT_DIR, onRepositoryWritten, projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { FILES } from "./texts.js";
import type { Overview } from "./work.js";

/** How long an answer serves when nothing is heard to have changed (ms). */
export const MAX_AGE = 10_000;
/** How long a question waits for a new answer (ms): when there is none yet (system.files gives a
 * source 5 s), and when an older one can be given. */
const WAIT = { first: 3_000, again: 500 };

/** One repository's status, as last read and as being read. */
interface Known {
  /** Undefined until it is read, and once git wrote. A repository that cannot be read has no
   * overview. */
  answer?: { version: number; at: number; overview: Overview | undefined };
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
  let overview: Overview | undefined;
  try {
    overview = await withRepo({ workspace }, root, "read", (repo) => {
      started = Date.now();
      version = versionOf(workspace, root);
      return repo.run("overview", {});
    });
  } catch (e) {
    version = versionOf(workspace, root);
    console.error(`${ID}: the status of ${root} could not be read:`, e);
  }
  of.ended = Date.now();
  of.took = of.ended - started;
  of.answer = { version, at: of.ended, overview };
  of.next = undefined;
  if (of.owed) tell(workspace, root);
  of.owed = false;
}

/** The repository at `root`, with every changed entry, as far as it is known in time. */
async function overviewOf(workspace: Workspace, root: string): Promise<Overview | undefined> {
  const byRoot = known.get(workspace) ?? new Map<string, Known>();
  known.set(workspace, byRoot);
  const of: Known = byRoot.get(root) ?? { took: 0, ended: 0, owed: false };
  byRoot.set(root, of);
  const fresh = () =>
    of.answer?.version === versionOf(workspace, root) && Date.now() - of.answer.at < MAX_AGE;
  if (fresh()) return of.answer?.overview;
  of.next ??= readStatus(workspace, root, of);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((done) => {
    timer = setTimeout(done, of.answer ? WAIT.again : WAIT.first);
  });
  await Promise.race([of.next, late]);
  clearTimeout(timer);
  // (read before the last change, or still being read)
  if (!fresh()) of.owed = true;
  return of.answer?.overview;
}

/** The repositories the files panels have come across, those the caller may know of. */
export function repositoriesSeen({ workspace, caller }: Ctx) {
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  return [...(known.get(workspace) ?? [])]
    .filter(([root, of]) => of.answer?.overview && access?.(childUri(root, GIT_DIR)) !== "hidden")
    .map(([root]) => root);
}

const above = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** The entry of `path`: its own, or that of the new folder it is in (git tells of a new folder as
 * one entry, "docs/", not of what it holds). */
function entryOf(states: ReadonlyMap<string, StatusEntry>, path: string): StatusEntry | undefined {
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
      // a storage out of reach (another browser's folder) spoils no answer about the others
      found = mount
        .require(ProjectFiles)
        .files.exists(`${at}/${GIT_DIR}/HEAD`)
        .catch(() => false);
      asked.set(uri, found);
    }
    return found;
  };
  return async (uri: string): Promise<string | undefined> => {
    const { mount, path } = workspace.resource(uri);
    // what is inside a `.git` is git's own
    if (path.split("/").includes(GIT_DIR)) return undefined;
    for (let at = path; ; at = above(at)) {
      const root = childUri(mount.root, at);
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
const TONE: Record<Kind, Tone> = { conflict: "conflict", new: "added", changed: "modified" };

/** The letter a list shows, as the known environments do: git's, `U` for a file git does not track
 * and `C` for a conflict. */
const signOf = ({ state, staged, unstaged }: StatusEntry) =>
  state === "conflicting"
    ? "C"
    : state === "untracked"
      ? "U"
      : (staged ?? unstaged ?? (state === "added" ? "A" : "M"));

/** How many entries are in or under each path ("" the project), and of which kinds. */
function countsOf(entries: readonly StatusEntry[]) {
  const counts = new Map<string, Record<Kind | "all", number>>();
  for (const { path, state } of entries)
    for (let at = path.replace(/\/$/, ""); at; ) {
      at = above(at);
      const count = counts.get(at) ?? { all: 0, conflict: 0, new: 0, changed: 0 };
      count.all++;
      count[kindOf(state)]++;
      counts.set(at, count);
    }
  return counts;
}

/** Whether `path` is one of `entries` ("docs/" a folder and all it holds) or in one. */
function covers(entries: ReadonlySet<string>, path: string): boolean {
  if (entries.has(path) || entries.has(`${path}/`)) return true;
  for (let at = above(path); at; at = above(at)) if (entries.has(`${at}/`)) return true;
  return false;
}

/** A repository as one asker sees it. */
interface Seen {
  root: string;
  /** What the commands call the project: a mount's name, or its folder's URI. */
  project: string;
  overview: Overview;
  /** Its changed entries they may be told of. */
  entries: StatusEntry[];
  /** Whether they may write in its `.git`. */
  writes: boolean;
}

/** The repositories the files are in, each with those in it (`at`: the path in it), for whoever
 * may read their `.git`. */
async function seenBy(workspace: Workspace, uris: readonly string[], { caller }: AskedBy) {
  const repositoryOf = repositories(workspace);
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  const byRoot = new Map<string, { uri: string; at: string }[]>();
  await Promise.all(
    uris.map(async (uri) => {
      const root = await repositoryOf(uri);
      if (!root || access?.(`${root}/${GIT_DIR}`) === "hidden") return;
      const at = { uri, at: pathIn(root, uri) ?? "" };
      byRoot.set(root, [...(byRoot.get(root) ?? []), at]);
    }),
  );
  const found = await Promise.all(
    [...byRoot].map(async ([root, files]) => {
      const overview = await overviewOf(workspace, root);
      if (!overview) return [];
      const { tells } = accessOf({ workspace, caller }, projectOf({ workspace }, root));
      const all = overview.status.entries;
      const told = await Promise.all(all.map((e) => tells(e.path)));
      const { mount, path } = workspace.resource(root);
      const mode = access?.(`${root}/${GIT_DIR}`);
      const repository: Seen = {
        root,
        project: path ? root : mount.name,
        overview,
        entries: all.filter((_, i) => told[i]),
        writes: !mode || mode === "write" || mode === "admin",
      };
      return [{ repository, files }];
    }),
  );
  return found.flat();
}

type Say = (key: keyof typeof FILES, args?: Record<string, unknown>) => string;
async function sayIn(workspace: Workspace): Promise<Say> {
  const t = await workspace.require(L10n).translator(ID);
  return (key, args) => t(key, FILES[key], args);
}

/** Whether the files panels show it: `ID/files-<what>`, on by default. */
const shows = async (workspace: Workspace, what: "changes" | "colors" | "branch") =>
  (await workspace.require(Settings).get(`${ID}/files-${what}`)) !== false;

/** A status as the settings want it in a list: in a file's information it is told whole. */
const inLists =
  (changes: boolean, colors: boolean) =>
  ({ tone, ...status }: FileStatusEntry): FileStatusEntry => ({
    ...status,
    ...(tone && colors ? { tone } : {}),
    ...(changes ? {} : { detail: true }),
  });

const fileStatuses = () =>
  provide(FileStatus, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const found = await seenBy(workspace, uris, asked);
        const out: Record<string, FileStatusEntry[]> = {};
        if (!found.length) return out;
        const [say, changes, colors] = await Promise.all([
          sayIn(workspace),
          shows(workspace, "changes"),
          shows(workspace, "colors"),
        ]);
        for (const { repository, files } of found) {
          const { project, entries, overview } = repository;
          const states = new Map(entries.map((e) => [e.path, e]));
          const counts = countsOf(entries);
          const ignored = new Set(overview.status.ignored);
          const run = {
            title: say("files.open"),
            command: ShowHistory.id,
            args: { project, panel: true },
          };
          for (const { uri, at } of files) {
            const entry = entryOf(states, at);
            if (entry) {
              const kind = kindOf(entry.state);
              const staged = entry.staged && !entry.unstaged;
              out[uri] = [
                {
                  severity: kind === "conflict" ? "conflict" : "changed",
                  word: say(`files.${kind}`),
                  text: say(
                    kind !== "conflict" && staged
                      ? kind === "new"
                        ? "files.added.text"
                        : "files.staged.text"
                      : `files.${kind}.text`,
                  ),
                  sign: signOf(entry),
                  tone: TONE[kind],
                  run,
                },
              ];
              continue;
            }
            if (at && covers(ignored, at)) {
              out[uri] = [
                {
                  severity: "ok",
                  word: say("files.ignored"),
                  text: say("files.ignored.text"),
                  tone: "ignored",
                },
              ];
              continue;
            }
            const count = counts.get(at);
            if (!count) continue;
            const { all: n, conflict } = count;
            const kind = conflict ? "conflict" : count.changed ? "changed" : "new";
            out[uri] = [
              {
                severity: conflict ? "conflict" : "changed",
                word: conflict
                  ? say("files.conflicts", { count: conflict })
                  : say("files.changes", { count: n }),
                text: conflict
                  ? say("files.conflicts.text", { count: conflict, all: n })
                  : say("files.changes.text", { count: n }),
                sign: conflict ? `C${conflict}` : String(n),
                tone: TONE[kind],
                run,
              },
            ];
          }
        }
        for (const [uri, statuses] of Object.entries(out))
          out[uri] = statuses.map(inLists(changes, colors));
        return out;
      },
    }),
  });

/** The branch a repository is on and how it stands to its remote, on its folder. */
const fileMarks = () =>
  provide(FileMarks, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const found = await seenBy(workspace, uris, asked);
        const out: Record<string, Mark[]> = {};
        if (!found.length) return out;
        const [say, listed] = await Promise.all([sayIn(workspace), shows(workspace, "branch")]);
        for (const { repository, files } of found)
          for (const { uri, at } of files)
            if (!at)
              out[uri] = [{ ...markOf(repository, say), ...(listed ? {} : { detail: true }) }];
        return out;
      },
    }),
  });

function markOf({ project, overview, entries, writes }: Seen, say: Say): Mark {
  const { status, remotes, last } = overview;
  const { branch, upstream, merging, head } = status;
  const commit = head?.slice(0, 7) ?? "";
  const follows = upstream && !upstream.gone ? upstream : undefined;
  const { ahead = 0, behind = 0 } = follows ?? {};
  const inStep = !!follows && !ahead && !behind;
  const well = inStep && !entries.length && !merging;
  const apart = [ahead ? `↑${ahead}` : "", behind ? `↓${behind}` : ""].filter(Boolean);
  return {
    icon: "git-branch",
    title: branch ? say("mark.title", { branch }) : say("mark.detached", { commit }),
    text: [branch ?? commit, ...apart, ...(well ? ["✓"] : [])].join(" "),
    ...(well ? { ok: true } : {}),
    lines: [
      {
        title: say("mark.branch"),
        value: merging ? say("mark.merging", { branch: merging }) : (branch ?? commit),
      },
      {
        title: say("mark.remote"),
        value: follows
          ? inStep
            ? say("mark.synchronized", { remote: follows.name })
            : say("mark.apart", { ahead, behind, remote: follows.name })
          : say(remotes.length ? "mark.unpublished" : "mark.local"),
      },
      {
        title: say("mark.changes"),
        value: entries.length
          ? say("files.changes.text", { count: entries.length })
          : say("mark.clean"),
      },
      ...(last
        ? [
            { title: say("mark.last"), value: last.message.split("\n")[0] ?? "" },
            { title: say("mark.at"), time: last.at },
          ]
        : [{ title: say("mark.last"), value: say("mark.none") }]),
    ],
    actions: [
      { title: say("action.show"), command: ShowHistory.id, args: { project, panel: true } },
      ...(writes && branch && head && remotes.length
        ? [
            {
              title: say(follows ? "action.sync" : "action.publish"),
              command: Sync.id,
              args: { project },
            },
          ]
        : []),
    ],
  };
}

const isBundle = (path: string) => /\.bundle$/i.test(path);
/** A bundle, wherever it lies, is imported into the folder its person names. */
const importing = (say: Say, file: string): FileAction => ({
  title: say("action.import"),
  icon: "file-input",
  group: "versions",
  command: ImportBundle.id,
  args: { file, ask: true },
});

/** What git can do with the files of one repository, under one entry of the context menu; and, on
 * a folder in none, to make one of it. */
const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, asked) {
        const say = await sayIn(workspace);
        const access = asked.caller ? workspace.require(Access).of(asked) : undefined;
        const mayWrite = (uri: string) => {
          const mode = access?.(uri);
          return !access || mode === "write" || mode === "admin";
        };
        const [first] = uris;
        const found = await seenBy(workspace, uris, asked);
        const [{ repository, files } = { repository: undefined, files: [] }] = found;
        if (!repository) {
          if (!first || uris.length > 1 || !mayWrite(first)) return [];
          if (await repositories(workspace)(first)) return []; // one they may not see
          const { mount, path } = workspace.resource(first);
          const at = path ? await mount.require(ProjectFiles).files.stats(`/${path}`) : undefined;
          if (at?.kind === "file" && isBundle(path)) return [importing(say, first)];
          if (path && at?.kind !== "directory") return [];
          return [
            {
              title: say("action.init"),
              icon: "git-branch",
              group: "versions",
              command: Init.id,
              args: { project: path ? first : mount.name },
            },
            {
              title: say("action.import"),
              icon: "file-input",
              group: "versions",
              command: ImportBundle.id,
              args: { project: path ? first : mount.name, ask: true },
            },
          ];
        }
        // of several repositories at once, nothing
        if (files.length !== uris.length) return [];
        const { project, entries, overview, writes } = repository;
        const states = new Map(entries.map((e) => [e.path, e]));
        const submenu = { title: say("action.menu"), icon: "git-branch" };
        const out: FileAction[] = [];
        const add = (
          key: keyof typeof FILES,
          icon: string,
          command: { id: string },
          args: Record<string, unknown> = {},
          more: Partial<FileAction> = {},
        ) =>
          out.push({
            title: say(key),
            icon,
            command: command.id,
            args: { project, ...args },
            group: "versions",
            submenu,
            ...more,
          });
        const paths = files.map((f) => f.at);
        const [path = ""] = paths;
        const alone = paths.length === 1;
        const its = alone ? entryOf(states, path) : undefined;
        const inside = entries.filter((e) => paths.some((p) => within(e.path, p)));
        // (one in a new folder, which git tells of whole)
        const inNew = paths.some((p) => entryOf(states, p) && !inside.length);
        const conflicts = inside.filter((e) => e.state === "conflicting").map((e) => e.path);
        const all = paths.map((p) => p || ".");
        if (its && !its.path.endsWith("/") && its.state !== "untracked" && its.state !== "added")
          if (workspace.registry.command(Compare.id))
            add("action.changes", "file-diff", OpenChanges, { path });
        if (writes && uris.every(mayWrite)) {
          if (conflicts.length) {
            add("action.ours", "check", Resolve, { paths: conflicts, side: "ours" });
            add("action.theirs", "check", Resolve, { paths: conflicts, side: "theirs" });
            add("action.resolved", "check", Stage, { paths: conflicts, ask: true });
          } else {
            if (inNew || inside.some((e) => e.unstaged))
              add("action.stage", "plus", Stage, { paths: all });
            if (inside.some((e) => e.staged))
              add("action.unstage", "minus", Unstage, { paths: all });
          }
          if (inNew || inside.some((e) => e.unstaged && e.state !== "conflicting"))
            add(
              "action.discard",
              "undo-2",
              Discard,
              { paths: inside.length ? inside.map((e) => e.path) : all },
              { destructive: true },
            );
          if (paths.every((p) => (p && states.get(p)?.state !== undefined) || states.has(`${p}/`)))
            if (inside.every((e) => e.state === "untracked"))
              add("action.ignore", "eye-off", Ignore, { paths });
        }
        if (alone && overview.last && its?.state !== "untracked" && its?.state !== "added")
          add("action.history", "history", ShowHistory, { path, panel: true });
        if (alone && first && isBundle(path)) out.push(importing(say, first));
        if (alone && !path) {
          if (overview.last) add("action.export", "save", ExportBundle, { ask: true });
          if (writes) add("action.import", "file-input", ImportBundle, { ask: true });
          const { branch, head, upstream } = overview.status;
          if (writes && branch && head && overview.remotes.length)
            add(upstream && !upstream.gone ? "action.sync" : "action.publish", "refresh-cw", Sync);
        }
        add("action.show", "git-branch", ShowHistory, { panel: true });
        return out;
      },
    }),
  });

/** Whether git's entry `path` ("docs/" a new folder) is at `at` or in it. */
const within = (path: string, at: string) =>
  !at || path === at || path === `${at}/` || path.startsWith(`${at}/`);

export const fileStatus = () => [fileStatuses(), fileMarks(), fileActions()];
