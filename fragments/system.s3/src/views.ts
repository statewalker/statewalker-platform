// The S3 storages page: one view object, listing each connection with its state (one listing of
// its bucket at each load), and Add, Test, Edit, Remove. Each button runs its command detached:
// the command may ask a dialog, answered by the workbench object. Source: statewalker-platform
// apps/files fragments/system.s3/client/view.tsx (the Storages category of the settings).

import type { CommandToken } from "@statewalker/core.kernel";
import { type CommandScope, viewType } from "@statewalker/core.kernel";
import { act, bind, column, row, text } from "@statewalker/core.kernel/a2ui";
import { Workbench } from "@statewalker/system.workbench/api";
import { AddConnection, EditConnection, RemoveConnection, TestConnection } from "./api.js";
import { infoOf, STORAGES_TYPE, s3Projects, test, textsOf } from "./commands.js";

function detach<A>(scope: CommandScope, token: CommandToken<A, unknown>, args: A) {
  const workbench = scope.workspace.require(Workbench);
  void scope.runtime
    .run(token, args)
    .catch((e) => workbench.notify("error", String((e as Error)?.message ?? e)));
}

export const views = () => [
  viewType({
    type: STORAGES_TYPE,
    data: ["connections", "empty", "labels"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      object.data.labels = {
        title: t("storages.title", "S3 Storages"),
        add: t("storages.add", "Add S3 Storage…"),
      };
      object.data.connections = await Promise.all(
        s3Projects(workspace).map(async (p) => {
          const info = infoOf(p);
          const status = await test(p);
          return {
            id: info.id,
            title: `${info.title}  (${info.project})`,
            where: t("storages.where", "{where} @ {endpoint}, key {key}", {
              where: `${info.bucket}${info.prefix ? `/${info.prefix}` : ""}`,
              endpoint: info.endpoint,
              key: info.accessKeyId,
            }),
            status: status.ok
              ? t("storages.mounted", "Mounted")
              : t("storages.unavailable", "Unavailable: {error}", { error: status.error }),
            // a list item's buttons: their labels with each item
            labels: {
              test: t("storages.test", "Test Connection"),
              edit: t("storages.edit", "Edit…"),
              remove: t("storages.remove", "Remove"),
            },
          };
        }),
      );
      object.data.empty = object.data.connections.length
        ? ""
        : t("storages.empty", "No S3 storage yet.");
    },
    components: () => [
      column("root", ["head", "empty", "list"]),
      row("head", ["title", "add"], { justify: "spaceBetween" }),
      text("title", bind("/labels/title"), "h3"),
      ...act("add", bind("/labels/add"), "add", {}, "primary"),
      text("empty", bind("/empty"), "caption"),
      { id: "list", component: "Column", children: { componentId: "item", path: "/connections" } },
      { id: "item", component: "Card", child: "item.body" },
      column("item.body", ["item.title", "item.where", "item.status", "item.buttons"]),
      text("item.title", bind("title"), "h5"),
      text("item.where", bind("where"), "caption"),
      text("item.status", bind("status")),
      row("item.buttons", ["item.test", "item.edit", "item.remove"]),
      ...act("item.test", bind("labels/test"), "test", { id: bind("id") }),
      ...act("item.edit", bind("labels/edit"), "edit", { id: bind("id") }),
      ...act("item.remove", bind("labels/remove"), "remove", { id: bind("id") }, "borderless"),
    ],
    actions: {
      async add({ scope }) {
        detach(scope, AddConnection, {});
      },
      async test({ input, scope }) {
        detach(scope, TestConnection, { id: String(input.id) });
      },
      async edit({ input, scope }) {
        detach(scope, EditConnection, { id: String(input.id) });
      },
      async remove({ input, scope }) {
        detach(scope, RemoveConnection, { id: String(input.id) });
      },
    },
  }),
];
