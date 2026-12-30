// A new project of scripts (statewalker/statewalker-root#1143, point 24): a page, a script with a
// schedule and the table they share, written as the caller who asks for it.

import { type Ctx, childUri, fail, Projects } from "@statewalker/core.sdk";
import { Build } from "@statewalker/fragment.build/api";
import { FileSelection, ProjectFiles, WriteFile } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, NewProject, ShowScripts } from "./api.js";
import { TEXTS } from "./texts.js";

/** The template's files, by their path. */
export const templateOf = (name: string): Record<string, string> => ({
  ".project/manifest.json": `${JSON.stringify(
    {
      name,
      natures: [ID],
      scripts: {
        triggers: [
          { file: "main.ts", on: "http" },
          { file: "digest.ts", on: "schedule", every: "0 8 * * *" },
        ],
      },
    },
    null,
    2,
  )}\n`,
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
});

/** The folder that a new project goes in: the one given, else where the person is. */
async function parentOf(ctx: Ctx, uri?: string): Promise<string | undefined> {
  const { workspace } = ctx;
  if (uri) return uri.replace(/\/+$/, "");
  const selection = workspace.registry.has(FileSelection.id) ? ctx.get(FileSelection) : undefined;
  return (await selection?.folder()) ?? workspace.mounts()[0]?.root;
}

/** Its name, as given or asked; undefined for a person who gave up. */
async function nameOf(ctx: Ctx, given?: string): Promise<string | undefined> {
  if (given !== undefined) return given;
  const text = (key: "new.title" | "new.name" | "new.ok" | "dialog.cancel") =>
    ctx.t(key, TEXTS[key]);
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  const { choice, values } = await ctx.get(Workbench).ask({
    ...(user && { answeredBy: user }),
    title: await text("new.title"),
    inputs: [{ name: "name", label: await text("new.name"), value: "scripts" }],
    choices: [
      { id: "ok", label: await text("new.ok"), variant: "primary" },
      { id: "cancel", label: await text("dialog.cancel") },
    ],
  });
  return choice === "ok" ? String(values?.name ?? "") : undefined;
}

export async function newProject(ctx: Ctx, { uri, name }: { uri?: string; name?: string }) {
  const parent = await parentOf(ctx, uri);
  if (!parent) return fail(NewProject, "no-storage", {});
  const picked = (await nameOf(ctx, name))?.trim();
  if (picked === undefined) return { cancelled: true };
  if (!picked || picked.startsWith(".") || /[/\\]/.test(picked))
    return fail(NewProject, "not-a-name", { name: picked });
  const project = childUri(parent, picked);
  const at = ctx.workspace.resource(project);
  if (await at.mount.require(ProjectFiles).files.exists(`/${at.path}`))
    return fail(NewProject, "exists", { uri: project });
  const write = ctx.command(WriteFile);
  const files = Object.entries(templateOf(picked));
  // the manifest last: the project is whole when it is seen
  for (const [path, text] of files.reverse()) await write({ uri: childUri(project, path), text });
  const its = await ctx.workspace.requireFor(Projects, undefined).of(project);
  await ctx.command(Build)({ project: its?.uri ?? project });
  // to the person who asked for it, not to an agent's
  if (name === undefined) await ctx.command(ShowScripts)({ project, file: "main.ts" });
  return { project };
}
