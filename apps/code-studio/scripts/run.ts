// The code studio on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views (the
//            explorer, the Git view, the preview, the chats and the problems;
//            statewalker-platform#340); then
//            the scenario (scripts/code-studio.ts) through the page, with the editor's tab and the
//            preview's frame on its session origin seen in Chromium
//   `node scripts/run.ts node`  the scenario on the Node host, through its edge
//   `node scripts/run.ts serve [node|workerd|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots [name]`  its views on the browser host, or the named one, at
//            deviceScaleFactor 2, into tests/screenshots/ (statewalker-platform#338)
//   `node scripts/run.ts use-page [folder]`  an agent (a stand-in for a model) uses the page of an
//            app, on the browser host: finds an error in it, corrects it and tries again; its
//            pictures into the folder. It needs the network (React from its CDN)

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageScreenshots, runOnHost, serve } from "@statewalker/devkit.app.node/hosts";
import { newFragment } from "@statewalker/fragment.build-fragment/new-fragment";
import { webApp } from "@statewalker/fragment.workers/web-app";
import type { FrameLocator, Page } from "playwright-core";
import { app } from "./build.ts";
import {
  beside,
  COPY,
  codeStudioScenario,
  FILES,
  GREET,
  GUESTS,
  LAB,
  NOTEBOOKS,
  PROJECT,
  RT,
  TESTS,
  withGuests,
} from "./code-studio.ts";
import { fromSentence } from "./from-sentence.ts";
import { serveGit } from "./git-server.ts";
import { usePage } from "./use-page.ts";

/** The tabs of its layout, exactly. */
export const LAYOUT = ["Explorer", "Preview", "Git: notes", "Chats", "Problems", "Tests"];

/** A bare repository the scenario pushes to, served over smart HTTP on the loopback. */
async function remote() {
  const root = mkdtempSync(join(tmpdir(), "code-studio-remote-"));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "web.git")]);
  const server = await serveGit(root);
  const log = () =>
    execFileSync("git", ["--git-dir", join(root, "web.git"), "log", "--format=%H %s", "main"], {
      encoding: "utf8",
    });
  return { url: server.url("web.git"), log, close: server.close };
}

async function scenarioOn(host: "node" | "browser") {
  const git = await remote();
  try {
    await runOnHost(app, host, async (run) => {
      if (host === "node") await run.api("runtime", RT, "create", runtimeOf());
      else {
        const page = run.page;
        if (!page) throw new Error("no page");
        console.log("\nThe code studio's page opens on the views of its layout (#340)");
        await page.open(`runtime=${RT}`);
        const icon = (title: string) =>
          page.page
            .locator("[data-rail]")
            .and(page.page.getByRole("button", { name: title, exact: true }));
        for (const title of LAYOUT) await icon(title).waitFor();
        await page.page
          .locator(".dv-tab")
          .filter({ hasText: /^Explorer$/ })
          .waitFor();
        // the application that runs and its problems wait for their icons
        for (const title of ["Preview", "Problems"]) {
          await icon(title).click();
          await page.page
            .locator(".dv-tab")
            .filter({ hasText: new RegExp(`^${title}$`) })
            .waitFor();
        }
        console.log(`   ${LAYOUT.join(", ")}`);
      }
      const { preview } = await codeStudioScenario(run, git.url, git.log);
      if (run.page) await onThePage(run.page.page, preview);
    });
  } finally {
    await git.close();
  }
}

/** The runtime the Node host's scenario creates (the page creates its own). */
const runtimeOf = () => ({
  id: RT,
  owner: "alice",
  application: app.catalog.applications.keys().next().value,
});

/** The editor in the panel of `tab` fills the panel's height and stays inside its bottom edge, at a
 * window height of the browser's choosing (statewalker-platform#396); its Save is in the toolbox. */
async function inPanel(page: Page, tab: string, editor: string) {
  await page.locator(".dv-tab").filter({ hasText: tab }).first().click();
  const panel = page.locator("[data-panel]").filter({ has: page.locator(editor) });
  await page.locator("[data-toolbox]").getByRole("button", { name: "Save", exact: true }).waitFor();
  const [p, e] = await Promise.all([panel.boundingBox(), panel.locator(editor).boundingBox()]);
  if (!p || !e) throw new Error("the editor's panel or editor is not drawn");
  const left = p.y + p.height - (e.y + e.height);
  if (left < 0) throw new Error(`the editor goes ${-left} px below the panel's edge`);
  if (left > 120) throw new Error(`the editor leaves ${left} px under it`);
}

/** The Problems view shows its rows whole in its narrow panel: it does not scroll sideways
 * (statewalker-platform#397). */
async function builds(page: Page) {
  const panel = page.locator('[data-panel^="build-problems"]').first();
  await panel.getByText("Client modules").first().waitFor();
  const over = await panel.evaluate((e) =>
    [e, ...e.querySelectorAll("*")]
      .filter((x) => /auto|scroll/.test(getComputedStyle(x).overflowX))
      .map((x) => x.scrollWidth - x.clientWidth)
      .reduce((a, b) => Math.max(a, b), 0),
  );
  if (over > 1) throw new Error(`the Problems view is ${over} px wider than its panel`);
}

/** An edit typed in the editor reaches the page that runs, by itself; one that does not build is
 * said over the page that still runs, and its problem opens at its line. */
