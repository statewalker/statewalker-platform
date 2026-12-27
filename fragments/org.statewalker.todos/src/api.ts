// The todos fragment's public contract, in the fragment declaration API: its id, its commands with
// their title, input and output (in core.sdk's schema API, plain JSON Schema as they are), its
// adapter, its typed change and its view. Every key is built by `declare(ID)` from the id written
// once. Agents list and add; only the user clears.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.todos";
const { command, adapter, change, viewObject } = declare(ID);

/** The longest todo, in characters. */
export const MAX_TEXT = 200;

const ItemsSchema = s.object({
  items: s.array(s.string(), { description: "The todos, oldest first" }),
});

/** The todos, oldest first. */
export type TodoList = Infer<typeof ItemsSchema>;

/** The todos, oldest first. An agent's read. */
export const ListTodos = command("list", {
  title: "List Todos",
  description: "Lists the todos.",
  categories: ["Todos"],
  tags: ["todos.inspect"],
  keywords: ["tasks", "to-do", "plan"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: ItemsSchema,
});
/** Adds a todo (1 to 200 characters, trimmed). An agent's write. */
export const AddTodo = command("add", {
  title: "Add Todo",
  description: "Adds a todo.",
  categories: ["Todos"],
  tags: ["todos.write"],
  keywords: ["task", "to-do", "remember", "reminder", "create"],
  expose: ["agent", "mcp"],
  input: {
    text: s.string({
      pattern: /\S/,
      maxLength: MAX_TEXT,
      description: `The todo (1 to ${MAX_TEXT} characters)`,
    }),
  },
  output: ItemsSchema,
});
/** Clears the list: the user's only (the view's button); no exposure, so no agent gets it. */
export const ClearTodos = command("clear", {
  title: "Clear Todos",
  input: {},
  output: ItemsSchema,
});
/** Opens the Todos view. */
export const ShowTodos = command("show", {
  title: "Todos",
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});

/** The todos, as the commands, the view and the assistant's context reach them: the only part of
 * the runtime half that knows the server part. It acts as its caller. The server part's methods
 * are checked against it (`ServerOf<TodosApi>`, src/server.ts). */
export interface TodosApi {
  list(): Promise<string[]>;
  /** Adds `text`, trimmed; the todos then. */
  add(text: string): Promise<string[]>;
  /** Clears the list; the todos then (none). */
  clear(): Promise<string[]>;
}
export const Todos = adapter<TodosApi>("todos");

/** The todos changed: one added, or the list cleared. */
export const TodosChanged = change<TodoList>("changed");

/** The Todos view's object (one per runtime) and its type. */
export const TodosView = viewObject("todos");
export const TODOS_VIEW = TodosView.id;
export const TODOS_TYPE = TodosView.type;
