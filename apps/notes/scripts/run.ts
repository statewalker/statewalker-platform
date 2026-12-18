// The notes application on its hosts (@statewalker/devkit.app-shell.node/hosts; statewalker-platform#338):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts: the platform's model on notes runtimes, from creating
//            them from the application to export and import); in the browser, then the notes
//            application in two tabs of one server runtime (attach)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person: node and cellb
//            answer /api on this server; browser serves only files, the tab runs CellB

import { localHost } from "@statewalker/core.host.node";
import {
  HOSTS,
  type Host,
  runOnHost,
  serve,
  servePage,
} from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";
import { app } from "./build.ts";
import { scenario } from "./scenario.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

/** Client attach (statewalker/statewalker-root#739): the notes app in two tabs of one runtime on
 * this process's server (a tab's own CellB serves only that tab). Each page attaches: its own
 * Workspace from the runtime's snapshot, with markdown's client half; a write in one tab reaches
 * the other as an event, and that tab's outline, proxied over the runtime's command, recomputes. */
async function attachChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n24. Attach: the notes app in two tabs of one server runtime (#739)");
  const h = localHost(catalog);
  const server = await servePage(app, 8797, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const context = await browser.newContext();
  try {
    const url =
      "http://127.0.0.1:8797/?host=server&runtime=alice/notes&app=org.statewalker.app.notes";
    const NOTE = "resource://notes/welcome.md";
    const open = async () => {
      const tab = await context.newPage();
      tab.on("pageerror", (e) => console.log("page error:", e.message));
      await tab.goto(url);
      await tab.evaluate(() => (window as Json).pm.booted);
      return tab;
    };
    const [one, two] = [await open(), await open()];
    const outline = () =>
      two.evaluate(async (uri) => {
        const resource = (window as Json).pm.workspace.resource(uri);
        const headings = await resource.getById("org.statewalker.markdown/outline").headings();
        return headings.map((h: { text: string }) => h.text) as string[];
      }, NOTE);
    const before = await outline();
    if (!before.includes("Welcome")) throw new Error(`tab two's outline: ${before}`);
    await one.evaluate(
      ([uri]) =>
        (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
          uri,
          text: "# Welcome\n\n## Written in tab one\n",
        }),
      [NOTE],
    );
    await two.waitForFunction((uri) => (window as Json).pm.changes.includes(uri), NOTE, {
      timeout: 10_000,
    });
    const after = await outline();
    if (!after.includes("Written in tab one")) throw new Error(`tab two's outline: ${after}`);
    console.log(`   tab two heard the write of tab one; its outline: ${before} -> ${after}`);
  } finally {
    await context.close();
    server.close();
  }
}

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    await scenario(run);
    if (run.page) await attachChecks(run.page.browser);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")} or serve`);