async function editAndRun(page: Page) {
  const frame = page.frameLocator("iframe").first();
  await page.locator(".dv-tab").filter({ hasText: "main.ts" }).first().click();
  const text = page.locator(".typescript-editor .cm-content");
  const typed = async (add: string) => {
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(add);
  };
  await typed('document.title = "Edited";\nconsole.log("ran", document.title);\n');
  const console_ = page.getByRole("button", { name: /^Console/ });
  await console_.click();
  const line = page.locator("li[data-level]").filter({ hasText: "ran Edited" });
  await line.waitFor({ timeout: 30_000 });
  await line.getByText(/src\/main\.ts:\d+/).waitFor();
  console.log(
    "   typed in the editor, saved, built and running by itself; its console line names src/main.ts",
  );
  await typed("const broken: = 1;\n");
  const failed = page.getByRole("alert").filter({ hasText: "src/main.ts" });
  await failed.first().waitFor({ timeout: 30_000 });
  await frame.locator("#greeting", { hasText: "Hi, Alice and Bob!" }).waitFor();
  const problem = page
    .locator('[data-panel^="build-problems"]')
    .getByRole("button", { name: /src\/main\.ts:\d+/ });
  await problem.first().click();
  await page.locator(".cm-activeLine", { hasText: "const broken" }).waitFor();
  console.log(
    "   an edit that does not build: said over the last page that did, its problem opens its line",
  );
  await page.keyboard.press("Control+z");
  await failed.first().waitFor({ state: "detached", timeout: 30_000 });
  console.log("   undone: it builds again");
}

/** A runtime command as the page's member. */
const commandOn =
  (page: Page) =>
  (id: string, args: object = {}) =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const) as Promise<Json>;

/** The web app of the template: its page signed twice, and its Worker's view. */
async function webAppRuns(page: Page, phone = false) {
  const run = commandOn(page);
  const at = "resource://notes/guests";
  for (const [path, text] of Object.entries(webApp("guests")).reverse())
    await run("system.files/write", { uri: `${at}/${path}`, text });
  await run("org.statewalker.build/build", { project: at });
  await run("system.files/open", { uri: `${at}/server/guest-book.ts` });
  await run("org.statewalker.preview/show", { project: at });
  const side = page.getByRole("button", { name: "Right Side" }).last();
  if (phone) await side.click();
  else await beside(page, "Preview");
  const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  // each build that ends loads the page again: wait until it has read the messages for the last time
  for (let seen = -1, now = 0; !now || now !== seen; await page.waitForTimeout(2000)) {
    seen = now;
    now = (await run("org.statewalker.workers/log", { project: at })).lines.length;
  }
  for (const text of ["Lovely place!", "We will come back"]) {
    await site.getByLabel("Your message").fill(text);
    await site.getByLabel("Your message").press("Enter");
    await site.getByRole("listitem").filter({ hasText: text }).waitFor({ timeout: 60_000 });
  }
  if (phone) await side.click();
  await run("org.statewalker.workers/show", { project: at });
  await page.getByText("signed We will come back").waitFor();
  await page.waitForTimeout(1000);
}

/** The fragment of the template: built here, installed in this workspace, its tests run. */
async function fragmentRuns(page: Page) {
  const run = commandOn(page);
  const at = "resource://notes/list";
  for (const [path, text] of Object.entries(newFragment("Shopping list")).reverse())
    await run("system.files/write", { uri: `${at}/${path}`, text });
  await run("org.statewalker.build/build", { project: at });
  await run("org.statewalker.build-fragment/run-here", { project: at });
  await run("system.fragments/show");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Install", exact: true }).click();
  const id = "org.example.shopping-list";
  // its commands answer once the runtime runs with it
  const answers = () =>
    run(`${id}/list`).then(
      () => true,
      () => false,
    );
  for (const end = Date.now() + 60_000; !(await answers()); await page.waitForTimeout(500))
    if (Date.now() > end) throw new Error(`${id} was not installed`);
  for (const text of ["Bread", "Milk", "Two lemons"]) await run(`${id}/add`, { text });
  await run(`${id}/set-done`, { id: 1, done: true });
  await run("org.statewalker.build-tests/run", { project: at });
  await run("system.files/open", { uri: `${at}/tests/app.test.ts` });
  await run("org.statewalker.build-tests/show");
  await run(`${id}/show`);
  await page.getByText("1 of 3 done").waitFor();
  await beside(page, "Tests");
  await page.waitForTimeout(1000);
}

/** The project's tests run in this tab after each edit (statewalker/statewalker-root#1104): only
 * the files it reaches, a failure in the Tests view opens its line, and the page still reloads. */
