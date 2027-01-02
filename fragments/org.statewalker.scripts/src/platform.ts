// What a run asks of the platform (statewalker/statewalker-root#1152), done by the runtime half for
// the project's instance: its files, the commands granted, the secrets of its variables. It acts under
// the grant alone, never as the person who pressed Run: a command it runs is the runtime's own work,
// which names no person, and the run's log keeps each write and each command.

import {
  Access,
  type CommandToken,
  type Ctx,
  childUri,
  isVaultRef,
  Projects,
  pathIn,
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.sdk";
import { mayConnect, notHeldToPart, urisIn } from "@statewalker/core.sdk/access";
import { connectionOf } from "@statewalker/fragment.assistant/api";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import { type Connection, MAX_BLOB, MAX_LISTED, type OfferedCommand } from "./api.js";
import { isGrantable, mayWrite, namesOf, type ScriptGrant } from "./grant.js";
import type { ActAsk, Answered } from "./harness.js";
import { Building } from "./scripts.js";
import { askSource, notConnected, notOf, type SourceAsk } from "./sources.js";

/** The commands that scripts may be granted here. */
export function offeredCommands({ registry }: Workspace): OfferedCommand[] {
  return registry
    .commands()
    .flatMap(({ id }) => {
      const c = registry.command(id);
      return c && isGrantable(c) ? [{ id, title: c.title ?? id, access: c.access }] : [];
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** The resource at `names` in the project; throws where a member of the project does not see it:
 * whoever reads the project reads what its scripts answer and log. */
function shownTo({ workspace }: Ctx, project: string, names: string[]) {
  const uri = names.length ? childUri(project, names.join("/")) : project;
  if (workspace.require(Access).hides?.(uri, project))
    throw new Error(`"${names.join("/")}" is hidden from some members of the project`);
  return workspace.resource(uri);
}

/** Throws where the agent that runs a script is held to files, and not to all that is at `uris`: the
 * runtime reads and writes for a script, so the agent's own token does not see to it. */
function withinReach(agent: string | undefined, uris: readonly string[]) {
  if (agent === undefined) return;
  const scope = { caller: agent, runtime: { principal: () => ({ agent }) } };
  const all = uris.map((uri) => ({ uri }));
  const reached = notHeldToPart(scope, all);
  const other = all.find((at) => !reached.includes(at));
  if (other)
    throw new Error(
      `The agent that runs this may not reach ${other.uri} by a script. If it may read there itself, it does so first, and runs the script again`,
    );
}

type Entry = { name: string; path: string; folder: boolean; size?: number };

/** What a source's name stands for, and its key. */
export interface Asked {
  to?: Connection;
  key?: string;
}

/** What a script does in a folder that is a source of the project: an administrator chose it, so no
 * path rule narrows it further. */
async function inFolder(
  { workspace }: Ctx,
  name: string,
  { uri, writes }: Extract<Connection, { kind: "folder" }>,
  ask: SourceAsk,
  agent: string | undefined,
) {
  const [what, path] = ask;
  if (what === "fetch" || what === "sql") throw notOf(name, "folder", what);
  const names = namesOf(path);
  const at = names.length ? childUri(uri, names.join("/")) : uri;
  withinReach(agent, [at]);
  const target = workspace.resource(at);
  if (what === "list") return entriesOf(target, names, () => true);
  if (!names.length) throw new Error("This is the source's folder, not a file");
  if (what !== "read" && !writes)
    throw new Error(`The source "${name}" is only read: an administrator lets scripts write in it`);
  return onFile(target.require(FileContent), path as string, what, ask[2]);
}

async function list(ctx: Ctx, project: string, names: string[]) {
  const shown = (path: string) =>
    !ctx.workspace.require(Access).hides?.(childUri(project, path), project);
  return entriesOf(shownTo(ctx, project, names), names, shown);
}

async function entriesOf(
  folder: ReturnType<Workspace["resource"]>,
  names: string[],
  shown: (path: string) => boolean,
): Promise<Entry[]> {
  const { files } = folder.mount.require(ProjectFiles);
  const found: Entry[] = [];
  for await (const entry of files.list(`/${folder.path}`)) {
    const { name, kind } = entry;
    const size = entry.kind === "file" ? entry.size : undefined;
    if (name.startsWith(".")) continue;
    const path = [...names, name].join("/");
    if (!shown(path)) continue;
    const isFolder = kind === "directory";
    found.push({
      name,
      path,
      folder: isFolder,
      ...(!isFolder && size !== undefined && { size }),
    });
    if (found.length === MAX_LISTED) break;
  }
  return found.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** What a command is given to work on: the addresses, and the folders of the projects it is told by
 * their names. */
async function placesIn({ workspace }: Ctx, input: unknown): Promise<string[]> {
  const { project, projects } = (input ?? {}) as { project?: unknown; projects?: unknown };
  const names = [project, projects].flat().map((name) => String(name ?? "").replace(/\/+$/, ""));
  const known = workspace.registry.has(Projects.id) ? await workspace.require(Projects).list() : [];
  return [
    ...urisIn(input),
    ...known.filter(({ name }) => names.includes(name)).map(({ uri }) => uri),
  ];
}

async function perform(
  ctx: Ctx,
  project: string,
  grant: ScriptGrant,
  ask: ActAsk,
  { to, key }: Asked = {},
  agent?: string,
) {
  if (ask[0] === "source") {
    const [, name, its] = ask;
    if (!to) throw notConnected(name);
    return to.kind === "folder"
      ? inFolder(ctx, name, to, its, agent)
      : askSource(name, to, key, its);
  }
  const [what, target] = ask;
  if (what === "run") {
    const command = ctx.workspace.registry.command(target);
    if (!grant.commands.includes(target))
      throw new Error(
        `The command "${target}" is not granted to the scripts of this project: an administrator grants it`,
      );
    if (!command || !isGrantable(command))
      throw new Error(`The command "${target}" is not offered to scripts here`);
    const outside = connectionOf(command);
    if (agent && outside !== undefined && !mayConnect(agent, outside))
      throw new Error(
        `The conversation of the agent that runs this was not given the connection ${outside}`,
      );
    withinReach(agent, await placesIn(ctx, ask[2]));
    const answer = await ctx.runtime.run(
      { id: target } as CommandToken<unknown, unknown>,
      ask[2] ?? {},
    );
    withinReach(agent, urisIn(answer));
    return answer === undefined ? undefined : JSON.parse(JSON.stringify(answer));
  }
  const names = namesOf(target);
  if (what === "list") return list(ctx, project, names);
  if (!names.length) throw new Error("This is the project's folder, not a file");
  if (what !== "read" && !mayWrite(grant, names))
    throw new Error(
      grant.folder === undefined
        ? `"${target}" can't be written: an administrator grants the scripts of this project a folder first`
        : `"${target}" can't be written: the scripts of this project write in "${grant.folder}" alone`,
    );
  const content = shownTo(ctx, project, names).require(FileContent);
  return onFile(content, target, what, ask[2]);
}

/** Reads, writes or deletes one file, for a script that may. */
async function onFile(
  content: FileContent,
  target: string,
  what: "read" | "write" | "delete",
  bytes: unknown,
) {
  if (what === "write") {
    if (!(bytes instanceof Uint8Array)) throw new Error("A file is written as bytes");
    if (bytes.length > MAX_BLOB)
      throw new Error(`A file that a script writes has at most ${MAX_BLOB / 1_000_000} MB`);
    return content.write(bytes);
  }
  if (what === "delete") return content.remove();
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  if ((stats.size ?? 0) > MAX_BLOB)
    throw new Error(`"${target}" is too large: a script reads at most ${MAX_BLOB / 1_000_000} MB`);
  return content.bytes();
}

/** Does what a run of a script of the project at `uri` asks, under `grant`. `agent`: who started it,
 * when an agent did: it reaches no outside service through a script that its conversation has not,
 * and no file that it is held from. */
export async function act(
  ctx: Ctx,
  uri: string,
  grant: ScriptGrant,
  ask: ActAsk,
  source?: Asked,
  agent?: string,
): Promise<Answered> {
  const named = ask[0] === "run" ? namedBy(ctx, uri, ask[1], ask[2]) : [];
  const before = await versionsOf(ctx, uri, named);
  let answer: Answered;
  try {
    answer = { value: await perform(ctx, uri, grant, ask, source, agent) };
  } catch (e) {
    answer = { refused: String((e as Error)?.message ?? e) };
  }
  if (!named.length) return answer;
  // one it only read is not its own: its next change makes the script's data old
  const after = await versionsOf(ctx, uri, named);
  const wrote = named.filter((_, i) => after[i] !== before[i]);
  return wrote.length ? { ...answer, wrote } : answer;
}

/** The files of the project that a command which may write is given: those named alone, as in `to`. */
function namedBy({ workspace }: Ctx, project: string, id: string, input: unknown): string[] {
  const access = workspace.registry.command(id)?.access;
  if (!access || access === "read" || !input || typeof input !== "object") return [];
  return Object.values(input).flatMap((uri) => {
    const path = typeof uri === "string" ? pathIn(project, uri) : undefined;
    return path ? [path] : [];
  });
}

/** What tells one content of each file from the next. */
const versionsOf = ({ workspace }: Ctx, project: string, paths: string[]) =>
  Promise.all(
    paths.map(async (path) => {
      try {
        const { files, path: at } = workspace
          .resource(childUri(project, path))
          .require(FileContent);
        const stats = await files.stats(at);
        return stats?.kind === "file" ? `${stats.size} ${stats.lastModified}` : stats?.kind;
      } catch {
        return undefined; // no file can be there
      }
    }),
  );

/** Where the owner's vault keeps the secret `name` of the project at `uri`. */
export const secretKey = async (
  { workspace }: Pick<Ctx, "workspace">,
  uri: string,
  name: string,
): Promise<string> => `scripts/${await workspace.requireFor(Building, undefined).key(uri)}/${name}`;

/** How long a run that nobody waits for lets the owner's page ask for the vault's password. */
const PATIENCE = 5000;

/** The secrets of the project's variables `names`, or why the vault gives none. With `quick` it does
 * not wait for a person; should they unlock the vault later, the runs that wait go on. */
export async function secretsOf(
  ctx: Pick<Ctx, "workspace">,
  uri: string,
  names: string[],
  quick: boolean,
): Promise<{ values: Record<string, string> } | { locked: string }> {
  const keys = await Promise.all(
    names.map(async (name) => [name, vaultRef(await secretKey(ctx, uri, name))] as const),
  );
  const filled = ctx.workspace.require(Vault).fill(Object.fromEntries(keys));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    if (quick) timer = setTimeout(() => resolve(undefined), PATIENCE);
  });
  try {
    const values = await Promise.race([filled, late]);
    // a vault that gives nothing gives the reference back
    if (values && !Object.values(values).some(isVaultRef)) return { values };
    filled.then(
      () => ctx.workspace.requireFor(Building, undefined).resume(uri),
      () => {},
    );
    return { locked: "Its owner has to unlock the vault" };
  } catch (e) {
    return { locked: String((e as Error)?.message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}
