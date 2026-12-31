// The code studio's scenario on a host (statewalker/statewalker-root#860's acceptance): a web-app
// project opens, is edited, builds, previews, commits and pushes, and an edit after the commit is
// seen by git and followed by the build (an agent's edit after a checkpoint: tests/agents.test.ts,
// where agents run). Run through the runtime's commands as alice (through the edge on Node,
// through the page in the browser); the page's own part (the editor, the preview's frame) is in
// scripts/run.ts. `remote` is a bare repository's smart HTTP URL (scripts/git-server.ts).

import { Subscriber } from "@statewalker/core.host/testing";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { ListPairs, PairFolders } from "@statewalker/fragment.folder-sync/api";
import { AddRemote, Commit, GetStatus, Init, Log, Push } from "@statewalker/fragment.git/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { Diagnostics, Symbols } from "@statewalker/fragment.typescript/api";
import {
  FilesInfo,
  Mount,
  OpenResource,
  ProjectOf,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import type { Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

export const RT = "alice/code-studio";
export const PROJECT = "resource://notes/web";
export const MAIN = `${PROJECT}/src/main.ts`;
/** The folder of another storage its files are copied to. */
export const COPY = "resource://backup/web";
export const GREET = `${PROJECT}/src/greet.ts`;

/** The web app: a page, its module and a module it imports, built as client modules. */
export const FILES: Record<string, string> = {
  ".project/manifest.json": JSON.stringify({ name: "web", output: "build" }, null, 2),
  "index.html":
    '<!doctype html>\n<title>Web</title>\n<h1 id="greeting">…</h1>\n<script type="module" src="./src/main.js"></script>\n',
  "src/greet.ts":
    "/** A greeting for someone. */\nexport function greet(name: string): string {\n  return `Hello, \u0024{name}!`;\n}\n",
  "src/main.ts":
    'import { greet } from "./greet.ts";\n\nconst h1 = document.getElementById("greeting");\nif (h1) h1.textContent = greet("Alice");\n',
};

/** A project of notebooks (statewalker/statewalker-root#1159): two pages, their data, and a module
 * their cells import. */
export const LAB = "resource://notes/lab";
const MANIFEST = ".project/manifest.json";
export const NOTEBOOKS: Record<string, string> = {
  [MANIFEST]: JSON.stringify(
    { name: "lab", builders: [{ id: "org.statewalker.build-notebooks", title: "Weather lab" }] },
    null,
    2,
  ),
  "index.md": `# Weather in Paris

The warmest month has \${d3.max(year, (d) => d.high)} °C: see [all the months](details/months.md).

\`\`\`js
import { celsius } from "./lib/units.ts";
const year = await FileAttachment("data/paris.csv").csv({ typed: true });
const above = view(Inputs.range([0, 25], { step: 1, value: 10, label: "Warmer than, °C" }));
\`\`\`

## By month

\`\`\`js echo
Plot.plot({
  y: { grid: true, label: "°C" },
  x: { domain: year.map((d) => d.month), label: null },
  marks: [
    Plot.barY(year, { x: "month", y: "high", fill: (d) => (d.high > above ? "high" : "low") }),
    Plot.ruleY([above]),
  ],
})
\`\`\`

\${year.filter((d) => d.high > above).length} months are warmer than \${celsius(above)}.
`,
  "details/months.md": "# Months\n\nBack to [Paris](../index.md).\n",
  "lib/units.ts": "export const celsius = (t: number): string => `\u0024{t} °C`;\n",
  "server/secret.ts": "export const key = 'not for the site';\n",
  "data/paris.csv":
    "month,high\nJan,7\nFeb,8\nMar,12\nApr,16\nMay,20\nJun,23\nJul,25\nAug,25\nSep,21\nOct,16\nNov,11\nDec,8\n",
};

/** The same project with a script behind its pages (statewalker/statewalker-root#1161): a page whose
 * form posts to it, and whose cell reads its rows. */
export const GUESTS: Record<string, string> = {
  "guests.md": `# Guests

<form method="post" action="/api/guests"><input name="name" placeholder="Your name"> <button>Sign</button></form>

\`\`\`js
const guests = await fetch("/api/guests").then((r) => r.json());
\`\`\`

\${guests.length} signed: \${guests.map((g) => g.name).join(", ")}.

\`\`\`js
const today = await FileAttachment("data/now.json").json();
\`\`\`

It is \${today.high} °C in \${today.city}.
`,
  // the data that the page reads as a file (statewalker/statewalker-root#1162)
  "data/now.json.ts": `export default async () => ({ city: "Paris", high: 12 });
`,
  "server/guests.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (request: Request, { sql }: ScriptContext) => {
  if (new URL(request.url).pathname !== "/api/guests") return new Response(null, { status: 404 });
  await sql("create table if not exists guests (name)");
  if (request.method === "POST") {
    await sql\`insert into guests values (\${String((await request.formData()).get("name"))})\`;
    return new Response(null, { status: 303, headers: { location: "/guests.html" } });
  }
  return Response.json(await sql("select name from guests"));
};
`,
};
/** The manifest `text` of the project, with that script answering its requests. */
export const withGuests = (text: string): string =>
  JSON.stringify(
    {
      ...JSON.parse(text),
      natures: ["org.statewalker.scripts"],
      scripts: { triggers: [{ file: "server/guests.ts", on: "http" }] },
    },
    null,
    2,
  );

/** Its tests: one file reaches src/greet.ts, the other does not. */
export const TESTS: Record<string, string> = {
  "src/sum.ts": "export const sum = (a: number, b: number) => a + b;\n",
  "tests/greet.test.ts": `import { describe, expect, test } from "vitest";
import { greet } from "../src/greet.ts";

describe("greet", () => {
  test("says hello by name", () => {
    expect(greet("Alice")).toBe("Hello, Alice!");
  });
  test("ends with an exclamation mark", () => {
    expect(greet("")).toMatch(/!$/);
  });
});
`,
  "tests/sum.test.ts": `import { expect, test } from "vitest";
import { sum } from "../src/sum.ts";

test.each([
  [1, 2, 3],
  [2, 2, 4],
])("%i + %i = %i", (a, b, c) => expect(sum(a, b)).toBe(c));
`,
};

const step = (text: string) => console.log(`\n${text}`);
const ok = (text: string) => console.log(`   ${text}`);

function expect(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`Expected: ${what}`);
}

export async function codeStudioScenario(run: HostRun, remote: string, bare: () => string) {
  const call = (command: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  const tab = new Subscriber("scenario", await run.connect(RT));

  step("A web-app project opens: a folder with .project/manifest.json, a page and its modules");
  for (const [path, text] of Object.entries(FILES))
    await call(WriteFile, { uri: `${PROJECT}/${path}`, text });
  const { project } = await call(ProjectOf, { uri: MAIN });
  expect(project?.name === "web", `the project "web", got ${JSON.stringify(project)}`);
  expect(project.natures.includes("org.statewalker.build-modules"), "the web page's nature");
  ok(`project "web", natures ${project.natures.join(", ")}`);
  const opened = await call(OpenResource, { uri: MAIN });
  await tab.until(() =>
    tab.components(opened.surfaceId).some((c: Json) => c.component === "TypeScriptEditor"),
  );
  ok("src/main.ts in the TypeScript editor");
  const { symbols } = await call(Symbols, { uri: GREET });
  expect(symbols[0]?.name === "greet", "greet among src/greet.ts's symbols");
  ok("its symbols from the language service: greet");

  step("It is edited: a type error shows while typing, and the fix is saved");
  const broken = FILES["src/main.ts"]?.replace('greet("Alice")', "greet(42)") ?? "";
  const typing = await call(Diagnostics, { uri: MAIN, text: broken });
  expect(typing.diagnostics[0]?.code === 2345, "TS2345 on the unsaved text");
  ok(`the unsaved text: ${typing.diagnostics[0].message.split("\n")[0]}`);
  const edited = FILES["src/main.ts"]?.replace('greet("Alice")', 'greet("Alice and Bob")') ?? "";
  await call(WriteFile, { uri: MAIN, text: edited });
  const saved = await call(Diagnostics, { uri: MAIN });
  expect(saved.diagnostics.length === 0, "no problem once saved");
  ok("saved: no problems");

  step("It builds: client modules into its output folder");
  const built = await call(Build, { project: "web" });
  const modules = built.builds.find((b: Json) => b.builder === "org.statewalker.build-modules");
  expect(modules?.state === "ok" || modules?.state === "done", `built, got ${modules?.state}`);
  const js = await call(ReadFile, { uri: `${PROJECT}/build/src/main.js` });
  expect(/greet\("Alice and Bob"\)/.test(js.text), "build/src/main.js holds the edit");
  expect(/from "\.\/greet\.js"/.test(js.text), "its import points at greet.js");
  expect((await call(ReadFile, { uri: `${PROJECT}/build/index.html` })).text, "index.html copied");
  expect((await call(ListProblems, { project: "web" })).problems.length === 0, "no problems");
  ok(`${modules.builder}: ${modules.state}, build/src/main.js and build/index.html`);

  step("It previews: the output folder on a session origin of its own");
  const preview = await call(ShowPreview, { project: "web" });
  await tab.until(() => tab.model(preview.surfaceId)?.built === true);
  ok(`the preview of "web": built from ${tab.model(preview.surfaceId).output}`);

  step("A project of notebooks becomes a site, with the modules its cells import");
  // its packages stay on the CDN: these steps ask for nothing outside of the machine
  const manifest = JSON.parse(NOTEBOOKS[MANIFEST] ?? "{}");
  manifest.builders[0].packages = "cdn";
  for (const [path, text] of Object.entries({
    ...NOTEBOOKS,
    [MANIFEST]: JSON.stringify(manifest, null, 2),
  }))
    await call(WriteFile, { uri: `${LAB}/${path}`, text });
  const site = await call(Build, { project: "lab" });
  expect(
    site.builds.length === 1 && site.builds[0].state === "ok",
    `the notebooks built: ${JSON.stringify(site.builds)}`,
  );
  const page = (await call(ReadFile, { uri: `${LAB}/build/index.html` })).text;
  expect(page.includes('<a href="./details/months.html">Months</a>'), "the site's menu");
  expect((await call(ReadFile, { uri: `${LAB}/build/lib/units.js` })).text, "the module");
  const served = await call(ReadFile, { uri: `${LAB}/build/server/secret.js` }).catch(() => ({}));
  expect(!served.text, "code that no cell imports stays out of the site");
  ok("build/index.html and build/details/months.html with their menu, and build/lib/units.js");

  step("It commits and pushes: its own .git, to a remote over smart HTTP");
  await call(Init, { project: PROJECT });
  const commit = await call(Commit, { project: PROJECT, message: "A web app" });
  await call(AddRemote, { project: PROJECT, name: "origin", url: remote });
  const pushed = await call(Push, { project: PROJECT, remote: "origin" });
  expect(
    pushed.updates.every((u: Json) => u.status === "ok"),
    JSON.stringify(pushed.updates),
  );
  expect(bare().includes(commit.id.slice(0, 7)), "the remote holds the commit");
  ok(`committed ${commit.id.slice(0, 7)}, pushed: the remote's log has it`);

  // an agent's edit after a checkpoint runs where agents run: tests/agents.test.ts (plain Node runs
  // none); here the same edit, the user's own, which git sees and the build follows
  step("It is edited again: git sees the change, the build follows it");
  const agentText = FILES["src/greet.ts"]?.replace("Hello", "Hi") ?? "";
  await call(WriteFile, { uri: GREET, text: agentText });
  const status = await call(GetStatus, { project: PROJECT });
  expect(
    status.entries.some((e: Json) => e.path === "src/greet.ts"),
    "git sees the change",
  );
  // the build follows the change stream: the edit reaches the output
  await waitFor(async () => {
    const out = await call(ReadFile, { uri: `${PROJECT}/build/src/greet.js` });
    return /Hi, /.test(out.text ?? "");
  }, "the edit rebuilt");
  ok("git sees src/greet.ts changed; the build has the edit");
  const log = await call(Log, { project: PROJECT });
  expect(log.commits.length === 1, "nothing else committed");

  step("Its folder is kept the same in another storage, and says so in the explorer");
  await call(Mount, { name: "backup", backend: "sqlite", root: "backup" });
  await call(PairFolders, { a: PROJECT, b: COPY, create: true });
  const copied = async (text: string) =>
    (await call(ReadFile, { uri: `${COPY}/src/greet.ts` })).text === text;
  await waitFor(() => copied(agentText), "the project copied");
  await call(WriteFile, { uri: GREET, text: `${agentText}// copied\n` });
  await waitFor(() => copied(`${agentText}// copied\n`), "the edit copied");
  await waitFor(
    async () => (await call(ListPairs)).pairs[0]?.state === "synced",
    "the folders the same",
  );
  const { files } = await call(FilesInfo, { uris: [PROJECT] });
  expect(
    files[0]?.marks?.[0]?.lines[0].value === "/backup/web",
    "the project's row names its copy",
  );
  ok("an edit of web/src/greet.ts came to backup/web; web's row names /backup/web");
  return { preview: preview.surfaceId };
}

async function waitFor(check: () => Promise<boolean>, what: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out: ${what}`);
}

/** Opens a view of the layout that waits for its icon in the bar; it may be open already. */
export const beside = async (page: Page, title: string) => {
  const icon = page
    .locator("[data-rail]")
    .and(page.getByRole("button", { name: new RegExp(`^${title}\\b`) }));
  if ((await icon.getAttribute("aria-pressed")) !== "true") await icon.click();
};
