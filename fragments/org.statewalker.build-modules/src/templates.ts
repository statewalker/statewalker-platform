// The application to start from (statewalker/statewalker-root#1234): a page in React and Tailwind
// that keeps its rows with a script behind it. Its parts are few and small, for a person or an agent
// to go on from: its colours have names, its controls are files of its own, and `AGENTS.md` says
// what goes where.

import type { ProjectTemplateSpec } from "@statewalker/fragment.build/api";
import { ID } from "./api.js";

/** The nature of a project with scripts (org.statewalker.scripts): what is behind the page. */
const SCRIPTS = "org.statewalker.scripts";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** `text` as HTML shows it. */
const shown = (text: string) => text.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`);

const app: ProjectTemplateSpec = {
  id: `${ID}/app`,
  title: "App",
  description: "a page in React that keeps its data in a table",
  order: 22,
  natures: [ID, SCRIPTS],
  open: "src/app.tsx",
  files: (name) => ({
    ".project/manifest.json": json({
      name,
      natures: [SCRIPTS],
      builders: [{ id: ID, include: ["index.html", "src"] }],
      scripts: { triggers: [{ file: "server/api.ts", on: "http" }] },
    }),
    "package.json": json({
      private: true,
      type: "module",
      dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
    }),
    "AGENTS.md": `# How this application is made

