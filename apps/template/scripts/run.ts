// The template on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts) on that host; in the browser, first that its page opens
//            on the view of its layout, the Hello view (statewalker-platform#340)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person: node, the app
//            runtime in this process, its objects kept in data/serve-node (a restart keeps them);
//            browser, only the files: the tab runs the app runtime itself (CellB, ?host=browser)
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
} from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { templateScenario } from "./scenario.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    if (run.page) {
      console.log("\nThe template's page opens on the view of its layout (#340)");
      await run.page.open("runtime=layout/template");
      await run.page.page
        .locator(".dv-tab")
        .filter({ hasText: /^Hello$/ })
        .first()
        .waitFor();
      await run.page.page.getByRole("button", { name: "Greet" }).waitFor();
      console.log("   the Hello view, its tab named by the fragment's client half");
    }
    await templateScenario(run);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the Hello view
    { name: "1-start", act: (page) => page.getByRole("button", { name: "Greet" }).waitFor() },
    // in use: a name typed and greeted, the count shown
    {
      name: "2-in-use",
      act: async (page) => {
        await page.getByRole("textbox").first().fill("Grace");
        await page.getByRole("button", { name: "Greet" }).click();
        await page.getByText("Hello, Grace!").waitFor();
      },
    },
    // at phone width
    {
      name: "3-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => page.getByRole("button", { name: "Greet" }).waitFor(),
    },
  ]);
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")}, serve or screenshots`);
