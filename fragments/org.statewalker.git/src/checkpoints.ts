// Checkpoints (statewalker/statewalker-root#858) in the runtime half: who may take, read and
// restore them, and one taken of every project before an agent runs. The server part keeps them
// (./checkpoint-work.ts), over the project's files this half lends it.

import {
  Access,
  type ArgsOf,
  type CommandScope,
  childUri,
  command,
  fail,
  pathIn,
  provide,
  type Workspace,
  type Writer,
} from "@statewalker/core.sdk";
import { AuthError, agentOf } from "@statewalker/core.sdk/access";
import {
  type AgentRunHook,
  AgentRunHooks,
  MAX_RUN_FILES,
  UndoRun,
} from "@statewalker/fragment.assistant/api";
import { Compare, type Side } from "@statewalker/fragment.compare/api";
import { ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CHECKPOINTS,
  ID as GIT,
  ListCheckpoints,
  RestoreCheckpoint,
  TakeCheckpoint,
} from "./api.js";
import type { Input, Operation } from "./halves.js";
import {
  accessOf,
  type GitProject,
  projectNamed,
  projectOf,
  serial,
  withProjectTree,
} from "./project.js";
import { gitOf, type Lending, perform } from "./repositories.js";
import { TEXTS } from "./texts.js";

/** An operation on `project`'s checkpoints, once the project's earlier ones have settled. */
const checkpointed = <O extends Operation>(
  project: GitProject,
  operation: O,
  input: Input<O>,
  lending?: Lending,
) => serial(project.workspace, project.root, () => perform(project, operation, input, lending));

/** The project, its checkpoints the caller's to `need`: decided at `<project>/<CHECKPOINTS>`. */
async function checkpointsOf(
  scope: CommandScope,
  name: string,
  need: "read" | "write",
): Promise<GitProject> {
  const project = projectOf(scope, await projectNamed(scope, name));
  accessOf(scope, project).assert(CHECKPOINTS, need);
  return project;
}

/** What a run changed, between the checkpoints before and after it: of each project (a mount's
 * name), the one its undo goes back `to` and the one it goes back `from`; `others`: the paths that
 * somebody else wrote meanwhile, not the run's, and `shared`: those that both wrote, or that another
 * run may have. */
interface Marked {
  projects: { name: string; to: string; from: string; others?: string[]; shared?: string[] }[];
  /** They are an undo's: undoing it makes the changes again. */
  undone: boolean;
}
const markOf = ({ projects, undone }: Marked) =>
  JSON.stringify([
    undone ? 1 : 0,
    ...projects.map(({ name, to, from, others = [], shared = [] }) =>
      others.length || shared.length ? [name, to, from, others, shared] : [name, to, from],
    ),
  ]);
/** What a mark says, none for a text that is no mark. */
function readMark(mark: string): Marked | undefined {
  try {
    const [undone, ...projects] = JSON.parse(mark) as [number, ...unknown[][]];
    const text = (v: unknown): v is string => typeof v === "string" && v !== "";
    const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
    const read = projects.flatMap(([name, to, from, others = [], shared = []]) =>
      text(name) && text(to) && text(from) && texts(others) && texts(shared)
        ? [{ name, to, from, others, shared }]
        : [],
    );
    if (!read.length || read.length < projects.length) return undefined;
    return {
      projects: read,
      undone: undone === 1,
    };
  } catch {
    return undefined;
  }
}

const ORDER = ["hidden", "read", "write", "admin"];
const reaches = (may: string, need: string) => ORDER.indexOf(may) >= ORDER.indexOf(need);

/** The project of a mark, when it is still there and its checkpoints are the caller's to `need`.
 * With `member`, they are decided for that member as they may now, without a token: what an outside
 * agent did is told its person once it rested, when its token may be over, and by what they may. */