async function runTests(page: Page) {
  const run = commandOn(page);
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${PROJECT}/${path}`, text });
  for (const [path, text] of Object.entries({ ...FILES, ...TESTS })) await write(path, text);
  const all = await run("org.statewalker.build-tests/run", { project: "web" });
  if (all.passed !== 4 || all.failed) throw new Error(`the tests: ${JSON.stringify(all)}`);
  console.log("   the project's 4 tests pass, run by Vitest in this tab");
  const results = async (): Promise<Json> =>
    Object.fromEntries(
      (await run("org.statewalker.build-tests/list")).files.map((f: Json) => [f.path, f]),
    );
  const before = await results();
  const start = Date.now();
  await run("system.files/write", {
    uri: GREET,
    text: FILES["src/greet.ts"]?.replace("Hello", "Hey"),
  });
  let now = before;
  while (now["tests/greet.test.ts"].state !== "fail") {
    if (Date.now() - start > 30_000) throw new Error("the edit ran no test");
    await page.waitForTimeout(25);
    now = await results();
  }
  const ms = Date.now() - start;
  if (now["tests/sum.test.ts"].at !== before["tests/sum.test.ts"].at)
    throw new Error("the edit ran a test file it does not reach");
  console.log(`   an edit of src/greet.ts ran tests/greet.test.ts alone, its failure in ${ms} ms`);
  const tab = page
    .locator(".dv-tab")
    .filter({ hasText: /^Tests$/ })
    .first();
  if (await tab.isVisible()) await tab.click();
  else
    await page
      .locator("[data-rail]")
      .and(page.getByRole("button", { name: "Tests", exact: true }))
      .click();
  await page
    .locator('[data-panel^="tests-"]')
    .getByRole("button", { name: /tests\/greet\.test\.ts:6/ })
    .click();
  await page.locator(".cm-activeLine", { hasText: "Hello, Alice!" }).waitFor();
  const frame = page.frameLocator("iframe").first();
  await frame.locator("#greeting", { hasText: "Hey, Alice!" }).waitFor({ timeout: 30_000 });
  await page
    .getByRole("alert")
    .filter({ hasText: "The build failed" })
    .waitFor({ state: "detached" });
  console.log("   it opens its line; the page that runs has the edit, and no build failed");
}

/** The site of notebooks in the preview (statewalker/statewalker-root#1159): its menu goes from page
 * to page, and a save shows. Its cells need notebook-kit's runtime, which is on a CDN: the
 * screenshot shows them run, and this step asks for nothing outside of the machine. */
async function notebooks(page: Page) {
  const run = commandOn(page);
  // the preview follows the file worked in, so one of the site's: asked for by its name, it would
  // go back to the last file's project when the page tells of that one late
  await run("system.files/open", { uri: `${LAB}/index.md` });
  const frame = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  await frame.getByRole("heading", { name: "Weather in Paris" }).waitFor({ timeout: 30_000 });
  await frame.getByText("Weather lab", { exact: true }).click();
  await frame.locator(".menu").getByRole("link", { name: "Months" }).click();
  await frame.getByRole("heading", { name: "Months" }).waitFor();
  await run("system.files/write", {
    uri: `${LAB}/details/months.md`,
    text: "# Months\n\nSaved again.\n",
  });
  await frame.getByText("Saved again.").waitFor({ timeout: 30_000 });
  console.log("   the site of notebooks in the preview: its menu opens a page, a save shows there");
  await page
    .locator('[data-embed="note.page"]')
    .frameLocator("iframe")
    .getByRole("heading", { name: "Weather in Paris" })
    .waitFor({ timeout: 30_000 });
  console.log("   a notebook's page beside its text in the editor");
  await pageAndScript(page);
}

/** By the link of the site's menu, which a page that loads again closes. */
const toGuests = (frame: FrameLocator) =>
  frame
    .locator(".menu a", { hasText: "Guests" })
    .evaluate((link) => (link as unknown as { click(): void }).click());

/** A site's page and the script behind it (statewalker/statewalker-root#1161): what the build wrote
 * comes first, the script answers the rest, and a save of either shows in the open page. The cell
 * needs the CDN's runtime, so its `fetch` is made here by hand; the screenshot shows it run. */
async function pageAndScript(page: Page) {
  const run = commandOn(page);
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${LAB}/${path}`, text });
  const manifest = `${LAB}/.project/manifest.json`;
  for (const [path, text] of Object.entries(GUESTS)) await write(path, text);
  await write(
    ".project/manifest.json",
    withGuests((await run("system.files/read", { uri: manifest })).text),
  );
  const { builds: ran } = await run("org.statewalker.build/build", { project: "lab" });
  if (ran.length !== 2 || ran.some((b: Json) => b.state !== "ok"))
    throw new Error(`the site and its script: ${JSON.stringify(ran)}`);
  const panel = page.locator('[data-panel^="preview-"]');
  const frame = panel.frameLocator("iframe:visible");
  const heading = (text: string) => frame.getByRole("heading", { name: text, exact: true });
  const rows = () =>
    frame
      .locator("html")
      .evaluate(() => fetch("/api/guests").then((r) => r.text())) as Promise<string>;
  // the build that just ended loads the page again where it was: over a link that is followed at
  // that moment, or a form that is being filled
  const signed = Date.now() + 60_000;
  while (!(await rows().catch(() => "")).includes("Alice"))
    try {
      await toGuests(frame);
      await frame.getByPlaceholder("Your name").fill("Alice", { timeout: 5000 });
      await frame.getByRole("button", { name: "Sign" }).click({ timeout: 5000 });
      await heading("Guests").waitFor({ timeout: 5000 });
    } catch (e) {
      if (Date.now() > signed) throw e;
    }
  // once, or once more for a try whose answer the page did not see
  const all = await rows();
  if (!/^\[(,?\{"name":"Alice"\})+\]$/.test(all)) throw new Error(`the script said ${all}`);
  console.log(
    "   a form of its page posts to the project's script, and a cell's fetch gets the row",
  );
  await write(
    "server/guests.ts",
    (GUESTS["server/guests.ts"] ?? "").replace("select name", "select upper(name) as name"),
  );
  // the save loads the page again, maybe while it is asked
  const data = async (left = 5): Promise<string> => {
    try {
      return await frame.locator("html").evaluate(async () => {
        const answer = await fetch("/data/now.json");
        return `${answer.headers.get("x-data")} ${await answer.text()}`;
      });
    } catch (e) {
      if (!left) throw e;
      return data(left - 1);
    }
  };
  if ((await data()) !== 'ok {"city":"Paris","high":12}')
    throw new Error(`the data file: ${await data()}`);
  if (await run("system.files/stat", { uri: `${LAB}/data/now.json` }).then((s) => s.exists))
    throw new Error("the data file was written among the sources");
  console.log("   data/now.json.ts makes data/now.json when the page asks for it");
  const until = Date.now() + 30_000;
  while (!(await rows().catch(() => "")).includes("ALICE")) {
    if (Date.now() > until) throw new Error("the saved script does not answer");
    await page.waitForTimeout(100);
  }
  await write("guests.md", (GUESTS["guests.md"] ?? "").replace("# Guests", "# Guest book"));
  await heading("Guest book").waitFor({ timeout: 30_000 });
  console.log("   the script saved, and the page saved: both in the open page");
}