A page in React, and a script behind it that keeps the data. There is no install step and no
bundler: each file of \`src\` is built by itself when it is saved, and the open preview shows it.

- \`index.html\` and \`src/\` are the page, all that a visitor's browser gets. \`src/app.tsx\` is what it shows.
- \`src/ui/\` holds the controls: Button, Input, Checkbox, Card. Use them before you write another; a new
  one is a small file beside them.
- \`src/api.ts\` is the only file that asks the script. \`src/task.ts\` says what a row is, for both sides.
- \`server/api.ts\` answers \`/api/…\`, one line a route in ROUTES. \`server/tables.ts\` is the schema: to
  change a table, add a statement at the end of STEPS, and leave those that are there.
- What is in \`server/\` never reaches the browser. Check there what the page sends: anyone can send anything.

Rules:

- Style with Tailwind classes, written whole: a class put together from parts (\`"p-" + n\`) is not found.
- Use the named colours of \`src/styles.css\` (\`bg-card\`, \`text-muted-foreground\`, \`bg-primary\`), never
  \`bg-white\` or \`text-black\`: each has a value for light and one for dark.
- Start from a phone's width, then add \`sm:\` and \`md:\` for more room.
- Name what you export (\`export function Name\`). In this project a default export makes a file a script
  that runs on the server, and only \`server/api.ts\` is one.
- Import your own files with their ending (\`./app.tsx\`). A new package goes in \`package.json\` with its
  version; it has to run in a browser.
- Every control has a name that a screen reader can say, and each list says something when it is empty.
`,
    "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>${shown(name)}</title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><rect width='16' height='16' rx='4' fill='royalblue'/></svg>">
    <link rel="stylesheet" href="./src/styles.css">
    <script type="module" src="./src/main.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`,
    "src/styles.css": `@import "tailwindcss";

/* The colours, by what they are for: the first value for a light page, the second for a dark one. */
:root {
  color-scheme: light dark;
  --background: light-dark(oklch(0.985 0.002 250), oklch(0.17 0.01 265));
  --foreground: light-dark(oklch(0.21 0.02 265), oklch(0.96 0.005 265));
  --card: light-dark(oklch(1 0 0), oklch(0.22 0.012 265));
  --muted: light-dark(oklch(0.955 0.005 250), oklch(0.29 0.012 265));
  --muted-foreground: light-dark(oklch(0.48 0.02 260), oklch(0.75 0.015 260));
  --border: light-dark(oklch(0.9 0.008 255), oklch(0.36 0.015 265));
  --primary: light-dark(oklch(0.48 0.19 265), oklch(0.78 0.11 265));
  --primary-foreground: light-dark(oklch(0.99 0 0), oklch(0.2 0.04 265));
  --destructive: light-dark(oklch(0.52 0.2 27), oklch(0.76 0.14 22));
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-border: var(--border);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-destructive: var(--destructive);
}

@layer base {
  * {
    @apply border-border outline-primary;
  }
  body {
    @apply bg-background text-foreground antialiased;
  }
}
`,
    "src/main.tsx": `import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
`,
    "src/app.tsx": `import { type FormEvent, useEffect, useState } from "react";
import { addTask, listTasks, removeTask, setDone } from "./api.ts";
import type { Task } from "./task.ts";
import { Button } from "./ui/button.tsx";
import { Card } from "./ui/card.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import { Input } from "./ui/input.tsx";

export function App() {
  const [tasks, setTasks] = useState<Task[]>();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");

  /** Does it, then shows the tasks as they are now; or says why not. */
  const act = async (work?: Promise<unknown>) => {
    try {
      await work;
      setTasks(await listTasks());
      setProblem("");
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    }
  };
  useEffect(() => {
    act();
  }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() && (await act(addTask(text.trim())))) setText("");
  };
  const left = tasks?.filter((task) => !task.done).length ?? 0;

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-8 sm:py-16">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">${shown(name).replace(/[{}]/g, (c) => `{"${c}"}`)}</h1>
        <p className="text-muted-foreground">{tasks ? left + " left to do" : "Loading…"}</p>
      </header>

      <form onSubmit={add} className="flex gap-2">
        <Input
          aria-label="A new task"
          placeholder="What is to be done?"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" disabled={!text.trim()}>
          Add
        </Button>
      </form>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}

      {tasks && (
        <Card>
          {tasks.length ? (
            <ul className="divide-y">
              {tasks.map((task) => (
                <li key={task.id} className="flex items-center gap-3 px-4 py-2">
                  <label className="flex min-w-0 flex-1 items-center gap-3 py-1">
                    <Checkbox
                      checked={task.done}
                      onChange={(event) => act(setDone(task.id, event.target.checked))}
                    />
                    <span
                      className={
                        task.done ? "break-words text-muted-foreground line-through" : "break-words"
                      }
                    >
                      {task.text}
                    </span>
                  </label>
                  <Button
                    kind="quiet"
                    aria-label={"Delete " + task.text}
                    onClick={() => act(removeTask(task.id))}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-10 text-center text-muted-foreground">
              Nothing to do yet. Add the first task above.
            </p>
          )}
        </Card>
      )}
    </main>
  );
}
`,
    "src/task.ts": `/** A row of the table "tasks", as the page and the script behind it know it. */
export interface Task {
  id: number;
  text: string;
  done: boolean;
}
`,
    "src/api.ts": `// What the page asks of the script behind it (server/api.ts).
import type { Task } from "./task.ts";

async function ask<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch("api/" + path, {
    method,
    ...(body && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const answer = await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(answer?.error ?? "The server answered " + response.status);
  return answer as T;
}

export const listTasks = () => ask<Task[]>("GET", "tasks");
export const addTask = (text: string) => ask<Task>("POST", "tasks", { text });
export const setDone = (id: number, done: boolean) => ask<Task>("PUT", "tasks/" + id, { done });
export const removeTask = (id: number) => ask<Task>("DELETE", "tasks/" + id);
`,
    "src/ui/button.tsx": `import type { ComponentProps } from "react";

const KINDS = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  outline: "border bg-card hover:bg-muted",
  quiet: "text-muted-foreground hover:bg-muted hover:text-foreground",
};

export function Button({
  kind = "primary",
  type = "button",
  className = "",
  ...props
}: ComponentProps<"button"> & { kind?: keyof typeof KINDS }) {
  return (
    <button
      type={type}
      className={
        "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-50 " +
        KINDS[kind] +
        " " +
        className
      }
      {...props}
    />
  );
}
`,
    "src/ui/input.tsx": `import type { ComponentProps } from "react";

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return (
    <input
      className={
        "h-10 w-full min-w-0 rounded-lg border bg-card px-3 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 " +
        className
      }
      {...props}
    />
  );
}
`,
    "src/ui/checkbox.tsx": `import type { ComponentProps } from "react";

export function Checkbox({ className = "", ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      className={"size-5 shrink-0 cursor-pointer accent-primary " + className}
      {...props}
    />
  );
}
`,
    "src/ui/card.tsx": `import type { ComponentProps } from "react";

export function Card({ className = "", ...props }: ComponentProps<"section">) {
  return (
    <section
      className={"overflow-hidden rounded-xl border bg-card shadow-sm " + className}
      {...props}
    />
  );
}
`,
    "server/tables.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

