// The projects of scripts to start from: a page with a schedule and the table they share, and a small
// API (statewalker/statewalker-root#1143, point 24; statewalker/statewalker-root#1168).

import type { ProjectTemplateSpec } from "@statewalker/fragment.build/api";
import { ID, NOTES_TEMPLATE } from "./api.js";
import { AI_TEMPLATES } from "./templates-ai.js";

const manifestOf = (name: string, triggers: object[]) =>
  `${JSON.stringify({ name, natures: [ID], scripts: { triggers } }, null, 2)}\n`;

const notes: ProjectTemplateSpec = {
  id: NOTES_TEMPLATE,
  title: "Scripts",
  description: "a page, a schedule and the table they share",
  order: 40,
  natures: [ID],
  open: "main.ts",
  files: (name) => ({
    ".project/manifest.json": manifestOf(name, [
      { file: "main.ts", on: "http" },
      { file: "digest.ts", on: "schedule", every: "0 8 * * *" },
    ]),
    "notes.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export interface Note {
  text: string;
  at: number;
}

/** The notes kept since \`since\`, the newest first. */
export async function notesSince(sql: ScriptContext["sql"], since = 0): Promise<Note[]> {
  await sql("create table if not exists notes (text text not null, at integer not null)");
  return await sql<Note>("select text, at from notes where at > ? order by at desc", since);
}
`,
    "main.ts": `// The project's page: what it is asked, it answers.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import { notesSince } from "./notes.ts";

export default async (request: Request, { sql }: ScriptContext) => {
  const notes = await notesSince(sql);
  if (request.method === "POST") {
    const text = String((await request.formData()).get("text") ?? "").trim();
    if (text) await sql("insert into notes values (?, ?)", text, Date.now());
    return new Response(null, { status: 303, headers: { location: "/" } });
  }
  return new Response(
    \`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Notes</title>
<style>body { font: 16px system-ui; margin: 2rem auto; max-width: 40rem; padding: 0 1rem }</style>
<h1>Notes</h1>
<form method="post">
  <input name="text" aria-label="A note" placeholder="A note" required>
  <button>Add</button>
</form>
<ul>\${notes.map(({ text }) => \`<li>\${safe(text)}</li>\`).join("")}</ul>\`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
};

const safe = (text: string) => text.replace(/[&<]/g, (c) => \`&#\${c.charCodeAt(0)};\`);
`,
    "digest.ts": `// What its schedule runs, once someone starts it in the Scripts view: the notes added since.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import { notesSince } from "./notes.ts";

export default async (
  input: { lastRunAt?: number | null } | undefined,
  { sql, blobs }: ScriptContext,
) => {
  const added = await notesSince(sql, input?.lastRunAt ?? 0);
  console.log("New notes:", added.length);
  await blobs.put("digest.txt", added.map(({ text }) => text).join("\\n"));
  return added.map(({ text }) => text);
};
`,
  }),
};

const api: ProjectTemplateSpec = {
  id: `${ID}/api`,
  title: "Small API",
  description: "requests answered with JSON, kept in a table",
  order: 30,
  natures: [ID],
  open: "main.ts",
  files: (name) => ({
    ".project/manifest.json": manifestOf(name, [{ file: "main.ts", on: "http" }]),
    "tasks.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

type Sql = ScriptContext["sql"];

export interface Task {
  id: number;
  text: string;
  done: number;
}

const COLUMNS = "id, text, done";

/** The table of tasks, made when it is not there. */
export async function tasksIn(sql: Sql) {
  await sql(
    "create table if not exists tasks (id integer primary key, text text not null, done integer not null default 0)",
  );
  const one = async (rows: Promise<Task[]>) => (await rows)[0];
  return {
    all: () => sql<Task>(\`select \${COLUMNS} from tasks order by id\`),
    get: (id: number) => one(sql<Task>(\`select \${COLUMNS} from tasks where id = ?\`, id)),
    add: (text: string) =>
      one(sql<Task>(\`insert into tasks (text) values (?) returning \${COLUMNS}\`, text)),
    set: (id: number, done: boolean) =>
      one(
        sql<Task>(\`update tasks set done = ? where id = ? returning \${COLUMNS}\`, done ? 1 : 0, id),
      ),
    remove: (id: number) =>
      one(sql<Task>(\`delete from tasks where id = ? returning \${COLUMNS}\`, id)),
  };
}
`,
    "main.ts": `// The project's API: what it is asked, it answers with JSON. Each path is one entry of ROUTES.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import { tasksIn } from "./tasks.ts";

type Tasks = Awaited<ReturnType<typeof tasksIn>>;
type Answer = (tasks: Tasks, given: { id: number; body: Record<string, unknown> }) => unknown;

const ROUTES: Record<string, Answer> = {
  "GET /tasks": (tasks) => tasks.all(),
  "GET /tasks/:id": (tasks, { id }) => tasks.get(id),
  "POST /tasks": (tasks, { body }) =>
    typeof body.text === "string" && body.text.trim()
      ? tasks.add(body.text.trim())
      : refuse(400, 'Send {"text": "…"}'),
  "PUT /tasks/:id": (tasks, { id, body }) => tasks.set(id, body.done === true),
  "DELETE /tasks/:id": (tasks, { id }) => tasks.remove(id),
};

export default async (request: Request, { sql }: ScriptContext) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/") return Response.json({ routes: Object.keys(ROUTES) });
  const id = Number(/^\\/tasks\\/(\\d+)$/.exec(pathname)?.[1]);
  const route = \`\${request.method} \${id ? "/tasks/:id" : pathname}\`;
  const answer = Object.hasOwn(ROUTES, route) ? ROUTES[route] : undefined;
  if (!answer) return refuse(404, \`Nothing at \${request.method} \${pathname}\`);
  const body = /^P/.test(request.method) ? await request.json().catch(() => null) : {};
  if (typeof body !== "object" || !body) return refuse(400, "The body is not a JSON object");
  const found = await answer(await tasksIn(sql), { id, body });
  if (found instanceof Response) return found;
  return found ? Response.json(found) : refuse(404, \`There is no task \${id}\`);
};

const refuse = (status: number, error: string) => Response.json({ error }, { status });
`,
  }),
};

export const TEMPLATES = [api, notes, ...AI_TEMPLATES];