/** What a person sees: the editor's tab, the preview's frame showing the built page. */
async function onThePage(page: Page, preview: string) {
  console.log("\nOn the page");
  await page
    .locator(".dv-tab")
    .filter({ hasText: /main\.ts/ })
    .first()
    .waitFor();
  console.log("   the TypeScript editor's tab, src/main.ts");
  await inPanel(page, "main.ts", ".typescript-editor");
  console.log("   its Save button and status inside the panel, the editor filling the rest (#396)");
  await builds(page);
  console.log("   the Problems view fits its narrow panel (#397)");
  await page
    .locator(".dv-tab")
    .filter({ hasText: /Preview/ })
    .first()
    .click();
  const frame = page.frameLocator("iframe").first();
  await frame.locator("#greeting", { hasText: "Hi, Alice and Bob!" }).waitFor({ timeout: 30_000 });
  console.log(`   the preview (${preview}) shows the built page: "Hi, Alice and Bob!"`);
  await page.locator("[data-mark]").first().click();
  await page.getByRole("dialog").getByText("/backup/web", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  console.log("   the icon of the synchronized folder opens its box, with the other folder's path");
  await editAndRun(page);
  await runTests(page);
  await notebooks(page);
  await dashboard(page);
  console.log(
    "   a dashboard from its template, deployed, then changed: the deployment is as it was",
  );
}

/** The web app written, built, committed and previewed, with its `src/main.ts` open. */
const inUse = async (page: Page) => {
  const run = commandOn(page);
  for (const [path, text] of Object.entries(FILES))
    await run("system.files/write", { uri: `${PROJECT}/${path}`, text });
  await run("org.statewalker.build/build", { project: "web" });
  await run("org.statewalker.git/init", { project: PROJECT });
  await run("org.statewalker.git/commit", { project: PROJECT, message: "A web app" });
  await run("org.statewalker.preview/show", { project: "web" });
  await run("system.files/open", { uri: `${PROJECT}/src/main.ts` });
  await page.locator(".cm-content").first().waitFor();
  await beside(page, "Preview");
  await page.waitForTimeout(2000);
};

/** A project of scripts, one of them open beside the Scripts view on its runs. */
const scripts = async (page: Page) => {
  const run = (id: string, args: object): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const);
  const project = "resource://notes/tools";
  const files = {
    ".project/manifest.json": '{ "name": "tools", "natures": ["org.statewalker.scripts"] }\n',
    "greet.ts": `interface Input {
  names: string[];
}

export default ({ names }: Input) => {
  console.log("Greeting", names.length, "people");
  if (!names.length) throw new Error("Nobody to greet");
  return names.map((name) => \`Hello, \${name}!\`);
};
`,
    "roll.ts": "export default (sides = 6) => 1 + Math.floor(Math.random() * sides);\n",
  };
  for (const [path, text] of Object.entries(files))
    await run("system.files/write", { uri: `${project}/${path}`, text });
  await run("org.statewalker.build/build", { project: "tools" });
  await run("system.files/open", { uri: `${project}/greet.ts` });
  const greet = (names: string[]) =>
    run("org.statewalker.scripts/run", { project: "tools", file: "greet.ts", input: { names } });
  await greet(["Alice", "Bob"]);
  await greet([]);
  await run("org.statewalker.scripts/set-schedule", {
    project: "tools",
    file: "greet.ts",
    every: "0 8 * * 1-5",
    timeZone: "Europe/Amsterdam",
  });
  await run("org.statewalker.scripts/show", { project: "tools", file: "greet.ts" });
  const panel = page.locator('[data-panel^="scripts"]');
  await panel.getByText("Nobody to greet").first().waitFor();
  await page.waitForTimeout(1000);
};
/** A project's page: a script made it from the Scripts view, opened in the preview; its form sent, and
 * a change saved, which shows in the open page. */