type Sql = ScriptContext["sql"];

/** The schema, step by step: each statement is run once, in this order. */
const STEPS = [
  "create table if not exists tasks (id integer primary key, text text not null, done integer not null default 0)",
];

/** Brings the tables to the last step. */
export async function prepare(sql: Sql) {
  await sql("create table if not exists schema_steps (step integer primary key)");
  const [{ done }] = await sql<{ done: number }>("select count(*) as done from schema_steps");
  for (let step = done; step < STEPS.length; step++)
    await sql.batch([STEPS[step], ["insert or ignore into schema_steps values (?)", step]]);
}
`,
    "server/api.ts": `// What answers the page: each path is one entry of ROUTES.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import type { Task } from "../src/task.ts";
import { prepare } from "./tables.ts";

type Sql = ScriptContext["sql"];
type Asked = { id: number; body: Record<string, unknown> };

const rows = async (sql: Sql, statement: string, ...values: (string | number)[]) =>
  (await sql<{ id: number; text: string; done: number }>(statement, ...values)).map(
    (row): Task => ({ ...row, done: !!row.done }),
  );
const one = async (found: Promise<Task[]>) => (await found)[0];

const ROUTES: Record<string, (sql: Sql, asked: Asked) => Promise<unknown>> = {
  "GET /api/tasks": (sql) => rows(sql, "select * from tasks order by done, id"),
  "POST /api/tasks": async (sql, { body }) =>
    typeof body.text === "string" && body.text.trim() && body.text.length <= 500
      ? one(rows(sql, "insert into tasks (text) values (?) returning *", body.text.trim()))
      : refuse(400, "A task needs a text, of 500 characters at most"),
  "PUT /api/tasks/:id": (sql, { id, body }) =>
    one(rows(sql, "update tasks set done = ? where id = ? returning *", body.done ? 1 : 0, id)),
  "DELETE /api/tasks/:id": (sql, { id }) =>
    one(rows(sql, "delete from tasks where id = ? returning *", id)),
};

export default async (request: Request, { sql }: ScriptContext) => {
  const { pathname } = new URL(request.url);
  const [, path, id] = /^(.*?)(?:\\/(\\d+))?$/.exec(pathname) ?? [];
  const route = request.method + " " + path + (id ? "/:id" : "");
  const answer = Object.hasOwn(ROUTES, route) ? ROUTES[route] : undefined;
  if (!answer) return refuse(404, "Nothing at " + request.method + " " + pathname);
  const body = /^P/.test(request.method) ? await request.json().catch(() => null) : {};
  if (typeof body !== "object" || !body) return refuse(400, "The body is not a JSON object");
  await prepare(sql);
  const found = await answer(sql, { id: Number(id), body });
  if (found instanceof Response) return found;
  return found ? Response.json(found) : refuse(404, "It is not there any more");
};

const refuse = (status: number, error: string) => Response.json({ error }, { status });
`,
  }),
};

export const TEMPLATES = [app];
