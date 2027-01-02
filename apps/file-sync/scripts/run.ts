// The file-sync application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views (the
//            explorer and the Sync view; statewalker-platform#340), on no mesh; then two peers,
//            each runtime in its own tab, on one HTTPeers mesh through a relay, share a folder
//            and see each other's changes (scripts/browser-mesh.ts, statewalker-platform#369)
//   `node scripts/run.ts node`  two peers in Chromium, each page on its own Node host, the hosts on
//            one HTTPeers mesh (scripts/machines.ts): Alice shares a folder from her Sync view,
//            Bob joins it from his and syncs; each sees the other's changes in the explorer
//            (scripts/file-sync.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views at deviceScaleFactor 2, into tests/screenshots/
//            (statewalker-platform#338): on the browser host at start and at phone width, and in
//            use on the Node hosts (the scenario's pages)

import {
  pageScreenshots,
  runOnHost,
  serve,
  withChromium,
} from "@statewalker/devkit.app.node/hosts";
import { app, root } from "./build.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);

async function layoutOnBrowser() {
  await runOnHost(app, "browser", async ({ page: host }) => {
    if (!host) throw new Error("no page");
    console.log("\nThe file-sync page opens on the views of its layout (#340)");
    await host.open("runtime=alice/file-sync");
    // the tabs' titles exactly: a surface's id ("file-sync-alice") is no title
    for (const title of [/^Explorer$/, /^Sync with Another Server$/])
      await host.page.locator(".dv-tab").filter({ hasText: title }).first().waitFor();
    console.log("   the explorer and the Sync view, its tab named by the fragment's client half");
    await host.page.getByText("This server is not linked to other devices").first().waitFor();
    console.log("   the Sync view says the tab's host is on no mesh");
  });
}

if (command === "browser") {
  await layoutOnBrowser();
  const { browserMeshScenario } = await import("./browser-mesh.ts");
  await withChromium(app, (browser) => browserMeshScenario(browser, `${root}data`));
  console.log("\nOK: two peers share a folder and see each other's changes (browser host)");
} else if (command === "node") {
  const { fileSyncScenario } = await import("./file-sync.ts");
  await withChromium(app, (browser) => fileSyncScenario(browser, `${root}data`));
  console.log("\nOK: two peers share a folder and see each other's changes (Node hosts)");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots") {
  await pageScreenshots(app, [
    // its layout: the explorer and the Sync view (this tab's host on no mesh)
    { name: "1-start" },
    // at phone width: one view at a time
    { name: "4-phone", viewport: { width: 390, height: 800 } },
  ]);
  // in use: Alice's and Bob's pages on their Node hosts, after a share, a join and a sync
  const { fileSyncScenario } = await import("./file-sync.ts");
  await withChromium(app, (browser) =>
    fileSyncScenario(browser, `${root}data`, `${root}tests/screenshots`),
  );
} else throw new Error(`Unknown command "${command}": browser, node, serve or screenshots`);
