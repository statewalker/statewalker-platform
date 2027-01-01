// What a session rests on (statewalker/statewalker-root#1195): a collection of documents, without
// those its member unchecked. The collection's file is read again at each turn, as the member, and
// the turn's agent is held to it by its token: no instruction to the agent holds it.

import {
  type Ctx,
  childUri,
  fail,
  isFail,
  Projects,
  plainUri,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  holdsAll,
  MAX_WITHIN,
  MAX_WITHIN_LETTERS,
  mayHold,
  WITHOUT_COLLECTIONS,
} from "@statewalker/core.sdk/access";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { BuildStatus, outputFolder } from "@statewalker/fragment.build/api";
import { GetCollection, ListDocuments } from "@statewalker/fragment.collections/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { Chats, type NewSession, type RestOn, type Rests, type SendMessage } from "./api.js";

type OfDocuments = typeof NewSession | typeof RestOn | typeof SendMessage;

/** Fails `token` the same way for each: they declare the same errors. */
const refuse = (token: OfDocuments, collection?: string): never =>
  collection === undefined
    ? fail(token as typeof RestOn, "too-many", {})
    : fail(token as typeof RestOn, "no-collection", { collection });

/** What builds write in the projects that `files` take a part of: made of the whole project, it may
 * hold what they leave out. So does the folder of the manifest, which says where the output goes.
 * An output that one of `files` names whole stays; of one that they name a file of beside the whole
 * project, nothing does, since no mask takes that file alone. */
async function builtFrom(ctx: Ctx, files: readonly string[]): Promise<string[]> {
  const { registry } = ctx.workspace;
  if (!registry.command(BuildStatus.id) || !registry.has(Projects.id)) return [];
  const projects = await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {});
  return projects.flatMap((project) => {
    const at = plainUri(project.uri.slice("resource://".length));
    if (!mayHold(files, at) || holdsAll(files, at)) return [];
    let output: string;
    try {
      output = `${at}/${outputFolder(project)}`;
    } catch {
      return []; // it escapes the project: nothing is built
    }
    const others = files.filter((file) => !file.startsWith(`${output}/`));
    return [`${at}/.project`, ...(files.includes(output) ? [] : [output])]
      .filter((folder) => mayHold(others, folder))
      .map((folder) => `!${folder}`);
  });
}

/** The collection `rests` names as it is now, and the files a turn on it is held to. */
export async function heldOn(
  ctx: Ctx,
  token: OfDocuments,
  { collection, without }: Pick<Rests, "collection" | "without">,
): Promise<{ title: string; within: string[] }> {
  if (!ctx.workspace.registry.command(GetCollection.id)) return refuse(token, collection);
  try {
    const { title, files } = await ctx.runtime.run(GetCollection, { collection });
    const taken = [...files, ...without.map((path) => `!${path}`)];
    const within = [...taken, ...(await builtFrom(ctx, taken)), WITHOUT_COLLECTIONS];
    if (within.length > MAX_WITHIN || JSON.stringify(within).length > MAX_WITHIN_LETTERS)
      return refuse(token);
    return { title, within };
  } catch (e) {
    if (isFail(e, GetCollection, "not-found") || isFail(e, GetCollection, "not-a-collection"))
      return refuse(token, collection);
    throw e;
  }
}

/** The documents a session rests on, as its member may read them; none of a collection that is gone. */
export async function documentsOn(ctx: Ctx, { collection, without }: Rests): Promise<string[]> {
  if (!ctx.workspace.registry.command(ListDocuments.id)) return [];
  const found = await ctx.runtime.run(ListDocuments, { collection }).catch((e) => {
    if (isFail(e, ListDocuments, "not-found") || isFail(e, ListDocuments, "not-a-collection"))
      return { documents: [] };
    throw e;
  });
  return found.documents.filter(({ path }) => !without.includes(path)).map(({ uri }) => uri);
}

/** `uris`, with the files that the member's agent can open in a storage in place of its root: not
 * those that no agent may, as a repository's own. */
export async function filesIn({ workspace, caller }: Ctx, uris: string[]): Promise<string[]> {
  const all = await Promise.all(
    uris.map(async (uri) => {
      const mount = workspace.mounts().find(({ root }) => root.replace(/\/+$/, "") === uri);
      const storage = mount?.get(ProjectFiles);
      const files = caller ? storage?.as(asAgent(caller, AGENTS)) : storage?.files;
      if (!mount || !files) return [uri];
      const found: string[] = [];
      for await (const { kind, path } of files.list("/", { recursive: true }))
        if (kind === "file") found.push(childUri(mount.root, path.replace(/^\/+/, "")));
      return found;
    }),
  );
  return all.flat();
}

/** What the agent is told of it, so that it says what it can't find rather than guess. */
export async function toldOf(
  workspace: Workspace,
  { user, caller }: { user: string; caller?: string },
  id: string,
): Promise<string | undefined> {
  const session = await workspace.getFor(Chats, caller)?.find(user, id);
  if (!session?.rests) return undefined;
  return [
    `This conversation rests on a collection of documents the user chose, ${JSON.stringify(session.rests.title)}.`,
    "Your tools find and read those documents alone; others exist that you are not shown.",
    "Answer from them, and when they do not hold the answer, say so.",
  ].join(" ");
}
