// The todos commands, for the view's buttons, the menu, agents (MCP) and the JSON API alike.

import { command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddTodo,
  ClearTodos,
  ID,
  ListTodos,
  MAX_TEXT,
  ShowTodos,
  TODOS_TYPE,
  TODOS_VIEW,
} from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** After a change: the Todos view, if open, reads again. */
async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(TODOS_VIEW)) void views.reload(TODOS_VIEW).catch(() => {});
}

export const commands = (f: Link) => [
  command(ListTodos, async () => ({ items: await f.server.list() }), "List Todos"),
  command(
    AddTodo,
    async (scope, { text }) => {
      const todo = String(text ?? "").trim();
      if (!todo || todo.length > MAX_TEXT) {
        const t = await textsOf(scope.workspace);
        throw new Error(
          t("error.text", "A todo of 1 to {max} characters", { max: String(MAX_TEXT) }),
        );
      }
      const items = await f.server.add(todo);
      await refresh(scope.workspace);
      return { items };
    },
    "Add Todo",
  ),
  command(
    ClearTodos,
    async (scope) => {
      const items = await f.server.clear();
      await refresh(scope.workspace);
      return { items };
    },
    "Clear Todos",
  ),
  command(
    ShowTodos,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: TODOS_VIEW, type: TODOS_TYPE }),
    }),
    "Todos",
  ),
];

export const menus = () => [
  menu(ShowTodos, { menu: "view", title: "Todos", group: "5", icon: "list" }),
];
