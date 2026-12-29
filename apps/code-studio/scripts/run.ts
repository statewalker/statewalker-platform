// The code studio on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views (the
//            explorer, the Git view, the chats and the problems; statewalker-platform#340); then
//            the scenario (scripts/code-studio.ts) through the page, with the editor's tab and the
//            preview's frame on its session origin seen in Chromium
//   `node scripts/run.ts node`  the scenario on the Node host, through its edge
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageScreenshots, runOnHost, serve } from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";
import { app } from "./build.ts";
import { COPY, codeStudioScenario, FILES, PROJECT, RT } from "./code-studio.ts";
import { serveGit } from "./git-server.ts";

/** The tabs of its layout, exactly. */
export const LAYOUT = ["Explorer", "Preview", "Git: notes", "Chats", "Problems"];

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
        for (const title of LAYOUT)
          await page.page
            .locator(".dv-tab")
            .filter({ hasText: new RegExp(`^${title}$`) })
            .first()
            .waitFor();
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

/** The Problems view's builds table, in its quarter-width panel, shows every column: its
 * container does not scroll sideways (statewalker-platform#397). */
async function builds(page: Page) {
  const table = page.locator('[data-panel^="build-problems"] [data-slot="table-container"]');
  await table.first().waitFor();
  const overflow = await table
    .first()
    .evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  if (overflow.scroll > overflow.client + 1)
    throw new Error(`the builds table is clipped: ${overflow.scroll} > ${overflow.client} px`);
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
  console.log("   the Problems view's builds table fits its quarter-width panel (#397)");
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
}

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser" || command === "node") {
  await scenarioOn(command);
  console.log("\nOK: every step passed");
} else if (command === "screenshots") {
  await pageScreenshots(app, [
    // its layout: the explorer, the Git view, the chats, the problems
    { name: "1-start" },
    // in use: the web app edited, built, previewed, committed, pushed, and edited again
    {
      name: "2-in-use",
      act: async (page) => {
        const run = (id: string, args: object) =>
          page.evaluate(
            ([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args),
            [RT, id, args] as const,
          );
        for (const [path, text] of Object.entries(FILES))
          await run("system.files/write", { uri: `${PROJECT}/${path}`, text });
        await run("org.statewalker.build/build", { project: "web" });
        await run("org.statewalker.git/init", { project: PROJECT });
        await run("org.statewalker.git/commit", { project: PROJECT, message: "A web app" });
        await run("org.statewalker.preview/show", { project: "web" });
        await run("system.files/open", { uri: `${PROJECT}/src/main.ts` });
        await page.locator(".cm-content").first().waitFor();
        await page.waitForTimeout(2000);
      },
    },
    // the project's folder kept the same in another storage: the icon on both, and its box
    {
      name: "4-folder-sync",
      act: async (page) => {
        const run = (id: string, args: object = {}) =>
          page.evaluate(
            ([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args),
            [RT, id, args] as const,
          );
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
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
} else throw new Error(`Unknown command "${command}": browser, node, serve or screenshots`);

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;