function markedProject(
  scope: Pick<CommandScope, "workspace" | "caller">,
  name: string,
  need: "read" | "write",
  member?: string,
) {
  if (!scope.workspace.storages().some((m) => m.name === name)) return undefined;
  const project = projectOf(scope, name);
  if (member !== undefined) {
    const may = scope.workspace.require(Access).ofMember?.(member);
    const mayAt = (path: string, level: string) =>
      !may || reaches(may(childUri(project.root, path)), level);
    if (!mayAt(CHECKPOINTS, need)) return undefined;
    const all = accessOf({ workspace: scope.workspace }, project);
    return { project, access: { ...all, writable: (path: string) => mayAt(path, "write") } };
  }
  const access = accessOf(scope, project);
  try {
    access.assert(CHECKPOINTS, need);
  } catch (e) {
    if (e instanceof AuthError) return undefined;
    throw e;
  }
  return { project, access };
}

/** What `marked` changed, of the files the caller, or `member`, may write. */
async function changesOf(
  scope: Pick<CommandScope, "workspace" | "caller">,
  { projects, undone }: Marked,
  member?: string,
) {
  const files: string[] = [];
  const told: Marked["projects"] = [];
  for (const one of projects) {
    const at = markedProject(scope, one.name, "write", member);
    if (!at) continue;
    const { to, from } = one;
    const changed = await checkpointed(at.project, "changedCheckpoints", { from: to, to: from });
    const others = new Set(one.others);
    const its = changed.filter((path) => at.access.writable(path) && !others.has(path));
    if (!its.length) continue;
    told.push(one);
    files.push(...its.map((path) => childUri(at.project.root, path)));
  }
  if (!files.length) return undefined;
  return {
    mark: markOf({ projects: told, undone }),
    count: files.length,
    files: files.slice(0, MAX_RUN_FILES),
    ...(undone ? { undone: true as const } : {}),
  };
}

/** A version of a file by its checkpoint's id, as `VersionSource` names it. */
const VERSION = "checkpoint:";
export const checkpointOf = (version: string) =>
  version.startsWith(VERSION) ? version.slice(VERSION.length) : undefined;

/** The bytes of the file at `uri` as the checkpoint `id` holds it, for who may read it and the
 * project's checkpoints; undefined when it holds none. */
export async function readCheckpoint(
  workspace: Workspace,
  uri: string,
  id: string,
  caller: string | undefined,
): Promise<Uint8Array | undefined> {
  const project = projectOf({ workspace }, workspace.resource(uri).mount.name);
  const access = accessOf({ workspace, ...(caller ? { caller } : {}) }, project);
  const path = pathIn(project.root, uri) ?? "";
  access.assert(CHECKPOINTS, "read");
  access.assert(path, "read");
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const take = (part: Uint8Array) => void parts.push(new Uint8Array(part));
  const held = await checkpointed(project, "checkpointFile", { path, id }, { take });
  return held ? new Uint8Array(await new Blob(parts).arrayBuffer()) : undefined;
}

/** A write the runtime heard of: who wrote what, a member where one did. */
interface Written {
  uri: string;
  who: Writer | undefined;
}
/** The last writes of each workspace, heard from its first run on. */
const written = new WeakMap<Workspace, { count: number; last: Written[] }>();
const MOST_WRITTEN = 10_000;
const MOST_OTHERS = 1000;
function writesOf(workspace: Workspace) {
  const known = written.get(workspace);
  if (known) return known;
  const heard = { count: 0, last: [] as Written[] };
  written.set(workspace, heard);
  if (!workspace.registry.has(ProjectChanges.id)) return heard;
  const changes = workspace.require(ProjectChanges);
  changes.subscribe(({ uris }) => {
    for (const uri of uris) heard.last.push({ uri, who: changes.writer(uri) });
    heard.count += uris.length;
    if (heard.last.length > MOST_WRITTEN) heard.last.splice(0, heard.last.length - MOST_WRITTEN);
  });
  return heard;
}

/** An agent's run, by the counts of the writes heard when it started and ended. */
interface Run {
  user: string | undefined;
  /** An outside agent's (`AgentRunHook`): the name its token has, none for its person's own. */
  outside?: { agent?: string };
  start: number;
  end?: number;
}
/** The runs of each workspace that go on, and those that ended while another did. */
const runs = new WeakMap<Workspace, Set<Run>>();
function runsOf(workspace: Workspace) {
  const all = runs.get(workspace) ?? new Set<Run>();
  runs.set(workspace, all);
  return all;
}