const scriptsPage = async (page: Page) => {
  const run = (id: string, args: object): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const);
  const project = "resource://notes/tools";
  const source = (
    title: string,
  ) => `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (request: Request, { sql }: ScriptContext) => {
  await sql("create table if not exists guests (name)");
  if (request.method === "POST") {
    const form = await request.formData();
    await sql\`insert into guests values (\${String(form.get("name"))})\`;
    return new Response(null, { status: 303, headers: { location: "/" } });
  }
  const guests = await sql("select name from guests");
  return html(\`<h1>${title}</h1>
    <form method="post"><input name="name" size="10" placeholder="Your name"> <button>Sign</button></form>
    <ul>\${guests.map((g: { name: string }) => \`<li>\${safe(g.name)}</li>\`).join("")}</ul>\`);
};

const safe = (text: string) => text.replace(/[&<]/g, (c) => \`&#\${c.charCodeAt(0)};\`);
const html = (body: string) =>
  new Response(\`<!doctype html><style>body { font: 14px system-ui; margin: 1rem }</style>\${body}\`, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
`;
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${project}/${path}`, text });
  await write(
    ".project/manifest.json",
    '{ "name": "tools", "natures": ["org.statewalker.scripts"] }\n',
  );
  await write("main.ts", source("Guests"));
  await run("org.statewalker.build/build", { project: "tools" });
  await run("system.files/open", { uri: `${project}/main.ts` });
  await run("org.statewalker.scripts/show", { project: "tools", file: "main.ts" });
  await page.getByLabel("It answers the project's requests").click();
  await page.getByRole("button", { name: "Open the page" }).click();
  const site = page.frameLocator('[data-panel^="preview"] iframe');
  for (const name of ["Alice", "Bob"]) {
    await site.getByPlaceholder("Your name").fill(name);
    await site.getByRole("button", { name: "Sign" }).click();
    await site.getByRole("listitem").filter({ hasText: name }).waitFor();
  }
  await write("main.ts", source("Guest book"));
  await site.getByRole("heading", { name: "Guest book" }).waitFor();
  await page.waitForTimeout(1000);
};
// ---- the shot of a site of notebooks with a form, a script and a data file
const notebooksShot = async (page: Page) => {
  const run = commandOn(page);
  const files = { ...NOTEBOOKS, ...GUESTS };
  files[".project/manifest.json"] = withGuests(files[".project/manifest.json"] ?? "{}");
  for (const [path, text] of Object.entries(files))
    await run("system.files/write", { uri: `${LAB}/${path}`, text });
  await run("org.statewalker.build/build", { project: "lab" });
  await run("org.statewalker.preview/show", { project: "lab" });
  await beside(page, "Preview");
  await run("system.files/open", { uri: `${LAB}/index.md` });
  const frame = page.locator('[data-embed="note.page"]').frameLocator("iframe");
  await frame.getByText("9 months are warmer than 10 °C.").waitFor({ timeout: 60_000 });
  // a page with a form, and a cell that reads what its script keeps
  const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  // the build that just ended loads the page again, over a form that is being filled
  const kept = () =>
    site
      .locator("html")
      .evaluate(() => fetch("/api/guests").then((r) => r.text()))
      .catch(() => "");
  for (let left = 10; left > 0 && !(await kept()).includes("Alice"); left--)
    try {
      // followed again, the link would load the page over the form
      const name = site.getByPlaceholder("Your name");
      if (!(await name.isVisible())) await toGuests(site);
      await name.fill("Alice", { timeout: 5000 });
      await site.getByRole("button", { name: "Sign" }).click({ timeout: 5000 });
      await page.waitForTimeout(1000);
    } catch {}
  await toGuests(site);
  await site.getByText("1 signed: Alice.").waitFor({ timeout: 60_000 });
  await site.getByText("It is 12 °C in Paris.").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2000);
};

/** What an agent does with a notebook, on the page that its user sees (statewalker/statewalker-root#1171):
 * a check says a cell's error as it runs, then that the page works; a build that fails is handed to
 * the assistant, in a chat whose message is written and not sent. */
const fixShot = async (page: Page) => {
  const run = commandOn(page);
  const folder = "resource://notes/rain";
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${folder}/${path}`, text });
  const check = () => run("org.statewalker.developer/check", { project: "rain" });
  // the example of the guide that agents read, out of the guide
  const { text: guide } = await run("org.statewalker.assistant/read-skill", {
    skill: "notebooks",
  });
  const [EXAMPLE = "", EXAMPLE_DATA = ""] = [...guide.matchAll(/~~~~\w+\n([\s\S]*?)~~~~/g)].map(
    (m) => m[1],
  );
  const builders = [{ id: "org.statewalker.build-notebooks", packages: "cdn" }];
  await write(".project/manifest.json", JSON.stringify({ name: "rain", builders }));
  await write("rain.csv", EXAMPLE_DATA);
  await write("index.md", EXAMPLE.replace("days.length} days", "dais.length} days"));
  const wrong = await check();
  if (wrong.ok || !wrong.errors.some((e: Json) => e.from === "Page" && /dais/.test(e.message)))
    throw new Error(`the check of a cell that fails as it runs: ${JSON.stringify(wrong)}`);
  console.log("   a check says what fails as the page runs:", wrong.errors[0].message);
  await write("index.md", EXAMPLE);
  const right = await check();
  if (!right.ok || !right.page?.text.includes("3 days, 16 mm in all."))
    throw new Error(`the check of the guide's example: ${JSON.stringify(right)}`);
  console.log("   and that the guide's example works, with what its page shows");
  await write("index.md", EXAMPLE.replace("typed: true });", "typed: true );"));
  await run("org.statewalker.build/build", { project: "rain" });
  await run("system.files/open", { uri: `${folder}/index.md` });
  await beside(page, "Problems");
  // its notification covers the view
  await page.getByRole("button", { name: "Close toast" }).first().click();
  await page.getByLabel("Fix with the assistant").first().click();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("textarea")].some((t) =>
        t.value.startsWith("Correct these errors in the project “rain”:"),
      ),
    undefined,
    { timeout: 20_000 },
  );
};

