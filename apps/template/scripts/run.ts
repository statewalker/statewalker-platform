// The template on its hosts (@statewalker/devkit.app.node/hosts):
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
} from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";
import { app } from "./build.ts";
import { templateScenario } from "./scenario.ts";

/** The Jobs list, not the job in the Hello view's slot. */
const jobsList = (page: Page) => page.locator('[data-panel^="jobs-"], [data-drawer]');

/** The Jobs list's icon in the page's bar. */
const jobsIcon = (page: Page) =>
  page.locator("[data-rail]").and(page.getByRole("button", { name: "Jobs", exact: true }));

/** Greets Grace later from the Hello view, which shows the job in its slot; the Jobs list shows it
 * too (on a phone, in the drawer of its side). */
async function greetLater(page: Page, phone = false) {
  await page.getByRole("textbox").first().fill("Grace");
  await page.getByRole("button", { name: "Greet later" }).click();
  await page.locator('[data-view-slot="job"]').getByText("Greet Grace").first().waitFor();
  if (phone) await page.getByRole("navigation").last().getByRole("button").last().click();
  else await jobsIcon(page).click();
  await jobsList(page).getByText("Greet Grace", { exact: true }).waitFor();
}

/** Opens Grace's job from the Jobs list and waits until it greeted her. */
async function openJob(page: Page, phone = false) {
  await greetLater(page, phone);
  await jobsList(page).getByRole("button", { name: "Open", exact: true }).click();
  const job = page.locator('[data-panel^="job-"], [data-drawer]');
  await job.getByText("Greeting Grace", { exact: true }).waitFor({ timeout: 30_000 });
  await job.getByText("Result", { exact: true }).waitFor({ timeout: 30_000 });
}

/** Opens the Team view from the View menu and lets bob in as an editor. */
async function openTeam(page: Page) {
  // on a phone the menus are behind one button
  const phone = page.getByRole("menuitem", { name: "Menu", exact: true });
  if (await phone.isVisible()) await phone.click();
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Team", exact: true }).click();
  await page.getByText("Nobody else has access yet.").waitFor();
  await page.getByLabel("Name", { exact: true }).last().fill("bob");
  await page.getByText("Editor", { exact: true }).last().click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("bob: Editor", { exact: true }).waitFor();
}

/** Lets bob in, then removes them: the page asks first. */
async function letIn(page: Page) {
  await openTeam(page);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByText("Remove bob from the team?").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByText("bob no longer has access.").waitFor();
}

/** Moves the Jobs list from its tab's menu, by the keyboard alone, and opens it again: the choice is
 * remembered over the layout's place (statewalker/statewalker-root#1060). */
async function moveJobs(page: Page) {
  const tab = page
    .locator(".dv-tab")
    .filter({ hasText: /^Jobs$/ })
    .first();
  // the side it is at, whichever it is
  const place = () => tab.evaluate((e) => e.closest("[data-place]")?.getAttribute("data-place"));
  const pick = async (entry: string) => {
    await tab.focus();
    await page.keyboard.press("Shift+F10");
    const item = page.getByRole("menuitem", { name: entry, exact: true });
    await item.waitFor();
    await item.press("Enter");
    await item.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.matches(".dv-tab"));
  };
  const start = await place();
  await pick("Move to the left");
  if ((await place()) !== "start") throw new Error(`Jobs did not move left: ${await place()}`);
  await tab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Close", exact: true }).press("Enter");
  await tab.waitFor({ state: "detached" });
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Jobs", exact: true }).click();
  await tab.waitFor();
  if ((await place()) !== "start") throw new Error(`Jobs opened again at the ${await place()}`);
  await pick("Reset location");
  if (start !== "below" || (await place()) !== "below")
    throw new Error(`Reset location left Jobs at the ${await place()}, not the ${start}`);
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
      await jobsIcon(run.page.page).click();
      await run.page.page
        .locator(".dv-tab")
        .filter({ hasText: /^Jobs$/ })
        .first()
        .waitFor();
      console.log("   and, from its icon in the bar, alice's Jobs list under it (system.jobs)");
      await moveJobs(run.page.page);
      console.log(
        "   moved by its tab's menu with the keyboard, and opened again where it was moved",
      );
      await letIn(run.page.page);
      console.log("   and, from the View menu, the Team view: bob let in, then removed once asked");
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
    // who may use the workspace: bob let in as an editor (system.members)
    { name: "9-team", act: (page) => openTeam(page) },
    {
      name: "10-team-phone",
      viewport: { width: 390, height: 800 },
      act: (page) => openTeam(page),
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
