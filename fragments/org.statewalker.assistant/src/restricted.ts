// Restricted data (statewalker/statewalker-root#1355): a connection or a folder that its owner marked.
// Once an agent has read from one, each call of that conversation that may send something out of the
// application waits for its person, whatever the policy says. A restricted folder is closed to the
// conversation's agent until a call names it, or the agent's own tools open a file there: the token that
// its commands run with reaches all but it (`hold`). Opening it makes the mark. Data taken from there
// before, into another file, a table or an index, is not known as restricted.

import {
  Access,
  type Command,
  type CommandScope,
  Settings,
  sendsOut,
  uriPath,
  withCaller,
} from "@statewalker/core.sdk";
import { pathOf, resourceOf, urisIn } from "@statewalker/core.sdk/access";
import { withinFiles } from "@statewalker/core.sdk/access/tokens";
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

/** Whether a command reads files or searches: what holds a restricted folder is then listed or
 * searched without it. */
const looks = ({ tags = [], access }: Pick<Command, "tags" | "access">) =>
  access === "read" && tags.some((tag) => /^(files|search|indexes)\./.test(tag));

/** The restricted folder that a call names: the folder, something in it or, where the command does not
 * just look around, what holds it: one that moves or copies that takes the folder's files along.
 * It opens the folder to the call and marks the conversation; what it misses stays closed (`hold`). */
export function folderOf(
  folders: readonly string[],
  command: Pick<Command, "tags" | "access">,
  args: Record<string, unknown>,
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
  return folders.find(
    (folder) =>
      given.some((path) => under(folder, path) || (!looks(command) && under(path, folder))) ||
      names.some((name) => name && (under(folder, name) || `/${folder}/`.includes(`/${name}/`))),
  );
}

/** The token `caller` that reaches all files but those of `folders`. */
const without = (caller: string, folders: readonly string[]) =>
  withinFiles(caller, ["**", ...folders.map((path) => `!${path}`)]);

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
  /** The folders that the conversation is not marked for. */
  const closed = async () => {
    const all = await folders();
    if (!all.length) return all;
    const read = new Set((await sources()).map(({ id }) => id));
    return all.filter((path) => !read.has(path));
  };
  return {
    /** The scope `as` for a run of a command: it reaches no restricted folder that the conversation is
     * not marked for. This alone keeps them closed, by the access checks that every file, project,
     * search and job goes through: a call opens a folder by naming it, and then the mark is kept. */
    async hold(as: CommandScope): Promise<CommandScope> {
      const others = as.caller ? await closed() : [];
      return as.caller && others.length ? withCaller(as, without(as.caller, others)) : as;
    },
    /** What the agent is told of the folders that are closed to it, those that its person may see. */
    async told(): Promise<string | undefined> {
      const { caller } = scope;
      const may = caller ? scope.workspace.require(Access).of({ caller }) : () => "read";
      const there = (await closed()).filter(
        (path) => may(`resource://${uriPath(path)}`) !== "hidden",
      );
      if (!there.length) return undefined;
      return `These folders hold restricted data, and lists and searches leave them out: ${there.map((path) => JSON.stringify(path)).join(", ")}. Read there only when the request needs it, by naming the folder or a file in it (resource://<folder>/<file>). From then on, what may send something outside asks the person first.`;
    },
    /** Why a call does not run as it is: it leaves out the project, and the command would find another
     * one by itself where the one in front holds a folder that is closed. */
    async unnamed({ input, tags, access, id }: Command, args: unknown) {
      const takes = (input as { properties?: object } | undefined)?.properties ?? {};
      const { project } = (args ?? {}) as { project?: unknown };
      if (!("project" in takes) || project || looks({ tags, access })) return undefined;
      if (!(await closed()).length) return undefined;
      return `${id} was not run: some folders here are restricted, so a call has to name its project. Call it again with \`project\`.`;
    },
    /** What restricted data the conversation has read; undefined: none. */
    by: async () => titles(await sources()),
    /** Before a call runs: the folder that it names is open to it, once the mark is kept. */
    async names(c: Command, args: Record<string, unknown>) {
      await folder(folderOf(await closed(), c, args));
    },
    /** Before the agent has an answer that came from the connection `from`. Throws when the mark can't be
     * kept: the answer is not given then. */
    async answered(from: OutsideConnection | undefined) {
      if (from?.restricted) await mark(from);
    },
    /** A file that the agent opens with its own tools. */
    async file(uri: string) {
      const others = await closed();
      const { caller } = scope;
      if (!others.length || !caller) return;
      // as the commands' own check says, which knows a folder by another address too
      const access = scope.workspace.require(Access);
      if (access.of({ caller: without(caller, others) })(uri) !== "hidden") return;
      const path = pathOf(resourceOf(uri));
      const its = others.filter((f) => under(f, path));
      for (const f of its.length ? its : others) await folder(f);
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
