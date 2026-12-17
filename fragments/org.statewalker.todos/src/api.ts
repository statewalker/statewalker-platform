// The todos fragment's public contract: its id, its commands and its view (the assistant
// application, statewalker/statewalker-root#847). Agents list and add; only the user clears.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.todos";

/** The longest todo, in characters. */
export const MAX_TEXT = 200;

/** The todos, oldest first. An agent's read. */
export const ListTodos = commandToken<Record<string, never>, { items: string[] }>(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});
/** Adds a todo (1 to 200 characters). An agent's write. */
export const AddTodo = commandToken<{ text: string }, { items: string[] }>(`${ID}/add`, {
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: { text: { type: "string", description: "The todo (1 to 200 characters)" } },
    required: ["text"],
    additionalProperties: false,
  },
});
/** Clears the list: the user's only (the view's button); no exposure, so no agent gets it. */
export const ClearTodos = commandToken<Record<string, never>, { items: string[] }>(`${ID}/clear`);
/** Opens the Todos view. */
export const ShowTodos = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

export const TODOS_VIEW = "todos";
export const TODOS_TYPE = `${ID}/todos`;
