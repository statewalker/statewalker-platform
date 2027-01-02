// Restricted data (statewalker/statewalker-root#1355): a connection or a folder that its owner marked.
// Once an agent has read from one, each call of that conversation that may send something out of the
// application waits for its person, whatever the policy says. What comes from a file is known by the
// file's address: in a call's arguments, in its answer, or as the agent's own tools open it. Data
// taken from there before, into another file or an index that names no file, is not.

import { type Command, type CommandScope, Settings, sendsOut } from "@statewalker/core.sdk";
import { pathOf, resourceOf, urisIn } from "@statewalker/core.sdk/access";
import { ID, type OutsideConnection, Restricted, type RestrictedSource } from "./api.js";

/** The setting that names the folders. */
export const RESTRICTED = "restricted-folders";

/** `notes/salaries` of what a person wrote: a path, or an address. */
export const foldersIn = (text: unknown): string[] =>
  String(text ?? "")
    .split(/[,\n]/)
    .map((said) => said.trim())
    .map((said) => (said.startsWith("resource://") ? pathOf(resourceOf(said)) : said))
    .map((path) =>
      path
        .split("/")
        .filter((part) => part && part !== ".")
        .join("/"),
    )
    .filter((path) => path);

const under = (folder: string, path: string) => path === folder || path.startsWith(`${folder}/`);
const addressOf = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** The restricted folder a call reads from, by what it is given and by what it answered. A command
 * that reads files or searches names each file that it tells of; for another, what holds the folder
 * is enough: one that moves or copies it takes the folder's files along and names none. */
export function folderOf(
  folders: readonly string[],
  { tags = [], access }: Pick<Command, "tags" | "access">,
  args: Record<string, unknown>,
  result?: unknown,
): string | undefined {
  if (!folders.length) return undefined;
  const given = urisIn(args).map((uri) => pathOf(resourceOf(uri)).replace(/\/$/, ""));
  const names = ["project", "projects", "folder", "path"]
    .flatMap((key) => args[key])
    .filter((v): v is string => typeof v === "string" && !v.includes(":"))
    .map((v) =>
      v
        .split("/")
        .filter((part) => part)
        .join("/"),
    );
  const tellsFiles = access === "read" && tags.some((tag) => /^(files|search|indexes)\./.test(tag));
  const said = result === undefined ? "" : JSON.stringify(result);
  return folders.find(
    (folder) =>
      given.some((path) => under(folder, path) || (!tellsFiles && under(path, folder))) ||
      names.some((name) => name && (under(folder, name) || `/${folder}/`.includes(`/${name}/`))) ||
      said.includes(`${folder}/`) ||
      said.includes(`${addressOf(folder)}/`),
  );
}

/** What stands for what a conversation read, where the turn does not know which one it is in. */
const UNKNOWN: RestrictedSource = { id: "", title: "not known here" };

/** What a turn knows of its conversation's mark. `thread` undefined: the conversation is not known,
 * so what it read isn't either: what goes outside asks, and nothing restricted is read. */
export function restrictions(scope: CommandScope, user: string, thread: string | undefined) {
  const api = () => scope.workspace.requireFor(Restricted, scope.caller);
  let named: Promise<string[]> | undefined;
  // the owner's, and those that the workspace adds: as with the policy, more only makes it stricter
  const folders = () => {
    named ??= (async () => {
      const settings = scope.workspace.requireFor(Settings, scope.caller);
      const { user, workspace } = await settings.inspect(`${ID}/${RESTRICTED}`);
      return [...new Set([...foldersIn(user), ...foldersIn(workspace)])];
    })();
    return named;
  };
  // read each time: another turn of the conversation may have added one
  const sources = async (): Promise<RestrictedSource[]> =>
    thread === undefined ? [UNKNOWN] : api().restrictedBy(user, thread);
  const mark = async (by: RestrictedSource) => {
    if (thread === undefined)
      throw new Error(
        `${by.title} holds restricted data, which is read only in a conversation that is known. Say so, and have the person ask again in the chat.`,
      );
    await api().restrict(user, thread, by);
  };
  const titles = (of: RestrictedSource[]) => of.map(({ title }) => title).join(", ") || undefined;
  const folder = async (path: string | undefined) => {
    if (path) await mark({ id: path, title: path });
  };
  return {
    /** What restricted data the conversation has read; undefined: none. */
    by: async () => titles(await sources()),
    /** Before a call runs, by what it is given; and when it answered, before its agent has the
     * answer. Throws when the mark can't be kept: the answer is not given then. */
    async call(
      c: Command,
      args: Record<string, unknown>,
      answered?: { from: OutsideConnection | undefined; result: unknown },
    ) {
      if (answered?.from?.restricted) await mark(answered.from);
      await folder(folderOf(await folders(), c, args, answered?.result));
    },
    /** A file that the agent opens with its own tools. */
    async file(uri: string) {
      const path = pathOf(resourceOf(uri));
      await folder((await folders()).find((f) => under(f, path)));
    },
    /** What was read, where that makes a call of `c` wait for its person. Reading on where all of it
     * came from doesn't: that service has the data. */
    async stops(c: Command, from: OutsideConnection | undefined) {
      if (!sendsOut(c.tags)) return undefined;
      const read = await sources();
      if (from && c.access === "read" && read.every(({ id }) => id === from.id)) return undefined;
      return titles(read);
    },
  };
}
