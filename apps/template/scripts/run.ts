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
import type { Page } from "playwright-core";
import { app } from "./build.ts";
import { templateScenario } from "./scenario.ts";

/** Greets Grace later from the Hello view: the Jobs list shows her job (on a phone, its tab of
 * the stack brought to the front). */
async function greetLater(page: Page, phone = false) {
  await page.getByRole("textbox").first().fill("Grace");
  await page.getByRole("button", { name: "Greet later" }).click();
  if (phone) await page.getByText("Jobs", { exact: true }).first().click();
  await page.getByText("Greet Grace", { exact: true }).waitFor();
}

/** Opens Grace's job from the Jobs list and waits until it greeted her. */
async function openJob(page: Page, phone = false) {
  await greetLater(page, phone);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByText("Greeting Grace", { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText("Result", { exact: true }).waitFor({ timeout: 30_000 });
}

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
      await run.page.page.getByRole("button", { name: "Greet", exact: true }).waitFor();
      console.log(
        "   the Hello view, its tab named by its view type (no client half, statewalker-root#1007)",
      );
      await run.page.page
        .locator(".dv-tab")
        .filter({ hasText: /^Jobs$/ })
        .first()
        .waitFor();
      console.log("   and alice's Jobs list beside it (system.jobs)");
      // its brand's page names no platform (statewalker/statewalker-root#917)
      const shown = await run.page.page.evaluate(
        () => `${document.title}\n${document.body.innerText}`,
      );
      if (/cellb|statewalker/i.test(shown))
        throw new Error(`The page names the platform: ${shown.match(/.*(cellb|statewalker).*/i)}`);
      console.log("   its page names no platform (#917)");
    }
    await templateScenario(run);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the Hello view
    {
      name: "1-start",
      act: (page) => page.getByRole("button", { name: "Greet", exact: true }).waitFor(),
    },
    // in use: a name typed and greeted, the count shown
    {
      name: "2-in-use",
      act: async (page) => {
        await page.getByRole("textbox").first().fill("Grace");
        await page.getByRole("button", { name: "Greet", exact: true }).click();
        await page.getByText("Hello, Grace!").waitFor();
      },
    },
    // at phone width
    {
      name: "3-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => page.getByRole("button", { name: "Greet", exact: true }).waitFor(),
    },
    // the Jobs list: a greeting later running as alice's job (system.jobs)
    { name: "4-jobs", act: (page) => greetLater(page) },
    // a job's view: its progress, its log and its result
    { name: "5-job", act: (page) => openJob(page) },
    // both at phone width
    {
      name: "6-jobs-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => greetLater(page, true),
    },
    {
      name: "7-job-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => openJob(page, true),
    },
    // its brand in the dark theme: the dark tokens and logo (statewalker/statewalker-root#915)
    {
      name: "8-dark",
      act: async (page) => {
        await page.getByRole("button", { name: "Greet", exact: true }).waitFor();
        await page.evaluate(() => document.documentElement.classList.add("dark"));
      },
    },
  ]);
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")}, serve or screenshots`);
