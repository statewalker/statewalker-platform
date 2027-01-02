// What a server's keeper sees and deletes in a real browser (statewalker/statewalker-root#1364):
// everybody's applications and keys in Settings > People, found by a word, an application deleted,
// its visitor deleted with the rest, limits, and the clean-up of every night.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";
import { app } from "./build.ts";

type Browser = Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>;

export async function keepingCheck(browser: Browser) {
  console.log("\nA keeper finds and deletes what everybody made (#1364)");
  const h = localHost(catalog, {
    data: mkdtempSync(`${tmpdir()}/notes-keeping-`),
    env: { AUTH_DEV: "0", AUTH_SETUP: "1", AUTH_OPEN: "1" },
  });
  const server = await servePage(app, 0, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const origin = `http://localhost:${(server.address() as AddressInfo).port}/`;
  const ann = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 1100 },
  });
  const bob = await browser.newContext();
  try {
    const page = await ann.newPage();
    const shot = async (name: string) => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    };
    await page.goto(origin);
    await page.getByLabel("Your name").fill("ann");
    await page
      .getByRole("button", { name: /^Continue without|^Start/ })
      .first()
      .click();
    await page.getByRole("button", { name: /^Application / }).waitFor();

    const visitor = await bob.newPage();
    await visitor.goto(origin);
    await visitor.getByRole("button", { name: "Start on This Server" }).click();
    const button = visitor.getByRole("button", { name: /^Application / });
    await button.waitFor();
    const made = (await button.innerText()).trim();

    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "People", exact: true }).first().click();
    const all = page.getByRole("region", { name: "Applications" });
    await all.getByText(made).waitFor();
    assert.equal(await all.getByRole("listitem").count(), 2);
    const keys = page.getByRole("button", { name: /^Keys of (?!ann)/ });
    const who = (await keys.getAttribute("aria-label"))?.slice("Keys of ".length) ?? "";
    await keys.click();
    await shot("people");
    await page.getByLabel("Search people and applications").fill(made);
    await page.getByText("Nobody found.").waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('section[aria-label="Applications"] li').length === 1,
    );
    console.log("   she sees their applications and keys, and finds one by its name");

    await all.getByRole("button", { name: `Delete the application ${made}…` }).click();
    await shot("people-delete-application");
    await all.getByRole("button", { name: "Delete", exact: true }).click();
    await all.getByText(/can be restored until/).waitFor();
    await visitor
      .getByText(/access (ended|to this)/i)
      .first()
      .waitFor();
    console.log("   deleted, it closes for the visitor, and can be restored");

    await page.getByLabel("Search people and applications").fill(who);
    await page.getByRole("button", { name: `Delete ${who}…` }).click();
    await shot("people-delete-person");
    await page.getByRole("button", { name: "Delete for Good" }).click();
    await page.getByText("Nobody found.").waitFor();
    await all.getByText("No applications found.").waitFor();
    await page.getByLabel("Search people and applications").fill("");
    console.log("   the visitor deleted, with the rest of theirs");

    await page.getByLabel("Visitors: Storage (MB)").fill("50");
    await page.getByRole("button", { name: "Save Limits" }).click();
    await page.getByRole("button", { name: "Show Who That Is" }).click();
    await page.getByText("No visitor was away for so long.").waitFor();
    await page.getByRole("switch", { name: "Clean up every night" }).click();
    await page.getByText("Clean up every night: visitors away for 90 days").waitFor();
    await page.getByRole("switch", { name: "Clean up every night" }).scrollIntoViewIfNeeded();
    await shot("people-limits");
    console.log("   limits set, and the clean-up of every night turned on");
  } finally {
    await ann.close();
    await bob.close();
    server.close();
    await h.close();
  }
}
