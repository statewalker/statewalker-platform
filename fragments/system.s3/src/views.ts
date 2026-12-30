// The S3 storages page: one view object, listing each connection with its state (one listing of
// its bucket at each load), and Add, Test, Edit, Remove. Each button runs its command detached:
// the command may ask a dialog, answered by the workbench object. Its tab's title and icon are its
// view type's; it reloads when the storages change (`StoragesChanged`). Source: statewalker-platform
// apps/files fragments/system.s3/client/view.tsx (the Storages category of the settings).

import { type CommandToken, type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { FilesRefreshed } from "@statewalker/system.explorer/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AddConnection,
  EditConnection,
  RemoveConnection,
  STORAGES_TYPE,
  StoragesChanged,
  TestConnection,
} from "./api.js";
import { infoOf, s3Projects, test } from "./commands.js";
import { explain } from "./reasons.js";

function detach<A>(ctx: Ctx, token: CommandToken<A, unknown>, args: A) {
  const workbench = ctx.get(Workbench);
  void ctx.runtime
    .run(token, args)
    .catch((e) => workbench.notify("error", String((e as Error)?.message ?? e)));
}

export const views = () => [
  viewType({
    type: STORAGES_TYPE,
    // its tab (no client half: the hub sends it with the surface)
    title: "S3 Storages",
    icon: "cloud",
    on: [StoragesChanged, FilesRefreshed],
    data: ["connections", "empty", "labels"],
    async load(object, ctx) {
      object.data.labels = {
        title: await ctx.t("storages.title", "S3 Storages"),
        add: await ctx.t("storages.add", "Add S3 Storage…"),
      };
      object.data.connections = await Promise.all(
        s3Projects(ctx.workspace).map(async (p) => {
          const info = infoOf(p);
          const status = await test(p);
          const why = status.ok ? "" : await explain(ctx, info, status.error);
          return {
            id: info.id,
            title: `${info.title}  (${info.project})`,
            where: await ctx.t("storages.where", "{where} @ {endpoint}, key {key}", {
              where: `${info.bucket}${info.prefix ? `/${info.prefix}` : ""}`,
              endpoint: info.endpoint,
              key: info.accessKeyId,
            }),
            status: status.ok
              ? await ctx.t("storages.mounted", "Mounted")
              : await ctx.t("storages.unavailable", "Unavailable: {error}", {
                  error: why,
                }),
            // what S3 said, for who runs it, when it was put in other words
            detail: !status.ok && why !== status.error ? status.error : "",
            // a list item's buttons: their labels with each item
            labels: {
              test: await ctx.t("storages.test", "Test Connection"),
              edit: await ctx.t("storages.edit", "Edit…"),
              remove: await ctx.t("storages.remove", "Remove"),
            },
          };
        }),
      );
      object.data.empty = object.data.connections.length
        ? ""
        : await ctx.t("storages.empty", "No S3 storage yet.");
    },
    components: () => [
      column("root", ["head", "empty", "list"]),
      row("head", ["title", "add"], { justify: "spaceBetween" }),
      text("title", bind("/labels/title"), "h3"),
      ...act("add", bind("/labels/add"), "add", {}, "primary"),
      text("empty", bind("/empty"), "caption"),
      { id: "list", component: "Column", children: { componentId: "item", path: "/connections" } },
      column("item", [
        "item.line",
        "item.title",
        "item.where",
        "item.status",
        "item.detail",
        "item.buttons",
      ]),
      { id: "item.line", component: "Divider" },
      text("item.title", bind("title"), "h5"),
      text("item.where", bind("where"), "caption"),
      text("item.status", bind("status")),
      text("item.detail", bind("detail"), "caption"),
      row("item.buttons", ["item.test", "item.edit", "item.remove"]),
      ...act("item.test", bind("labels/test"), "test", { id: bind("id") }),
      ...act("item.edit", bind("labels/edit"), "edit", { id: bind("id") }),
      ...act("item.remove", bind("labels/remove"), "remove", { id: bind("id") }, "borderless"),
    ],
    actions: {
      async add({ ctx }) {
        detach(ctx, AddConnection, {});
      },
      async test({ input, ctx }) {
        detach(ctx, TestConnection, { id: String(input.id) });
      },
      async edit({ input, ctx }) {
        detach(ctx, EditConnection, { id: String(input.id) });
      },
      async remove({ input, ctx }) {
        detach(ctx, RemoveConnection, { id: String(input.id) });
      },
    },
  }),
];
