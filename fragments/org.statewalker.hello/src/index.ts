// The hello fragment (statewalker-root#846): the template application's one fragment, the old
// apps/template's `hello` on the platform. Greet counts each greeting in the fragment's own
// instance; the Hello view greets the name typed in it and shows the count; agents greet through
// MCP. English inline, French in its sidecar.

import { act, bind, column, field, row, text } from "@statewalker/core.a2ui";
import {
  command,
  defineFragment,
  menu,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { Greet, Greetings, HELLO_TYPE, HELLO_VIEW, ID, ShowHello } from "./api.js";
import { type Link, server } from "./server.js";

const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** After a greeting: the Hello view, if open, reads again. */
async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(HELLO_VIEW))
    views.reload(HELLO_VIEW).catch(() => {
      // closed meanwhile
    });
}

const greet = async (f: Link, workspace: Workspace, name: string | undefined) => {
  const answer = await f.server.greet(name ?? "world");
  await refresh(workspace);
  return answer;
};

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Hello",
  requires: [L10n, Views],
  server,
  // its view's tab for the page (client.ts)
  client: { source: "client.ts", components: [] },
  contributes: (f: Link) => [
    command(Greet, async ({ workspace }, { name }) => greet(f, workspace, name), "Greet"),
    command(Greetings, async () => f.server.greetings(), "Greetings"),
    command(
      ShowHello,
      async ({ workspace }) => ({
        surfaceId: await workspace.require(Views).open({ id: HELLO_VIEW, type: HELLO_TYPE }),
      }),
      "Hello",
    ),
    menu(ShowHello, { menu: "view", title: "Hello", group: "5", icon: "globe" }),
    viewType({
      type: HELLO_TYPE,
      fields: ["name"],
      data: ["title", "label", "greetLabel", "count", "countText", "message"],
      async load(object, { workspace }) {
        const t = await textsOf(workspace);
        const { count } = await f.server.greetings();
        object.fields.name ??= "";
        object.data.title = t("view.title", "Hello");
        object.data.label = t("view.field", "Name");
        object.data.greetLabel = t("view.greet", "Greet");
        object.data.count = count;
        object.data.countText = t("view.count", "Greetings counted: {count}", { count });
        object.data.message ??= "";
      },
      // the field's label is a literal from the view copy (sent when the surface opens): bound to
      // `/label`, data only the app writes, it would mark the whole field read-only
      components: (view) => [
        column("root", ["title", "form", "message", "countText"]),
        text("title", bind("/title"), "h4"),
        row("form", ["name", "greet"]),
        field("name", String(view.data.label ?? "Name"), bind("/name")),
        ...act("greet", bind("/greetLabel"), "greet", {}, "primary"),
        text("message", bind("/message")),
        text("countText", bind("/countText"), "caption"),
      ],
      actions: {
        async greet({ object, scope }) {
          const name = String(object.fields.name ?? "").trim();
          const { message } = await scope.runtime.run(Greet, name ? { name } : {});
          object.data.message = message;
        },
      },
    }),
  ],
});
