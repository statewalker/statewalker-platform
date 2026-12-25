// The chat application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts browser`  its page on the browser host opens on its layout's views: the
//            explorer, the wiki and the chats (statewalker-platform#340)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import { pageScreenshots, runOnHost, serve } from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";
import { app } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

/** Runs a command of the page's runtime, as the page's user. */
const runIn = (page: Page, id: string, args: object = {}) =>
  page.evaluate(
    ([id, args]) => (window as Json).pm.call("runtime", "alice/chat", "run", id, args),
    [id, args] as const,
  );

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "serve") await serve(app, kind, Number(port));
else if (command === "browser") {
  await runOnHost(app, "browser", async ({ page: host }) => {
    if (!host) throw new Error("no page");
    console.log("\nThe chat's page opens on the views of its layout (#340)");
    await host.open("runtime=alice/chat");
    for (const title of ["Explorer", "Wiki", "Chats"])
      await host.page.locator(".dv-tab", { hasText: title }).first().waitFor();
    console.log("   the explorer, the wiki and the chats");
    const page = host.page;
    // the Wiki view's wikis follow the files (#347): a folder written becomes a wiki in its list
    await page.getByText("No wiki yet", { exact: false }).first().waitFor();
    await runIn(page, "system.files/write", {
      uri: "resource://notes/guide/sky.md",
      text: "# Sky\nThe sky is blue because of Rayleigh scattering.\n",
    });
    await page.getByText("No wiki yet", { exact: false }).first().waitFor({ state: "detached" });
    console.log("   a folder written: the Wiki view lists it, without a reopen (#347)");
    // opening an open chat brings its tab to the front (#347)
    const { id } = (await runIn(page, "org.statewalker.chat/new", { title: "Sky" })) as {
      id: string;
    };
    const sky = page.locator(".dv-tab", { hasText: "Sky" }).first();
    await page.locator(".dv-tab", { hasText: "Wiki" }).first().click();
    await runIn(page, "org.statewalker.chat/open", { id });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".dv-tab.dv-active-tab")].some((t) =>
          t.textContent?.includes("Sky"),
        ),
      undefined,
      { timeout: 10_000 },
    );
    await sky.waitFor();
    console.log("   an open chat opened again comes to the front of its group (#347)");
    // a search result opens its file at the page found
    const made = await page.context().newPage();
    await made.setContent(
      ["Plan", "Rooms", "The kitchen deposit is paid."]
        .map((text) => `<p style="break-after: page">${text}</p>`)
        .join(""),
    );
    const base64 = (await made.pdf()).toString("base64");
    await made.close();
    await runIn(page, "system.files/write", { uri: "resource://notes/guide/report.pdf", base64 });
    await runIn(page, "org.statewalker.search/show");
    await page.getByPlaceholder("Search the projects").fill("kitchen deposit");
    await page.getByPlaceholder("Search the projects").press("Enter");
    await page.getByRole("button", { name: /^Open .*report\.pdf/ }).click();
    await page.waitForFunction(
      () => document.querySelector<HTMLInputElement>('input[aria-label="Page"]')?.value === "3",
      undefined,
      { timeout: 30_000 },
    );
    console.log("   a search result in a PDF opens it at its page");
  });
  console.log("\nOK: every step passed");
} else if (command === "screenshots")
  await pageScreenshots(app, [
    // its layout: the explorer, the wiki and the chats
    { name: "1-start" },
    // in use: a wiki of two files, a chat, the wiki's answer
    {
      name: "2-in-use",
      act: async (page) => {
        await runIn(page, "system.files/write", {
          uri: "resource://notes/guide/setup.md",
          text: "# Install\nRun the installer, then restart.\n\n# Index\nThe index persists to disk.\n",
        });
        await runIn(page, "system.files/write", {
          uri: "resource://notes/guide/sky.md",
          text: "# Sky\nThe sky is blue because of Rayleigh scattering.\n",
        });
        const { id } = (await runIn(page, "org.statewalker.chat/new", { title: "Sky" })) as {
          id: string;
        };
        await runIn(page, "org.statewalker.chat/open", { id }); // in front of the wiki's group
        // the wiki back in front: its list names the guide, its answer cites it
        await page.locator(".dv-tab", { hasText: "Wiki" }).first().click();
        await page.getByPlaceholder("Ask the wikis").fill("Why is the sky blue?");
        await page.getByRole("button", { name: "Ask", exact: true }).click();
        await page.waitForTimeout(1500);
      },
    },
    // at phone width: one view at a time
    { name: "3-phone", viewport: { width: 390, height: 800 } },
  ]);
else throw new Error(`Unknown command "${command}": browser, serve or screenshots`);
