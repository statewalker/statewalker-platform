// What a session rests on (statewalker/statewalker-root#1195): a collection of documents, without
// those its member unchecked. The collection's file is read again at each turn, as the member, and
// the turn's agent is held to it by its token: no instruction to the agent holds it.

import { type Ctx, fail, isFail, type Workspace } from "@statewalker/core.sdk";
import { MAX_WITHIN, MAX_WITHIN_LETTERS } from "@statewalker/core.sdk/access";
import { GetCollection, ListDocuments, SUFFIX } from "@statewalker/fragment.collections/api";
import { Chats, type NewSession, type RestOn, type Rests, type SendMessage } from "./api.js";

type OfDocuments = typeof NewSession | typeof RestOn | typeof SendMessage;

/** No agent held to a collection reaches a collection's file, whatever its own one takes: it would
 * choose there what its next turn is held to. */
const NO_COLLECTIONS = `!**/*${SUFFIX}`;

/** Fails `token` the same way for each: they declare the same errors. */
const refuse = (token: OfDocuments, collection?: string): never =>
  collection === undefined
    ? fail(token as typeof RestOn, "too-many", {})
    : fail(token as typeof RestOn, "no-collection", { collection });

/** The collection `rests` names as it is now, and the files a turn on it is held to. */
export async function heldOn(
  ctx: Ctx,
  token: OfDocuments,
  { collection, without }: Pick<Rests, "collection" | "without">,
): Promise<{ title: string; within: string[] }> {
  if (!ctx.workspace.registry.command(GetCollection.id)) return refuse(token, collection);
  try {
    const { title, files } = await ctx.runtime.run(GetCollection, { collection });
    const within = [...files, ...without.map((path) => `!${path}`), NO_COLLECTIONS];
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
