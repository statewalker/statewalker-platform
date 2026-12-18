// The sandbox application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's view, its
//            frame open (statewalker-platform#340), then its scenario in Chromium
//            (scripts/sandbox.ts): a script in an iframe on a random origin, behind the page's broker
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person

import {
  pageScreenshots,
  runOnHost,
  serve,
  serveLocalPage,
  withChromium,
} from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "browser") {
  await runOnHost(app, "browser", async ({ page: host }) => {
    if (!host) throw new Error("no page");
    console.log("\nThe sandbox's page opens on the view of its layout (#340)");
    await host.open("runtime=alice/sandbox");
    await host.page.locator(".dv-tab", { hasText: "Sandbox" }).first().waitFor();
    // the frame opens: the client half held the page's context before its view was drawn
    await host.page
      .locator("iframe[title=Sandbox]")
      .waitFor({ state: "attached", timeout: 30_000 });
    await host.page.getByTestId("sandbox-origin").waitFor({ timeout: 30_000 });
    console.log("   the sandbox view, its frame open");
  });
  const { sandboxChecks } = await import("./sandbox.ts");
  // its page on this process's server, its runtime in a local host; `run` runs a command of
  // alice/sandbox as alice
  await withChromium(app, (browser) =>
    sandboxChecks(browser, async (port) => {
      const { api, close } = await serveLocalPage(app, port);
      return {
        close,
        run: (command, args) => api("runtime", "alice/sandbox", "run", command, args),
      };
    }),
  );
  console.log("\nOK: the sandbox works");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the sandbox view, its frame open and nothing granted
    { name: "1-start", act: (page) => page.getByTestId("sandbox-origin").waitFor() },
    // in use: List Notes granted, a note listed by the script through the broker
    {
      name: "2-in-use",
      act: async (page) => {
        await page.getByTestId("sandbox-origin").waitFor();
        await page.evaluate(() =>
          (window as Json).pm.call("runtime", "alice/sandbox", "run", "org.statewalker.notes/add", {
            text: "buy bread",
          }),
        );
        await page.getByRole("checkbox", { name: /List Notes/ }).check();
        await page.getByRole("button", { name: "Apply" }).click();
        await page.getByTestId("grant-commands").filter({ hasText: "notes/list" }).waitFor();
        // the default script lists the notes through the broker: its answer shows below it
        await page.getByRole("button", { name: "Run" }).click();
        const answer = page.getByTestId("sandbox-answer").filter({ hasText: "buy bread" });
        await answer.waitFor();
        await answer.scrollIntoViewIfNeeded();
      },
    },
    // at phone width
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
else throw new Error(`Unknown command "${command}": browser, serve or screenshots`);
