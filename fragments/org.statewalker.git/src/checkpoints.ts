// Checkpoints (statewalker/statewalker-root#858) in the runtime half: who may take, read and
// restore them, and one taken of every project before an agent runs. The server part keeps them
// (./checkpoint-work.ts), over the project's files this half lends it.

import {
  type ArgsOf,
  type CommandScope,
  childUri,
  command,
  fail,
  pathIn,
  provide,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import {
  type AgentRunHook,
  AgentRunHooks,
  MAX_RUN_FILES,
  UndoRun,
} from "@statewalker/fragment.assistant/api";
import { Compare, type Side } from "@statewalker/fragment.compare/api";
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
 * name), the one its undo goes back `to` and the one it goes back `from`. */
interface Marked {
  projects: { name: string; to: string; from: string }[];
  /** They are an undo's: undoing it makes the changes again. */
  undone: boolean;
}
const markOf = ({ projects, undone }: Marked) =>
  JSON.stringify([undone ? 1 : 0, ...projects.map(({ name, to, from }) => [name, to, from])]);
/** What a mark says, none for a text that is no mark. */
function readMark(mark: string): Marked | undefined {
  try {
    const [undone, ...projects] = JSON.parse(mark) as [number, ...string[][]];
    const text = (v: unknown): v is string => typeof v === "string" && v !== "";
    if (!projects.length || !projects.every((p) => p.length === 3 && p.every(text))) return;
    return {
      projects: projects.map(([name = "", to = "", from = ""]) => ({ name, to, from })),
      undone: undone === 1,
    };
  } catch {
    return undefined;
  }
}

/** The project of a mark, when it is still there and its checkpoints are the caller's to `need`. */
function markedProject(
  scope: Pick<CommandScope, "workspace" | "caller">,
  name: string,
  need: "read" | "write",
) {
  if (!scope.workspace.storages().some((m) => m.name === name)) return undefined;
  const project = projectOf(scope, name);
  const access = accessOf(scope, project);
  try {
    access.assert(CHECKPOINTS, need);
  } catch (e) {
    if (e instanceof AuthError) return undefined;
    throw e;
  }
  return { project, access };
}

/** What `marked` changed, of the files the caller may write. */
async function changesOf(
  scope: Pick<CommandScope, "workspace" | "caller">,
  { projects, undone }: Marked,
) {
  const files: string[] = [];
  const told: Marked["projects"] = [];
  for (const one of projects) {
    const at = markedProject(scope, one.name, "write");
    if (!at) continue;
    const { to, from } = one;
    const changed = await checkpointed(at.project, "changedCheckpoints", { from: to, to: from });
    const theirs = changed.filter(at.access.writable);
    if (!theirs.length) continue;
    told.push(one);
    files.push(...theirs.map((path) => childUri(at.project.root, path)));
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
    async before({ user, caller }) {
      if (!(await gitOf(workspace).checkpoints())) return;
      // the prompt stays out: every member who reads the checkpoints sees their messages
      const run = user ? `an agent run of ${user}` : "an agent run";
      const before = await takeAll(`Before ${run}`);
      return async () => {
        const after = await takeAll(`After ${run}`);
        const projects = [...before].flatMap(([name, to]) => {
          const from = after.get(name);
          return from && from !== to ? [{ name, to, from }] : [];
        });
        return changesOf({ workspace, ...(caller ? { caller } : {}) }, { projects, undone: false });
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
        { project, access, to, from }: (typeof known)[number],
        dry: boolean,
      ) => {
        const within = (uris: readonly string[]) =>
          uris.flatMap((uri) => pathIn(project.root, uri) || []);
        const changed = await checkpointed(project, "changedCheckpoints", { from: to, to: from });
        const done = await checkpointed(project, "undoCheckpoints", {
          from: to,
          to: from,
          paths: changed.filter(access.writable),
          over: within(over),
          leave: within(leave),
          dry,
        });
        const { since, ...did } = done ?? fail(UndoRun, "unknown-run", {});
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
      return undone ? { undone } : since.length ? { since } : undefined;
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
