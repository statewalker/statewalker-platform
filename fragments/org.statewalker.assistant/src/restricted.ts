// Restricted data (statewalker/statewalker-root#1355): a connection or a folder that its owner marked.
// Once an agent has read from one, each call of that conversation that may send something out of the
// application waits for its person, whatever the policy says. What comes from a file is known by the
// file's address: in a call's arguments, in its answer, or as the agent's own tools open it. A command
// that reads such a folder without saying so finds nothing there: until the folder is known to be
// read, the command's token reaches all but it (`hold`), as the access checks of every file, project
// and job see to. Data taken from there before, into another file or an index that names no file, is not.

import {
  type Command,
  type CommandScope,
  Projects,
  Settings,
  sendsOut,
  uriPath,
  withCaller,
} from "@statewalker/core.sdk";
import { pathOf, resourceOf, urisIn } from "@statewalker/core.sdk/access";
import { withinFiles } from "@statewalker/core.sdk/access/tokens";
import { FileSelection } from "@statewalker/system.files/api";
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

/** What a command takes of its input's properties `names` and a call leaves out. */
const leavesOut = ({ input }: Pick<Command, "input">, args: unknown, names: readonly string[]) => {
  const takes = (input as { properties?: object } | undefined)?.properties ?? {};
  const its = names.filter((name) => name in takes);
  const isGiven = (name: string) => {
    const value = (args as Record<string, unknown> | undefined)?.[name];
    return Array.isArray(value)
      ? value.length > 0
      : value !== undefined && !/^\/*$/.test(String(value));
  };
  return its.length > 0 && !its.some(isGiven);
};
/** What a command acts on; left out, it is what the person selected. */
const SOURCES = ["uri", "uris", "file", "files"] as const;

/** Whether a command names each file that its answer tells of. */
const tellsOfFiles = ({ tags = [], access }: Pick<Command, "tags" | "access">) =>
  access === "read" && tags.some((tag) => /^(files|search|indexes)\./.test(tag));

/** The restricted folder a call reads from, by what it is given and by what it answered. A command
 * that reads files or searches names each file that it tells of; for another, what holds the folder
 * is enough: one that moves or copies it takes the folder's files along and names none. */
export function folderOf(
  folders: readonly string[],
  command: Pick<Command, "tags" | "access">,
  args: Record<string, unknown>,
  result?: unknown,
  implied: readonly string[] = [],
): string | undefined {
  if (!folders.length) return undefined;
  const given = [...urisIn(args), ...implied].map((uri) =>
    pathOf(resourceOf(uri)).replace(/\/$/, ""),
  );
  const names = ["project", "projects", "folder", "path"]
    .flatMap((key) => args[key])
    .filter((v): v is string => typeof v === "string" && !v.includes(":"))
    .map((v) =>
      v
        .split("/")
        .filter((part) => part)
        .join("/"),
    );
  const tellsFiles = tellsOfFiles(command);
  // by its addresses, and as it may stand in a text: a name as it is, or as an address writes it
  const told = urisIn(result).map((uri) => pathOf(resourceOf(uri)));
  const said = result === undefined ? "" : JSON.stringify(result);
  const saysOf = (path: string) => said.includes(JSON.stringify(`${path}/`).slice(1, -1));
  return folders.find(
    (folder) =>
      given.some((path) => under(folder, path) || (!tellsFiles && under(path, folder))) ||
      names.some((name) => name && (under(folder, name) || `/${folder}/`.includes(`/${name}/`))) ||
      told.some((path) => under(folder, path)) ||
      [folder, uriPath(folder), addressOf(folder)].some(saysOf),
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
  /** What the person selected, for a call that leaves out what it acts on. */
  const selected = async (c: Command, args: unknown) =>
    leavesOut(c, args, SOURCES)
      ? ((await scope.workspace.getFor(FileSelection, scope.caller)?.selection()) ?? [])
      : [];
  /** The folders of the projects that a call names by the names they say they have. */
  const projectsNamed = async (args: Record<string, unknown>) => {
    const names = [args.project, args.projects]
      .flat()
      .filter((v): v is string => typeof v === "string")
      .map((name) => name.replace(/\/+$/, ""));
    const { workspace } = scope;
    if (!names.length || !workspace.registry.has(Projects.id)) return [];
    // the runtime's own list: whether the caller sees the project is the command's to say
    const all = await workspace.require(Projects).list();
    return all.filter(({ name }) => names.includes(name)).map(({ uri }) => uri);
  };
  return {
    /** The scope `as` for a run of `c`, which reaches no restricted folder that the conversation is
     * not marked for. A command that names the files it tells of may find some there: its answer
     * says so, and is given once the mark is kept. */
    async hold(c: Command, as: CommandScope): Promise<CommandScope> {
      const all = await folders();
      const named = tellsOfFiles(c) || c.tags?.some((tag) => tag.startsWith("projects.read"));
      if (!all.length || named || !as.caller) return as;
      const read = new Set((await sources()).map(({ id }) => id));
      const others = all.filter((path) => !read.has(path));
      if (!others.length) return as;
      return withCaller(as, withinFiles(as.caller, ["**", ...others.map((path) => `!${path}`)]));
    },
    /** Why a call does not run as it is: it leaves out the project, and each command finds one in its
     * own way, so nobody knows whether it holds a restricted folder. */
    async unnamed(c: Command, args: unknown) {
      if (tellsOfFiles(c) || !leavesOut(c, args, ["project"])) return undefined;
      if (!(await folders()).length) return undefined;
      return `${c.id} was not run: some folders here are restricted, so a call has to name its project. Call it again with \`project\`.`;
    },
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
      const all = await folders();
      if (!all.length) return;
      // before it runs alone: a command may move what is selected
      const implied = answered
        ? []
        : [...(await selected(c, args)), ...(await projectsNamed(args))];
      await folder(folderOf(all, c, args, answered?.result, implied));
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
