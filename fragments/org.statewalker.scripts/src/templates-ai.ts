// The projects to start from that ask the owner's model (statewalker/statewalker-root#1201): a page
// that answers from a folder, and a digest made at night.

import type { ProjectTemplateSpec } from "@statewalker/fragment.build/api";
import { ID } from "./api.js";

const manifestOf = (name: string, triggers: object[]) =>
  `${JSON.stringify({ name, natures: [ID], scripts: { ai: true, triggers } }, null, 2)}\n`;

/** What both say of the model, at the top of the file that asks it. */
const ALLOW = `// An administrator allows the model first: the view "Scripts' Variables and Grant", "Ask the owner's
// model", with a limit of tokens`;

const PAGE = `
const safe = (text: string) => text.replace(/[&<>"]/g, (c) => \`&#\${c.charCodeAt(0)};\`);

const page = (title: string, body: string, status = 200) =>
  new Response(
    \`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>\${title}</title>
<style>body { font: 16px/1.5 system-ui; margin: 2rem auto; max-width: 40rem; padding: 0 1rem }
textarea { box-sizing: border-box; font: inherit; width: 100% } small { color: #666 }</style>
<h1>\${title}</h1>
\${body}\`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
`;

const answers: ProjectTemplateSpec = {
  id: `${ID}/answers`,
  title: "Answers from Documents",
  description: "a page that answers questions from a folder, with its sources",
  order: 41,
  natures: [ID],
  open: "main.ts",
  files: (name) => ({
    ".project/manifest.json": manifestOf(name, [{ file: "main.ts", on: "http" }]),
    "docs/opening-hours.md": `# Opening hours

The workshop is open from Tuesday to Saturday, from 9:00 to 18:00.

# Repairs

A repair takes about a week. Bring the receipt: a repair in the first two years costs nothing.
`,
    "main.ts": `// A page that answers questions from the documents in docs/: put yours there.
${ALLOW} a month, and one for each visitor.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

type Answer = Awaited<ReturnType<ScriptContext["ai"]["ask"]>>;

export default async (request: Request, { ai }: ScriptContext) => {
  if (request.method !== "POST") return page("Questions", form());
  const question = String((await request.formData()).get("question") ?? "").trim().slice(0, 500);
  if (!question) return page("Questions", form());
  try {
    return page("Questions", form(question) + shown(await ai.ask("docs", question)));
  } catch (e) {
    // why is for the log, not for a visitor
    console.error(e);
    return page("Questions", \`\${form(question)}<p>No answer can be given now.</p>\`, 503);
  }
};

const form = (question = "") => \`<form method="post">
  <textarea name="question" aria-label="Your question" maxlength="500" required>\${safe(question)}</textarea>
  <button>Ask</button>
</form>\`;

const shown = ({ text, sources }: Answer) => {
  if (!text) return "<p>The documents say nothing of it.</p>";
  const answer = safe(text)
    .replace(/\\[(\\d+)\\]/g, (all, n) => (sources[n - 1] ? \`<a href="#source-\${n}">\${all}</a>\` : all))
    .replace(/\\n+/g, "<br>");
  const list = sources.map(
    ({ title, path, snippet }, i) =>
      \`<li id="source-\${i + 1}">\${safe(title)} <small>\${safe(path)}</small><br><small>\${safe(snippet)}</small></li>\`,
  );
  return \`<p>\${answer}</p><ol>\${list.join("")}</ol>\`;
};
${PAGE}`,
  }),
};

const digest: ProjectTemplateSpec = {
  id: `${ID}/digest`,
  title: "Nightly Digest",
  description: "what is new in a folder, summed up each night on a page",
  order: 42,
  natures: [ID],
  open: "digest.ts",
  files: (name) => ({
    ".project/manifest.json": manifestOf(name, [
      { file: "digest.ts", on: "schedule", every: "0 2 * * *" },
      { file: "main.ts", on: "http" },
    ]),
    "notes/first.md": `# Monday

Called the printer: the leaflets are ready on Thursday. Anna fetches them.
The room for the May meeting is still to be booked.
`,
    "digests.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export interface Digest {
  title: string;
  points: string[];
}

/** The digests kept, and what was read of each file. */
export async function digestsIn(sql: ScriptContext["sql"]) {
  await sql("create table if not exists digests (at integer not null, digest text not null)");
  await sql("create table if not exists seen (path text primary key, hash text not null)");
  return {
    last: async () =>
      (await sql<{ at: number; digest: string }>("select * from digests order by at desc limit 30")).map(
        ({ at, digest }) => ({ at, ...(JSON.parse(digest) as Digest) }),
      ),
    seen: async (path: string) =>
      (await sql<{ hash: string }>("select hash from seen where path = ?", path))[0]?.hash,
    /** Together: a file counts as read once the digest that tells of it is kept. */
    keep: (digest: Digest, read: { path: string; hash: string }[]) =>
      sql.batch([
        ["insert into digests values (?, ?)", Date.now(), JSON.stringify(digest)],
        ...read.map(({ path, hash }): [string, ...unknown[]] => [
          "insert or replace into seen values (?, ?)",
          path,
          hash,
        ]),
      ]),
  };
}
`,
    "digest.ts": `// Each night: what is new or changed in notes/, summed up. Start its schedule in the Scripts view.
${ALLOW} a month.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import { type Digest, digestsIn } from "./digests.ts";

/** The most that one night reads, in letters; the rest waits for the next. */
const MOST = 60_000;

export default async (_: unknown, { ai, files, sql }: ScriptContext) => {
  const digests = await digestsIn(sql);
  const read: { path: string; hash: string; text: string }[] = [];
  let size = 0;
  for (const path of await textsIn(files, "notes")) {
    const text = ((await (await files.read(path))?.text()) ?? "").slice(0, MOST);
    const hash = await hashOf(text);
    if (!text.trim() || (await digests.seen(path)) === hash) continue;
    if (size + text.length > MOST) break;
    size += text.length;
    read.push({ path, hash, text });
  }
  if (!read.length) return "Nothing new";
  const digest = await ai.data<Digest>(
    read.map(({ path, text }) => \`File \${path}:\\n\${text}\`).join("\\n\\n"),
    {
      type: "object",
      properties: {
        title: { type: "string", description: "What is new, in a few words" },
        points: { type: "array", items: { type: "string" }, maxItems: 10 },
      },
      required: ["title", "points"],
    },
    {
      system:
        "Sum up these notes for someone who was away: what happened, what was decided, what is still to be done and by whom. Say only what the notes say, in their language.",
    },
  );
  await digests.keep(digest, read);
  return digest;
};

/** The texts of a folder and of those in it. */
async function textsIn(files: ScriptContext["files"], folder: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await files.list(folder))
    if (entry.folder) found.push(...(await textsIn(files, entry.path)));
    else if (/\\.(md|txt)$/i.test(entry.name)) found.push(entry.path);
  return found;
}

async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
`,
    "main.ts": `// The digests kept, the newest first.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";
import { digestsIn } from "./digests.ts";

export default async (_: Request, { sql }: ScriptContext) => {
  const all = await (await digestsIn(sql)).last();
  const parts = all.map(
    ({ at, title, points }) => \`<h2>\${safe(title)}</h2>
<small>\${new Date(at).toISOString().slice(0, 10)}</small>
<ul>\${points.map((point) => \`<li>\${safe(point)}</li>\`).join("")}</ul>\`,
  );
  return page("Digest", parts.join("") || "<p>Nothing yet: run digest.ts once.</p>");
};
${PAGE}`,
  }),
};

export const AI_TEMPLATES = [answers, digest];