// ---- the shot of the scripts' variables and grant: a secret set on the page, in a vault made there
const scriptsAccess = async (page: Page) => {
  const run = (id: string, args: object): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const);
  const project = "resource://notes/tools";
  const files = {
    ".project/manifest.json": '{ "name": "tools", "natures": ["org.statewalker.scripts"] }\n',
    "digest.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (_: unknown, { files, call, vars }: ScriptContext) => {
  const { problems } = await call<{ problems: unknown[] }>("org.statewalker.build/problems");
  const names = (await files.list()).map((f: { path: string }) => f.path);
  await files.write("out/digest.md", \`\${names.join("\\n")}\\nProblems: \${problems.length}\\n\`);
  console.log("sent to", vars.CHANNEL, "with", vars.API_KEY);
};
`,
  };
  for (const [path, text] of Object.entries(files))
    await run("system.files/write", { uri: `${project}/${path}`, text });
  await run("org.statewalker.build/build", { project: "tools" });
  await run("system.files/open", { uri: `${project}/digest.ts` });
  await run("org.statewalker.scripts/set-variable", { name: "CHANNEL", value: "#digest" });
  await run("org.statewalker.scripts/show", { project: "tools" });
  await page.getByRole("button", { name: "Variables and grant" }).click();
  await page.getByLabel("Name", { exact: true }).fill("API_KEY");
  await page.getByLabel(/^Secret, kept/).click();
  await page.getByLabel("Value", { exact: true }).fill("s3cr3t-key");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  const vault = page.getByRole("dialog");
  await vault.getByLabel("Vault password").fill("correct horse");
  await vault.getByLabel("The same password again").fill("correct horse");
  await vault.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Remove: API_KEY").waitFor();
  // a data source of two kinds: the key of the service goes to the same vault
  const connect = async (name: string, kind: string, address: string, key?: string) => {
    await page.getByLabel("Name of the source").fill(name);
    await page.getByLabel("Kind", { exact: true }).selectOption(kind);
    await page.getByLabel("Address", { exact: true }).fill(address);
    if (key) await page.getByLabel(/^Key, kept/).fill(key);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await page.getByLabel(`Remove: ${name}`, { exact: true }).waitFor();
  };
  await connect("weather", "service", "https://api.example.org/v1", "k3y-of-weather");
  await connect("notes", "folder", "resource://notes");
  await page.getByLabel("Write in the folder").fill("out");
  await page.getByLabel(/build\/problems$/).click();
  await page.getByRole("button", { name: "Save the grant" }).click();
  await page.waitForTimeout(500);
  const { log } = await run("org.statewalker.scripts/run", { project: "tools", file: "digest.ts" });
  const told = log.map((l: Json) => l.text);
  if (told.at(-1) !== "sent to #digest with •••" || !told.includes("Wrote out/digest.md"))
    throw new Error(`Its log is ${JSON.stringify(told)}`);
};

/** What a project's scripts keep: opened from their view, a table read by a click, a blob taken. */
const scriptsData = async (page: Page) => {
  const run = (id: string, args: object): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const);
  const project = "resource://notes/tools";
  const files = {
    ".project/manifest.json": '{ "name": "tools", "natures": ["org.statewalker.scripts"] }\n',
    "visits.ts": `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (names: string[], { sql, blobs }: ScriptContext) => {
  await sql("create table if not exists visits (id integer primary key, name, at)");
  for (const name of names)
    await sql\`insert into visits (name, at) values (\${name}, \${new Date()})\`;
  const all = await sql("select name, count(*) as times from visits group by name");
  await blobs.put("reports/visits.json", JSON.stringify(all, null, 2));
  return all;
};
`,
  };
  for (const [path, text] of Object.entries(files))
    await run("system.files/write", { uri: `${project}/${path}`, text });
  await run("org.statewalker.build/build", { project: "tools" });
  await run("system.files/open", { uri: `${project}/visits.ts` });
  await run("org.statewalker.scripts/run", {
    project: "tools",
    file: "visits.ts",
    input: ["Alice", "Bob", "Alice"],
  });
  await run("org.statewalker.scripts/show", { project: "tools" });
  await page.getByRole("button", { name: "Data", exact: true }).click();
  const data = page.locator('[data-panel^="scripts-data"]');
  await data.getByRole("button", { name: /^visits/ }).click();
  await data.getByRole("cell", { name: "Bob" }).waitFor();
  const taken = page.waitForEvent("download");
  await data.getByRole("button", { name: "Download: reports/visits.json" }).click();
  if ((await taken).suggestedFilename() !== "visits.json") throw new Error("Another blob came");
  await page.waitForTimeout(1000);
};

/** On a phone, all by touch: a project from the template, one of its scripts run, a schedule started,
 * its page used, then the view named `last`. */
