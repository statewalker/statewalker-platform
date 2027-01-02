// The MCP servers view, one per member: the servers for everyone and their own, each with its
// tools and whether they read or write. Add asks in a dialog; its commands run detached, since the
// workbench answers the dialog.

import { type CommandToken, type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AddServer,
  type ConnectionInfo,
  RefreshServer,
  RemoveConnection,
  RemoveServer,
  SaveConnection,
  SERVERS_TYPE,
  ServersChanged,
} from "./api.js";
import { infoOf } from "./commands.js";
import { shown } from "./connections.js";
import { Servers } from "./servers.js";

/** Runs a command as the member whose view it is, and tells them why when it fails. */
function detach<A>(ctx: Ctx, token: CommandToken<A, unknown>, args: A) {
  const { user } = ctx.runtime.principal({ caller: ctx.caller });
  const workbench = ctx.get(Workbench);
  void ctx.runtime
    .run(token, args)
    .catch((e) => workbench.notify("error", String((e as Error)?.message ?? e), { user }));
}

/** What `user` may do here now; undefined once they are no longer a member. */
function levelNow(ctx: Ctx, user: string) {
  try {
    return ctx.runtime.member(user).level;
  } catch {
    return undefined;
  }
}

/** What a connection is, in lines: its tools, what it is held to, what is left out. */
async function linesOf(
  ctx: Ctx,
  { tools, fixed, hidden, restricted }: ConnectionInfo,
): Promise<string> {
  const held = Object.entries(fixed).map(([name, value]) => `${name} ${shown(value)}`);
  const lines = [
    held.length ? await ctx.t("view.fixed", "Only for: {what}", { what: held.join(", ") }) : "",
    tools.length
      ? await ctx.t("view.tools", "Tools: {tools}", { tools: tools.map((t) => t.title).join(", ") })
      : await ctx.t("view.no-tools", "The server no longer has its tools."),
    restricted ? await ctx.t("view.restricted", "Restricted") : "",
    hidden.length
      ? await ctx.t("view.hidden", "Hidden: {fields}", { fields: hidden.join(", ") })
      : "",
  ];
  return lines.filter((l) => l).join(" · ");
}

