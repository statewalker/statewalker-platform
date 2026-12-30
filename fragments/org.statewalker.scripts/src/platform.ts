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
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.sdk";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import { MAX_BLOB, MAX_LISTED, type OfferedCommand } from "./api.js";
import { isGrantable, mayWrite, namesOf, type ScriptGrant } from "./grant.js";
import type { Answered, PlatformAsk } from "./harness.js";
import { Building } from "./scripts.js";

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

async function list(ctx: Ctx, project: string, names: string[]) {
  const folder = shownTo(ctx, project, names);
  const { files } = folder.mount.require(ProjectFiles);
  const found: { name: string; path: string; folder: boolean; size?: number }[] = [];
  for await (const entry of files.list(`/${folder.path}`)) {
    const { name, kind } = entry;
    const size = entry.kind === "file" ? entry.size : undefined;
    if (name.startsWith(".")) continue;
    const path = [...names, name];
    if (ctx.workspace.require(Access).hides?.(childUri(project, path.join("/")), project)) continue;
    const isFolder = kind === "directory";
    found.push({
      name,
      path: path.join("/"),
      folder: isFolder,
      ...(!isFolder && size !== undefined && { size }),
    });
    if (found.length === MAX_LISTED) break;
  }
  return found.sort((a, b) => (a.path < b.path ? -1 : 1));
}

async function perform(ctx: Ctx, project: string, grant: ScriptGrant, ask: PlatformAsk) {
  const [what, target] = ask;
  if (what === "run") {
    const command = ctx.workspace.registry.command(target);
    if (!grant.commands.includes(target))
      throw new Error(
        `The command "${target}" is not granted to the scripts of this project: an administrator grants it`,
      );
    if (!command || !isGrantable(command))
      throw new Error(`The command "${target}" is not offered to scripts here`);
    const answer = await ctx.runtime.run(
      { id: target } as CommandToken<unknown, unknown>,
      ask[2] ?? {},
    );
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
  if (what === "write") {
    if (ask[2].length > MAX_BLOB)
      throw new Error(`A file that a script writes has at most ${MAX_BLOB / 1_000_000} MB`);
    return content.write(ask[2]);
  }
  if (what === "delete") return content.remove();
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  if ((stats.size ?? 0) > MAX_BLOB)
    throw new Error(`"${target}" is too large: a script reads at most ${MAX_BLOB / 1_000_000} MB`);
  return content.bytes();
}

/** Does what a run of a script of the project at `uri` asks, under `grant`. */
export async function act(
  ctx: Ctx,
  uri: string,
  grant: ScriptGrant,
  ask: PlatformAsk,
): Promise<Answered> {
  try {
    return { value: await perform(ctx, uri, grant, ask) };
  } catch (e) {
    return { refused: String((e as Error)?.message ?? e) };
  }
}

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
  ctx: Ctx,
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
