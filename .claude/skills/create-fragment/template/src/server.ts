// The bookmarks fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half. It keeps the bookmarks in its
// declared `state`, announces each change, and answers declared errors as data. It knows no view.

import {
  changed,
  defineServer,
  failed,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type Bookmark, type BookmarkList, type BookmarksApi, BookmarksChanged } from "./api.js";

/** Its stored state: the bookmarks, none at first. */
const state = {
  items: s.array(s.object({ url: s.string(), title: s.string() }), { default: [] }),
};
type Ctx = ServerContext<typeof state>;

const itemsOf = ({ state }: Ctx): Bookmark[] => state.get("items");

function save({ state, emit }: Ctx, items: Bookmark[]): BookmarkList {
  state.put("items", items);
  emit(changed(BookmarksChanged, { items }));
  return { items };
}

const methods = {
  list: (ctx) => ({ items: itemsOf(ctx) }),
  add: (ctx, url: string, title: string) => {
    const items = itemsOf(ctx);
    if (items.some((b) => b.url === url)) return failed("exists", { url });
    return save(ctx, [...items, { url, title }]);
  },
  remove: (ctx, url: string) => {
    const items = itemsOf(ctx);
    if (!items.some((b) => b.url === url)) return failed("not-found", { url });
    return save(
      ctx,
      items.filter((b) => b.url !== url),
    );
  },
} satisfies ServerOf<BookmarksApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