/** Whether `who`, the writer of a file, may be the agent of `run`. */
const mayBe = ({ user, outside }: Run, who: Writer) =>
  who.user === user &&
  (outside
    ? (who.agent === undefined ? undefined : agentOf(who.agent).name) === outside.agent
    : who.agent !== undefined);

/** Whose the changes of `run` are, by the writes heard while it went on: "others" for what only
 * others wrote (their own page is another), "shared" for what both did, or what another run may have
 * written, as nobody can tell two runs of one member apart, nor an outside agent that holds its
 * person's own token from the person. A write that no member is known for is
 * the run's. What is done to a folder (it is moved, or removed) is done to all that is in it. */
function whose(workspace: Workspace, run: Run): (uri: string) => "others" | "shared" | "run" {
  const { count, last } = writesOf(workspace);
  const by = { run: new Set<string>(), both: new Set<string>(), others: new Set<string>() };
  const first = count - last.length;
  for (const [i, { uri, who }] of last.entries()) {
    const at = first + i;
    if (at < run.start) continue;
    const own = who && mayBe(run, who);
    const asPerson = own && who.agent === undefined;
    const another = [...runsOf(workspace)].some(
      (r) => r !== run && r.start <= at && at < (r.end ?? count) && (!who || mayBe(r, who)),
    );
    by[who && !own ? "others" : another || asPerson ? "both" : "run"].add(uri);
  }
  return (uri) => {
    const names = uri.split("/");
    const has = (set: Set<string>) =>
      names.some((_, i) => set.has(names.slice(0, names.length - i).join("/")));
    if (has(by.both)) return "shared";
    if (!has(by.others)) return "run";
    return has(by.run) ? "shared" : "others";
  };
}

/** Around an agent's run: a checkpoint of every project before it and one after it, as the runtime's
 * own work (it reads every file, whatever the user sees); what the run changed, and its undo, are
 * the user's. */
