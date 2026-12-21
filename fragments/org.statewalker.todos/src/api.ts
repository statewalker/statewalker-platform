// The todos fragment's public contract (the assistant application, statewalker/statewalker-root#847),
// in the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012):
// its id, its commands with their title, input and output (in Valibot, plain JSON Schema at run
// time), its adapter, its typed change and its view. Agents list and add; only the user clears.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.todos";

/** The longest todo, in characters. */
export const MAX_TEXT = 200;

const Items = json(
  v.object({
    items: v.pipe(v.array(v.string()), v.description("The todos, oldest first")),
  }),
);

/** The todos, oldest first. An agent's read. */
export const ListTodos = commandToken(`${ID}/list`, {
  title: "List Todos",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: Items,
});
/** Adds a todo (1 to 200 characters, trimmed). An agent's write. */
export const AddTodo = commandToken(`${ID}/add`, {
  title: "Add Todo",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      text: v.pipe(
        v.string(),
        v.regex(/\S/),
        v.maxLength(MAX_TEXT),
        v.description(`The todo (1 to ${MAX_TEXT} characters)`),
      ),
    }),
  ),
  output: Items,
});
/** Clears the list: the user's only (the view's button); no exposure, so no agent gets it. */
export const ClearTodos = commandToken(`${ID}/clear`, {
  title: "Clear Todos",
  input: json(v.strictObject({})),
  output: Items,
});
/** Opens the Todos view. */
export const ShowTodos = commandToken(`${ID}/show`, {
  title: "Todos",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});

/** The todos, as the commands, the view and the assistant's context reach them: the only part of
 * the runtime half that knows the server part. It acts as its caller. */
export interface TodosApi {
  list(): Promise<string[]>;
  /** Adds `text`, trimmed; the todos then. */
  add(text: string): Promise<string[]>;
  /** Clears the list; the todos then (none). */
  clear(): Promise<string[]>;
}
export const Todos = adapterToken<TodosApi>(`${ID}/todos`);

/** The todos changed: one added, or the list cleared. */
export const TodosChanged = changeToken<{ items: string[] }>(`${ID}/changed`);

export const TODOS_VIEW = "todos";
export const TODOS_TYPE = `${ID}/todos`;