const onPhone = (last: "Scripts" | "Data" | "Variables and grant") => async (page: Page) => {
  const run = (id: string, args: object = {}): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      RT,
      id,
      args,
    ] as const);
  await run("org.statewalker.scripts/show");
  const panel = page.locator('[data-panel^="scripts-"]').first();
  await panel.getByRole("button", { name: "New Scripts project…" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("notes");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await panel.getByRole("button", { name: "Open the page" }).click();
  const site = page.frameLocator('[data-panel^="preview"] iframe');
  for (const text of ["Buy tea", "Call Bob"]) {
    await site.getByLabel("A note").fill(text);
    await site.getByRole("button", { name: "Add" }).click();
    await site.getByRole("listitem").filter({ hasText: text }).waitFor();
  }
  await page.getByRole("button", { name: "Scripts", exact: true }).click();
  await panel.getByRole("button", { name: /^digest\.ts/ }).click();
  await panel.getByRole("button", { name: "Run", exact: true }).click();
  await panel.getByText("New notes: 2").waitFor();
  await panel.getByRole("button", { name: "Start" }).click();
  await panel.getByRole("button", { name: "Pause" }).waitFor();
  if (last !== "Scripts") await panel.getByRole("button", { name: last, exact: true }).click();
  if (last === "Data") {
    const data = page.locator('[data-panel^="scripts-data"]');
    await data.getByRole("button", { name: /^notes/ }).click();
    await data.getByRole("cell", { name: "Buy tea" }).waitFor();
  }
  await page.waitForTimeout(1000);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) throw new Error(`The page is ${wide} px wider than the phone`);
};
const PHONE = { width: 390, height: 800 };

/** On a phone: a dashboard from its template, deployed, and opened from the view of the
 * deployments. */
const deployedOnPhone = async (page: Page) => {
  const run = commandOn(page);
  const made = run("org.statewalker.build/new-project", {});
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("sales");
  await dialog.getByRole("button", { name: "Create" }).click();
  await made;
  await run("org.statewalker.deploy/deploy", { project: "sales" });
  await page.getByText("Release 1 ·").waitFor();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  await site.locator("svg[class^=plot]").first().waitFor({ timeout: 60_000 });
  const widths = await site
    .locator("html")
    .evaluate((html) => [html.scrollWidth, html.clientWidth] as const);
  if (widths[0] > widths[1]) throw new Error(`The dashboard is ${widths[0]} px of ${widths[1]}`);
  await page.waitForTimeout(500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) throw new Error(`The page is ${wide} px wider than the phone`);
};

const askNewProject = async (page: Page) => {
  for (const name of ["File", "New", "New Project…"])
    await page.getByRole("menuitem", { name, exact: true }).click();
};

/** The spec's scenario by clicks (statewalker/statewalker-root#1158): a dashboard from its template,
 * its page seen, deployed, then changed: the deployment is as it was. */
