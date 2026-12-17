// The PeerShare application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views (the
//            explorer and the Sharer; statewalker-platform#340), then its scenario in Chromium
//            (scripts/peershare.ts): two members, a relay, a local proxy, a Service in a session
//            origin of its own
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import {
  pageScreenshots,
  runOnHost,
  serve,
  serveLocalPage,
  withChromium,
} from "@statewalker/devkit.app-shell.node/hosts";
import { app, root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "browser") {
  await runOnHost(app, "browser", async ({ page: host }) => {
    if (!host) throw new Error("no page");
    console.log("\nPeerShare's page opens on the views of its layout (#340)");
    await host.open("runtime=alice/peershare");
    for (const title of ["Explorer", "PeerShare"])
      await host.page.locator(".dv-tab", { hasText: title }).first().waitFor();
    console.log("   the explorer and the Sharer");
  });
  const { peershareChecks } = await import("./peershare.ts");
  await withChromium(app, (browser) =>
    peershareChecks(browser, `${root}data`, (port) => serveLocalPage(app, port)),
  );
  console.log("\nOK: PeerShare works");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the explorer and the Sharer
    { name: "1-start" },
    // in use: a name, two Services (one hidden from Guests)
    {
      name: "2-in-use",
      act: async (page) => {
        const run = (id: string, args: object = {}) =>
          page.evaluate(
            ([id, args]) => (window as Json).pm.call("runtime", "alice/peershare", "run", id, args),
            [id, args] as const,
          );
        await run("org.statewalker.peershare/set-name", { name: "Alice's laptop" });
        await run("org.statewalker.peershare/add-service", {
          name: "Notes app",
          kind: "bridged",
          target: "http://localhost:5173",
        });
        await run("org.statewalker.peershare/add-service", {
          name: "Admin",
          kind: "bridged",
          target: "http://localhost:9000",
        });
      },
    },
    // at phone width: one view at a time
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
else throw new Error(`Unknown command "${command}": browser, serve or screenshots`);
