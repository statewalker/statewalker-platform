// The S3 storages page: one view object, listing each connection with its state (one listing of
// its bucket at each load), and Add, Test, Edit, Remove. Each button runs its command detached:
// the command may ask a dialog, answered by the workbench object. Source: statewalker-platform
// apps/files fragments/s3/client/view.tsx (the Storages category of the settings).

import { act, bind, column, row, text } from "../../src/a2ui/messages.ts";
import { type CommandScope, viewType } from "../../src/model/fragment.ts";
import type { CommandToken } from "../../src/model/tokens.ts";
import { Workbench } from "../workbench/api.ts";
import { AddConnection, EditConnection, RemoveConnection, TestConnection } from "./api.ts";
import { infoOf, STORAGES_TYPE, s3Projects, test } from "./commands.ts";

function detach<A>(scope: CommandScope, token: CommandToken<A, unknown>, args: A) {
  const workbench = scope.workspace.require(Workbench);
  void scope.runtime
    .run(token, args)
    .catch((e) => workbench.notify("error", String((e as Error)?.message ?? e)));
}

export const views = () => [
  viewType({
    type: STORAGES_TYPE,
    data: ["connections", "empty"],
    async load(object, { workspace }) {
      object.data.connections = await Promise.all(
        s3Projects(workspace).map(async (p) => {
          const info = infoOf(p);
          const status = await test(p);
          return {
            id: info.id,
            title: `${info.title}  (${info.project})`,
            where: `${info.bucket}${info.prefix ? `/${info.prefix}` : ""} @ ${info.endpoint}, key ${info.accessKeyId}`,
            status: status.ok ? "Mounted" : `Unavailable: ${status.error}`,
          };
        }),
      );
      object.data.empty = object.data.connections.length ? "" : "No S3 storage yet.";
    },
    components: () => [
      column("root", ["head", "empty", "list"]),
      row("head", ["title", "add"], { justify: "spaceBetween" }),
      text("title", "S3 Storages", "h3"),
      ...act("add", "Add S3 Storage…", "add", {}, "primary"),
      text("empty", bind("/empty"), "caption"),
      { id: "list", component: "Column", children: { componentId: "item", path: "/connections" } },
      { id: "item", component: "Card", child: "item.body" },
      column("item.body", ["item.title", "item.where", "item.status", "item.buttons"]),
      text("item.title", bind("title"), "h5"),
      text("item.where", bind("where"), "caption"),
      text("item.status", bind("status")),
      row("item.buttons", ["item.test", "item.edit", "item.remove"]),
      ...act("item.test", "Test Connection", "test", { id: bind("id") }),
      ...act("item.edit", "Edit…", "edit", { id: bind("id") }),
      ...act("item.remove", "Remove", "remove", { id: bind("id") }, "borderless"),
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