async function dashboard(page: Page, tab = /index\.md · sales/) {
  const run = commandOn(page);
  await askNewProject(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("sales");
  await dialog.getByLabel("Start from").click();
  await page.getByRole("option", { name: /^Dashboard/ }).click();
  await dialog.getByRole("button", { name: "Create" }).click();
  await page
    .locator(".dv-tab")
    // where another project's file of the same name is open, its folder is told
    .filter({ hasText: tab })
    // opens after the first build, which takes over a minute in a tab of a busy machine
    .waitFor({ timeout: 240_000 });
  await run("org.statewalker.deploy/deploy", { project: "sales" });
  const uri = "resource://notes/sales";
  const { text } = await run("system.files/read", { uri: `${uri}/index.md` });
  await run("system.files/write", {
    uri: `${uri}/index.md`,
    text: text.replace("# Sales", "# Sales, in work"),
  });
  const site = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
  const shows = (name: string) =>
    site.getByRole("heading", { name, exact: true }).waitFor({ timeout: 60_000 });
  await run("org.statewalker.preview/show", { project: "sales" });
  await beside(page, "Preview");
  await shows("Sales, in work");
  await run("org.statewalker.deploy/open", { deployment: "sales" });
  await shows("Sales");
  return site;
}

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser" || command === "node") {
  await scenarioOn(command);
  console.log("\nOK: every step passed");
} else if (command === "screenshots") {
  const shots: Parameters<typeof pageScreenshots>[1] = [
    // its layout: the explorer and the Git view, the preview and the chats, the problems
    { name: "1-start" },
    // in use: the web app edited, built, previewed, committed, pushed, and edited again
    {
      name: "2-in-use",
      act: inUse,
    },
    // an edit that does not build: its problem in the panel, and over the page that still runs
    {
      name: "3-problem",
      act: async (page) => {
        await inUse(page);
        await page.locator(".typescript-editor .cm-content").click();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("const broken: = 1;\n");
        await page.getByRole("alert").filter({ hasText: "src/main.ts" }).first().waitFor();
      },
    },
    // its tests run after an edit that breaks one: its failure in the Tests view
    {
      name: "6-tests",
      act: async (page) => {
        await inUse(page);
        await runTests(page);
        // its notification covers the view
        await page.getByRole("button", { name: "Close toast" }).first().click();
        await page.waitForTimeout(1000);
      },
    },
    // a site of notebooks: its text in the editor, its page with the cells run (they load
    // notebook-kit's runtime from its CDN)
    { name: "7-notebooks", act: notebooksShot },
    // a build that fails, handed to the assistant: its chat with the message written
    { name: "19-fix", act: fixShot },
    // the same site deployed twice: the release in use, and the one to go back to
    {
      name: "13-deployments",
      act: async (page) => {
        await notebooksShot(page);
        const run = commandOn(page);
        await run("org.statewalker.deploy/deploy", { project: "lab" });
        await run("system.files/write", {
          uri: `${LAB}/index.md`,
          text: (NOTEBOOKS["index.md"] ?? "").replace(/^# .*/m, "# Temperatures, released"),
        });
        await run("org.statewalker.deploy/deploy", { project: "lab" });
        await run("system.files/write", {
          uri: `${LAB}/index.md`,
          text: (NOTEBOOKS["index.md"] ?? "").replace(/^# .*/m, "# Temperatures, in work"),
        });
        await run("org.statewalker.deploy/open", { deployment: "lab" });
        await page
          .locator('[data-panel^="preview-"]')
          .frameLocator("iframe:visible")
          .getByRole("heading", { name: "Temperatures, released" })
          .waitFor({ timeout: 60_000 });
        // the project itself goes on, beside its editor
        await page
          .locator('[data-embed="note.page"]')
          .frameLocator("iframe")
          .getByRole("heading", { name: "Temperatures, in work" })
          .waitFor({ timeout: 60_000 });
        await run("org.statewalker.deploy/show", {});
        await page.getByText("Release 1 ·").waitFor();
        await page.waitForTimeout(1000);
      },
    },
    // a web app from its template: its page in the preview, its Worker's log beside it
    {
      name: "20-web-app",
      act: (page) => webAppRuns(page),
    },
    // the project's folder kept the same in another storage: the icon on both, and its box
    {
      name: "5-folder-sync",
      act: async (page) => {
        const run = commandOn(page);
        for (const [path, text] of Object.entries(FILES))
          await run("system.files/write", { uri: `${PROJECT}/${path}`, text });
        await run("system.files/mount", { name: "backup", backend: "sqlite", root: "backup" });
        await run("org.statewalker.folder-sync/pair", { a: PROJECT, b: COPY, create: true });
        await page.waitForFunction(async (rt) => {
          const { pairs } = await (window as Json).pm.call(
            "runtime",
            rt,
            "run",
            "org.statewalker.folder-sync/list",
            {},
          );
          return pairs[0].state === "synced";
        }, RT);
        await run("system.files/open", { uri: `${PROJECT}/src/main.ts` });
        await page.locator(".cm-content").first().waitFor();
        await run("system.explorer/reveal", { uri: `${COPY}/src/main.ts` });
        await page.locator("[data-mark]").first().click();
        await page.getByRole("dialog").getByText("Last checked").waitFor();
        // the rows and the box follow the run a moment later
        await page.getByText("Not yet", { exact: true }).waitFor({ state: "detached" });
        await page
          .getByText(/Synchronizing/)
          .first()
          .waitFor({ state: "detached" });
      },
    },
    // at phone width: one view at a time
    { name: "4-phone", viewport: PHONE },
    // a project of scripts: one run with its log and its answer, then one that failed at a line
    { name: "6-scripts", act: scripts },
    // what the scripts of a project keep
    { name: "7-data-of-scripts", act: scriptsData },
    // a script that answers requests, open in the preview
    { name: "8-page-of-scripts", act: scriptsPage },
    // what the scripts of a project are given and may do
    { name: "9-access-of-scripts", act: scriptsAccess },
    // the same views on a phone, on a project of the template
    { name: "10-scripts-phone", viewport: PHONE, act: onPhone("Scripts") },
    { name: "11-data-phone", viewport: PHONE, act: onPhone("Data") },
    { name: "12-access-phone", viewport: PHONE, act: onPhone("Variables and grant") },
    // a new project: the templates it can start from
    {
      name: "14-new-project",
      act: async (page) => {
        await askNewProject(page);
        await page.getByRole("dialog").getByLabel("Name").waitFor();
        await page.waitForTimeout(500);
      },
    },
    // the dashboard of the template as it is, deployed
    {
      name: "15-dashboard",
      act: async (page) => {
        const site = await dashboard(page, /^index\.md$/);
        await site.getByText("orders brought").waitFor();
        await site.locator("figure svg, svg[class^=plot]").first().waitFor({ timeout: 60_000 });
        await page.waitForTimeout(1500);
      },
    },
    { name: "16-deployed-phone", viewport: PHONE, act: deployedOnPhone },
    // a fragment made here, installed in this workspace, with its tests
    { name: "21-fragment", act: fragmentRuns },
    // the web app's Worker and its deployment on a phone
    { name: "22-worker-phone", viewport: PHONE, act: (page) => webAppRuns(page, true) },
    {
      name: "23-deployments-phone",
      viewport: PHONE,
      act: async (page) => {
        await webAppRuns(page, true);
        const run = commandOn(page);
        await run("org.statewalker.deploy/deploy", { project: "resource://notes/guests" });
        await run("org.statewalker.deploy/show");
        await page.getByRole("button", { name: "Export…" }).waitFor();
        await page.waitForTimeout(1000);
      },
    },
  ];
  await pageScreenshots(
    app,
    shots.filter(({ name }) => !process.argv[3] || name === process.argv[3]),
  );
} else if (command === "use-page") await usePage(process.argv[3]);
else if (command === "from-sentence") await fromSentence(process.argv[3]);
else
  throw new Error(
    `Unknown command "${command}": browser, node, serve, screenshots, use-page or from-sentence`,
  );

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;