const agentRuns = (workspace: Workspace): AgentRunHook => {
  /** A checkpoint of every mount, its whole storage, whatever projects it holds: their ids. */
  const takeAll = async (message: string) => {
    const ids = new Map<string, string>();
    for (const { name } of workspace.storages()) {
      const project = projectOf({ workspace }, name);
      ids.set(name, (await checkpointed(project, "takeCheckpoint", { message })).id);
    }
    return ids;
  };
  return {
    async before({ user, caller, outside }) {
      if (!(await gitOf(workspace).checkpoints())) return;
      // the prompt stays out: every member who reads the checkpoints sees their messages
      const kind = outside ? `the changes of ${outside.title}` : "an agent run";
      const run = user ? `${kind} ${outside ? "for" : "of"} ${user}` : kind;
      const all = runsOf(workspace);
      const mine: Run = {
        user,
        start: writesOf(workspace).count,
        ...(outside
          ? { outside: outside.agent === undefined ? {} : { agent: outside.agent } }
          : {}),
      };
      all.add(mine);
      /** Forgets the runs once none goes on. */
      const over = () => {
        if ([...all].every((r) => r.end !== undefined)) all.clear();
      };
      const before = await takeAll(`Before ${run}`).catch((e) => {
        all.delete(mine);
        over();
        throw e;
      });
      return async () => {
        const projects: Marked["projects"] = [];
        try {
          const after = await takeAll(`After ${run}`);
          mine.end = writesOf(workspace).count;
          const by = whose(workspace, mine);
          for (const [name, to] of before) {
            const from = after.get(name);
            if (!from || from === to) continue;
            const project = projectOf({ workspace }, name);
            const changed = await checkpointed(project, "changedCheckpoints", {
              from: to,
              to: from,
            });
            const of = (one: string) =>
              changed.filter((path) => by(childUri(project.root, path)) === one);
            const [others, shared] = [of("others"), of("shared")];
            // (a mark is kept with the chat: with that many of others' writes there is no undo)
            if (others.length + shared.length > MOST_OTHERS) continue;
            projects.push({ name, to, from, others, shared });
          }
        } finally {
          mine.end ??= writesOf(workspace).count;
          over();
        }
        return changesOf(
          { workspace, ...(caller ? { caller } : {}) },
          { projects, undone: false },
          outside ? user : undefined,
        );
      };
    },
    async undo({ caller, mark, over, leave }) {
      const scope = { workspace, ...(caller ? { caller } : {}) };
      const marked = readMark(mark) ?? fail(UndoRun, "unknown-run", {});
      const known = marked.projects.flatMap((one) => {
        const at = markedProject(scope, one.name, "write");
        return at ? [{ ...one, ...at }] : [];
      });
      if (!known.length) fail(UndoRun, "unknown-run", {});
      const undoOne = async (
        { project, access, to, from, others, shared = [] }: (typeof known)[number],
        dry: boolean,
      ) => {
        const within = (uris: readonly string[]) =>
          uris
            .flatMap((uri) => pathIn(project.root, uri) || [])
            .filter((path) => access.writable(path));
        const changed = await checkpointed(project, "changedCheckpoints", { from: to, to: from });
        const undo = async (locked: string[]) =>
          (await checkpointed(project, "undoCheckpoints", {
            from: to,
            to: from,
            paths: changed.filter((path) => access.writable(path) && !others?.includes(path)),
            shared,
            over: within(over),
            leave: within(leave),
            locked,
            dry,
          })) ?? fail(UndoRun, "unknown-run", {});
        // what stands in a file's place and is not the caller's to write stays, and is not named
        const locked: string[] = [];
        let done = await undo(locked);
        for (;;) {
          const theirs = done.since.filter((path) => !access.writable(path));
          if (!theirs.length) break;
          locked.push(...theirs);
          done = await undo(locked);
        }
        const { since, ...did } = done;
        return { ...did, since: since.map((path) => childUri(project.root, path)) };
      };
      // of several projects none is touched before all can be
      const asked = known.length > 1 ? await Promise.all(known.map((k) => undoOne(k, true))) : [];
      const waiting = asked.flatMap((one) => one.since);
      if (waiting.length) return { since: waiting };
      const projects: Marked["projects"] = [];
      const since: string[] = [];
      for (const one of known) {
        const did = await undoOne(one, false);
        since.push(...did.since);
        if (did.before !== did.after)
          projects.push({ name: one.name, to: did.before, from: did.after });
      }
      const undone = await changesOf(scope, { projects, undone: !marked.undone });
      return undone ? { undone } : since.length || leave.length ? { since } : undefined;
    },
    async show({ caller, mark, uri, page }) {
      const marked = readMark(mark);
      const name = workspace.resource(uri).mount.name;
      const one = marked?.projects.find((p) => p.name === name);
      if (!marked || !one || !workspace.registry.command(Compare.id)) return undefined;
      const t = await workspace.requireFor(L10n, caller).translator(GIT);
      const side = async (id: string, key: keyof typeof TEXTS): Promise<Side> => ({
        uri,
        source: GIT,
        version: `${VERSION}${id}`,
        label: t(key, TEXTS[key]),
      });
      const args: ArgsOf<typeof Compare> = {
        before: await side(one.to, marked.undone ? "run.undoing" : "run.before"),
        after: await side(one.from, marked.undone ? "run.undone" : "run.after"),
        ...(page ? { page } : {}),
      };
      return { command: Compare.id, args };
    },
  };
};

export const checkpointCommands = () => [
  command(ListCheckpoints, async (scope, { project, max }) => {
    const p = await checkpointsOf(scope, project, "read");
    // 1 to MAX_LOG: the input's schema says so
    return { checkpoints: await checkpointed(p, "listCheckpoints", { max: max ?? 50 }) };
  }),
  command(TakeCheckpoint, async (scope, { project, message }) => {
    const p = await checkpointsOf(scope, project, "write");
    return checkpointed(p, "takeCheckpoint", { message: message || "Checkpoint" });
  }),
  command(RestoreCheckpoint, async (scope, { project, id }) => {
    const p = await checkpointsOf(scope, project, "write");
    // it rewrites the working tree: every entry must be the caller's to write
    await withProjectTree(scope, p);
    return checkpointed(p, "restoreCheckpoint", { id });
  }),
  provide(AgentRunHooks, { level: "workspace", create: agentRuns }),
];
