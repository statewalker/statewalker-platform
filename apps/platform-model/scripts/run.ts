// The platform model's cross-host scenario: `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`,
// on @statewalker/devkit.app-shell.node's hosts (`runOnHost`: how each host starts, sleeps and is
// reached; statewalker-platform#338). Every host runs scripts/scenario.ts; the browser host then
// drives the page by clicks (the files app, phones, attach and apps/files' data).
//
// `node scripts/run.ts serve <node|cellb|browser> [port]` serves the page (web/) for a person:
// node and cellb answer /api on this server; `browser` serves only files, the tab runs CellB.
// PeerShare, the sandbox and the processes are apps/peershare, apps/sandbox and apps/processes
// (statewalker-platform#338).

import { localHost } from "@statewalker/core.host.node";
import {
  type Connect,
  type Fetcher,
  type HostApp,
  type HostPage,
  type HostRun,
  runOnHost,
  serve,
  servePage as serveAppPage,
} from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../apps/catalog.ts";
import { buildCloudflare, buildWeb, buildWorkerd, root } from "./build.ts";
import { scenario } from "./scenario.ts";

const host = process.argv[2] ?? "node";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

/** This application, as the hosts run it. */
export const app: HostApp = {
  root,
  name: "platform-model",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};

/** The page (web/) on 127.0.0.1:`port`, the JSON API and connections through the host's. */
const servePage = (port: number, fetch?: Fetcher, connect?: Connect) =>
  serveAppPage(app, port, fetch, connect);

/** The scenario on every host but the browser. */
const onHost = (name: "node" | "workerd" | "cloudflare" | "cellb" | "bun") => () =>
  runOnHost(app, name, (run) => scenario(run));

/** The browser: the scenario through the page, then the page driven by clicks. */
const runBrowser = () =>
  runOnHost(app, "browser", async (run: HostRun) => {
    await scenario(run);
    await attachChecks((run.page as HostPage).browser);
    await layoutChecks((run.page as HostPage).browser, (run.page as HostPage).origin);
    console.log("\nOK: the page works");
  });

/** Each application opens on its own views (statewalker-platform#340): its page, on the browser
 * host, shows the panels its layout declares. The other applications' are their folders'
 * (`run.ts browser`). */
async function layoutChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
  origin: string,
) {
  console.log("\n26. Each application opens on the views of its layout (#340)");
  const expected: Record<string, string[]> = {
    notes: ["Explorer", "Notes"],
  };
  for (const [name, tabs] of Object.entries(expected)) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      page.on("pageerror", (e) => console.log("page error:", e.message));
      await page.goto(
        `${origin}/?host=browser&runtime=layout/${name}&app=org.statewalker.app.${name}`,
      );
      await page.evaluate(() => (window as Json).pm.booted);
      for (const title of tabs) await page.locator(".dv-tab", { hasText: title }).first().waitFor();
      const shown = (await page.locator(".dv-tab").allTextContents()).map((t) => t.trim());
      console.log(`   ${name}: ${shown.join(", ")}`);
    } finally {
      await context.close();
    }
  }
}

/** Client attach (statewalker/statewalker-root#739): the notes app in two tabs of one runtime on
 * this process's server (a tab's own CellB serves only that tab). Each page attaches: its own
 * Workspace from the runtime's snapshot, with markdown's client half; a write in one tab reaches
 * the other as an event, and that tab's outline, proxied over the runtime's command, recomputes. */
async function attachChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n24. Attach: the notes app in two tabs of one server runtime (#739)");
  const h = localHost(catalog);
  const server = await servePage(8797, h.fetch, async (name, kind, token) => {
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

const hosts: Record<string, () => Promise<unknown>> = {
  node: onHost("node"),
  workerd: onHost("workerd"),
  cloudflare: onHost("cloudflare"),
  cellb: onHost("cellb"),
  bun: onHost("bun"),
  browser: runBrowser,
  serve: () => serve(app, process.argv[3] ?? "node", Number(process.argv[4] ?? 8080)),
};
const run = hosts[host];
if (!run)
  throw new Error(
    `Unknown host "${host}": node, workerd, cloudflare, cellb, bun, browser or serve`,
  );
await run();
