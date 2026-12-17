// The hello commands: for the view's button, the menu, agents (MCP) and the JSON API alike.

import { command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { CountGreetings, Greet, HELLO_TYPE, HELLO_VIEW, ID, MAX_NAME, ShowHello } from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

export const commands = (f: Link) => [
  command(
    Greet,
    async (scope, { name }) => {
      const t = await textsOf(scope.workspace);
      const who = String(name ?? "").trim();
      if (!who || who.length > MAX_NAME)
        throw new Error(
          t("error.name", "A name of 1 to {max} characters", { max: String(MAX_NAME) }),
        );
      const count = await f.server.greet(who);
      const greeting = String((await f.setting(scope.workspace, "greeting")) ?? "Hello");
      // the view, if open, shows the new count
      const views = scope.workspace.require(Views);
      if ((await views.list()).includes(HELLO_VIEW)) void views.reload(HELLO_VIEW).catch(() => {});
      return { message: `${greeting}, ${who}!`, count };
    },
    "Greet",
  ),
  command(CountGreetings, async () => f.server.greetings(), "Greetings"),
  command(
    ShowHello,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: HELLO_VIEW, type: HELLO_TYPE }),
    }),
    "Hello",
  ),
];

export const menus = () => [
  menu(ShowHello, { menu: "view", title: "Hello", group: "5", icon: "info" }),
];
