// The todos fragment's public contract, in the fragment declaration API: its id, its commands with
// their title, input and output (in core.sdk's schema API, plain JSON Schema as they are), its
// adapter, its typed change and its view. Every key is built by `declare(ID)` from the id written
// once. Agents list, add and finish; only the user clears.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.todos";
const { command, adapter, change, viewObject } = declare(ID);

/** The longest todo, in characters. */
export const MAX_TEXT = 200;

const ItemsSchema = s.object({
  items: s.array(s.string(), { description: "The todos still to do, oldest first" }),
  done: s.optional(
    s.array(s.string(), {
      description: "The finished ones, the last finished first; absent: none",
    }),
  ),
});

/** The longest list of finished todos kept: the oldest finished go first. */
export const MAX_DONE = 50;

/** The todos to do, oldest first, and the finished ones. */
export type TodoList = Infer<typeof ItemsSchema>;

/** The todos, oldest first. An agent's read. */
export const ListTodos = command("list", {
  title: "List Todos",
  description: "Lists the todos: those still to do, and the last finished ones.",
  categories: ["Notes"],
  tags: ["todos.read"],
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
  categories: ["Notes"],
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
/** Finishes a todo, or puts a finished one back among those to do. An agent's write. */
export const FinishTodo = command("finish", {
  title: "Finish Todo",
  description:
    "Marks a todo as done: it leaves the list of those to do. With done: false, a finished one goes back to that list.",
  categories: ["Notes"],
  tags: ["todos.write"],
  keywords: ["task", "to-do", "done", "complete", "check off", "tick", "reopen"],
  expose: ["agent", "mcp"],
  input: {
    text: s.string({ description: "The todo's text, as the list gives it" }),
    done: s.optional(s.boolean({ description: "false: not done after all (true when absent)" })),
  },
  output: ItemsSchema,
  errors: {
    "no-such-todo": s.object(
      { text: s.string() },
      { description: 'The list has no todo "{text}"' },
    ),
  },
});
/** Clears the list, or its finished ones alone: the user's only (the view's buttons); no exposure, so
 * no agent gets it. */
export const ClearTodos = command("clear", {
  title: "Clear Todos",
  categories: ["Notes"],
  tags: ["todos.write"],
  input: {
    finished: s.optional(s.boolean({ description: "true: the finished ones alone" })),
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: ItemsSchema,
});
/** Puts back what a clear took, before what was added since: its notice's Undo. The user's only. */
export const RestoreTodos = command("restore", {
  title: "Restore Todos",
  categories: ["Notes"],
  tags: ["todos.write"],
  input: {
    items: s.array(s.string(), { description: "The todos that were still to do" }),
    done: s.array(s.string(), { description: "Those that were finished" }),
  },
  output: ItemsSchema,
});
/** Opens the Todos view. */
export const ShowTodos = command("show", {
  title: "Todos",
  categories: ["Notes"],
  tags: ["todos", "notes"],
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
  /** The finished ones, the last finished first. */
  finished(): Promise<string[]>;
  /** Marks `text` as done, or (`done` false) as still to do; the todos to do then. The declared
   * error when the list it leaves has no such todo. */
  finish(text: string, done: boolean): Promise<string[] | Failed<"no-such-todo", { text: string }>>;
  /** Clears both lists, or (`finished`) the finished ones alone: what it took. */
  clear(finished: boolean): Promise<{ items: string[]; done: string[] }>;
  /** Puts `items` and `done` back before those there are; the todos then. */
  restore(items: string[], done: string[]): Promise<string[]>;
}
export const Todos = adapter<TodosApi>("todos");

/** The todos changed: one added or finished, or the list cleared. */
export const TodosChanged = change<TodoList>("changed");

/** The Todos view's object (one per runtime) and its type. */
export const TodosView = viewObject("todos");
export const TODOS_VIEW = TodosView.id;
export const TODOS_TYPE = TodosView.type;