export const views = () => [
  viewType({
    type: SERVERS_TYPE,
    title: "MCP servers",
    icon: "plug",
    on: [ServersChanged],
    data: ["labels", "add", "empty", "servers"],
    async load({ data, params }, ctx) {
      const user = String(params?.user ?? "");
      const level = levelNow(ctx, user);
      data.labels = {
        intro: await ctx.t(
          "view.intro",
          "Outside servers whose tools your agents use, under your Agent policy settings. What they answer is outside text.",
        ),
        add: await ctx.t("view.add", "Add MCP server…"),
      };
      // who only reads here adds none
      data.add = level === "write" || level === "admin" ? [{}] : [];
      // the runtime loads the view: it reads every server, and shows the member's
      const all = level ? await ctx.get(Servers).list() : [];
      const shown = all.filter((x) => x.user === undefined || x.user === user);
      const buttons = {
        refresh: await ctx.t("view.refresh", "Refresh tools"),
        remove: await ctx.t("view.remove", "Remove"),
        connect: await ctx.t("view.connect", "Connect agents to a part…"),
      };
      const change = await ctx.t("view.change", "Change…");
      data.servers = await Promise.all(
        shown.map(async (server) => {
          const info = infoOf(server);
          const names = (reads: boolean) =>
            info.tools.filter((t) => t.reads === reads).map((t) => t.title);
          const [reads, writes] = [names(true), names(false)];
          const mine = !info.everyone || level === "admin";
          const parts = [
            info.everyone
              ? await ctx.t("view.everyone", "For everyone here")
              : await ctx.t("view.own", "For you alone"),
            ...(info.key ? [await ctx.t("view.key", "with a key")] : []),
            info.address,
          ];
          return {
            id: info.id,
            name: info.name,
            where: parts.join(" · "),
            reads: reads.length
              ? await ctx.t("view.reads", "Reads: {tools}", { tools: reads.join(", ") })
              : "",
            writes: writes.length
              ? await ctx.t("view.writes", "Writes: {tools}", { tools: writes.join(", ") })
              : "",
            left: info.left
              ? await ctx.t("view.left", "Left out, too many tools: {n}", { n: info.left })
              : "",
            given: !info.connections
              ? await ctx.t(
                  "view.all",
                  "Agents have all these tools, for all that the server reaches.",
                )
              : info.connections.length
                ? await ctx.t("view.given", "Agents have these connections alone:")
                : await ctx.t(
                    "view.nothing",
                    "Agents have none of these tools: connect them to a part.",
                  ),
            connections: await Promise.all(
              (info.connections ?? []).map(async (c) => ({
                name: c.name,
                about: await linesOf(ctx, c),
                mine: mine ? [{ id: c.id, server: info.id, change, remove: buttons.remove }] : [],
              })),
            ),
            // a list item's buttons: their labels with each item
            mine: mine ? [{ id: info.id, ...buttons }] : [],
          };
        }),
      );
      data.empty = shown.length ? "" : await ctx.t("view.empty", "No MCP server yet.");
    },
    components: () => [
      column("root", ["intro", "adding", "empty", "list"]),
      text("intro", bind("/labels/intro"), "caption"),
      { id: "adding", component: "Column", children: { componentId: "add", path: "/add" } },
      ...act("add", bind("/labels/add"), "add", {}, "primary"),
      text("empty", bind("/empty"), "caption"),
      { id: "list", component: "Column", children: { componentId: "item", path: "/servers" } },
      column("item", [
        "item.line",
        "item.name",
        "item.where",
        "item.reads",
        "item.writes",
        "item.left",
        "item.given",
        "item.connections",
        "item.mine",
      ]),
      { id: "item.line", component: "Divider" },
      text("item.name", bind("name"), "h5"),
      text("item.where", bind("where"), "caption"),
      text("item.reads", bind("reads")),
      text("item.writes", bind("writes")),
      text("item.left", bind("left"), "caption"),
      text("item.given", bind("given"), "caption"),
      {
        id: "item.connections",
        component: "Column",
        children: { componentId: "connection", path: "connections" },
      },
      column("connection", ["connection.name", "connection.about", "connection.mine"]),
      text("connection.name", bind("name"), "h5"),
      text("connection.about", bind("about")),
      {
        id: "connection.mine",
        component: "Column",
        children: { componentId: "changes", path: "mine" },
      },
      row("changes", ["change", "disconnect"]),
      ...act("change", bind("change"), "connect", { id: bind("id"), server: bind("server") }),
      ...act(
        "disconnect",
        bind("remove"),
        "disconnect",
        { id: bind("id"), server: bind("server") },
        "borderless",
      ),
      { id: "item.mine", component: "Column", children: { componentId: "buttons", path: "mine" } },
      row("buttons", ["connect", "refresh", "remove"]),
      ...act("connect", bind("connect"), "connect", { server: bind("id") }),
      ...act("refresh", bind("refresh"), "refresh", { id: bind("id") }),
      ...act("remove", bind("remove"), "remove", { id: bind("id") }, "borderless"),
    ],
    actions: {
      async add({ ctx }) {
        detach(ctx, AddServer, {});
      },
      async refresh({ input, ctx }) {
        detach(ctx, RefreshServer, { id: String(input.id) });
      },
      async connect({ input, ctx }) {
        const id = input.id === undefined ? {} : { id: String(input.id) };
        detach(ctx, SaveConnection, { server: String(input.server), ...id });
      },
      async disconnect({ input, ctx }) {
        detach(ctx, RemoveConnection, { server: String(input.server), id: String(input.id) });
      },
      async remove({ input, ctx }) {
        detach(ctx, RemoveServer, { id: String(input.id) });
      },
    },
  }),
];
