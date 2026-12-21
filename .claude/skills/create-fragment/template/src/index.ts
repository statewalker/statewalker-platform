// The bookmarks fragment's runtime half: its gateway to the server part, one declaration per
// command, its view. Its contributions are data (an array). It never imports ./server.js: the
// host pairs the two halves.

import {
  adapter,
  command,
  defineFragment,
  fail,
  forward,
  isFailed,
  Views,
  via,
  viewType,
} from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddBookmark,
  Bookmarks,
  BookmarksChanged,
  BookmarksView,
  ID,
  ListBookmarks,
  RemoveBookmark,
  ShowBookmarks,
} from "./api.js";

export default defineFragment({
  id: ID,
  title: "Bookmarks",
  requires: [L10n, Views],
  contributes: [
    // the gateway: forwards these methods to the server part, as each call's caller
    adapter(Bookmarks, forward("list", "add", "remove")),

    // a handler: what the command adds to the forward (here, trimming), then the adapter
    command(AddBookmark, async (ctx, { url, title }) => {
      const answer = await ctx.get(Bookmarks).add(url, title.trim());
      if (isFailed(answer)) return fail(AddBookmark, "exists", { url });
      return answer;
    }),
    // pure forwards: no handler, still run here through the adapter, as the caller
    command(ListBookmarks, via(Bookmarks, "list")),
    command(RemoveBookmark, via(Bookmarks, "remove"), { args: ({ url }) => [url] }),
    command(
      ShowBookmarks,
      async (ctx) => ({ surfaceId: await ctx.get(Views).open(BookmarksView) }),
      { menu: { menu: "view", group: "5", icon: "link" } },
    ),

    // the Bookmarks view: one object per runtime; reloads when the bookmarks change
    viewType({
      type: BookmarksView.type,
      title: "Bookmarks",
      icon: "link",
      on: [BookmarksChanged],
      fields: ["url", "name"],
      data: ["labels", "items", "status"],
      async load(object, ctx) {
        object.data.labels = {
          url: await ctx.t("view.url", "Address"),
          name: await ctx.t("view.name", "Title"),
          add: await ctx.t("view.add", "Add"),
          remove: await ctx.t("view.remove", "Remove"),
        };
        object.data.items = (await ctx.get(Bookmarks).list()).items;
        object.data.status ??= "";
        object.fields.url ??= "";
        object.fields.name ??= "";
      },
      components: () => [
        column("root", ["title", "form", "items", "status"]),
        text("title", bind("/title"), "h4"),
        row("form", ["url", "name", "add"]),
        field("url", bind("/labels/url"), bind("/url")),
        field("name", bind("/labels/name"), bind("/name")),
        ...act("add", bind("/labels/add"), "add", {}, "primary"),
        list("items", "item", "/items"),
        row("item", ["item.title", "item.remove"]),
        text("item.title", bind("title")),
        ...act("item.remove", bind("/labels/remove"), "remove", { url: bind("url") }),
        text("status", bind("/status"), "caption"),
      ],
      actions: {
        /** Adds the bookmark typed; a refusal shows why. */
        async add({ object, ctx }) {
          const r = await ctx.command(AddBookmark).settle({
            url: String(object.fields.url),
            title: String(object.fields.name),
          });
          object.data.status = "value" in r ? "" : r.error.message;
        },
        /** Removes the bookmark of the row's `url`. */
        async remove({ object, input, ctx }) {
          const r = await ctx.command(RemoveBookmark).settle({ url: String(input.url) });
          object.data.status = "value" in r ? "" : r.error.message;
        },
      },
    }),
  ],
});
