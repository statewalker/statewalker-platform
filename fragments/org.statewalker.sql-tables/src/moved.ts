// The views of files that are no editors of theirs (a query's tables, a page of queries) follow a file
// that is renamed or moved, as its editors do: each opens at the new place, in the tab that had it.

import { type Ctx, provide, Views, within } from "@statewalker/core.sdk";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { type FileMove, FileMoves } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";

/** The views whose ids are `<prefix>-<user>-<uri>`, both encoded, follow their files; `refOf` is how
 * one is opened. */
export const viewsFollow = (prefix: string, refOf: (uri: string, user: string) => ViewRef) =>
  provide(FileMoves, {
    level: "workspace",
    create: () => {
      const going: Promise<void>[] = [];
      const follow = async ({ workspace }: Ctx, { from, to }: FileMove) => {
        const views = workspace.require(Views);
        for (const id of await views.list()) {
          if (!id.startsWith(`${prefix}-`)) continue;
          const [user = "", uri = ""] = partsOf(id.slice(prefix.length + 1));
          if (!uri || !within(uri, from)) continue;
          const moved = await views.open(refOf(to + uri.slice(from.length), user));
          await workspace.require(Workbench).moved(id, moved);
          views.close(id);
        }
      };
      return {
        moved(move: FileMove, ctx: Ctx) {
          going.push(follow(ctx, move));
        },
        async settled() {
          await Promise.all(going.splice(0));
        },
      };
    },
  });

/** A user and a URI from `<user>-<uri>`: a user's name may hold a "-", an encoded URI begins with its
 * scheme. */
function partsOf(text: string): string[] {
  const at = text.indexOf("resource%3A%2F%2F");
  return at < 1 ? [] : [text.slice(0, at - 1), text.slice(at)].map(decodeURIComponent);
}
