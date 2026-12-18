// The code studio on its hosts (@statewalker/devkit.app-shell.node/hosts):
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
import { pageScreenshots, runOnHost, serve } from "@statewalker/devkit.app-shell.node/hosts";
import type { Page } from "playwright-core";
import { app } from "./build.ts";
import { codeStudioScenario, FILES, PROJECT, RT } from "./code-studio.ts";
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

/** What a person sees: the editor's tab, the preview's frame showing the built page. */
async function onThePage(page: Page, preview: string) {
  console.log("\nOn the page");
  await page
    .locator(".dv-tab")
    .filter({ hasText: /main\.ts/ })
    .first()
    .waitFor();
  console.log("   the TypeScript editor's tab, src/main.ts");
  await page
    .locator(".dv-tab")
    .filter({ hasText: /Preview/ })
    .first()
    .click();
  const frame = page.frameLocator("iframe").first();
  await frame.locator("#greeting", { hasText: "Hi, Alice and Bob!" }).waitFor({ timeout: 30_000 });
  console.log(`   the preview (${preview}) shows the built page: "Hi, Alice and Bob!"`);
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
    // in use: the web app edited, built, previewed, committed, pushed, and edited by an agent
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
    // at phone width: one view at a time
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
} else throw new Error(`Unknown command "${command}": browser, node, serve or screenshots`);

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;
