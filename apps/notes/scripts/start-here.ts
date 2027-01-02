// Somebody who starts in their browser, without the server (statewalker/statewalker-root#1376): no
// invite, two applications, the network off, then one of them moved to the server, which learns who
// they are as it comes, and taken back. Each side lists what is on the other.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { cellbHost, servePage } from "@statewalker/devkit.app.node/hosts";
import { AddNote, ListNotes } from "@statewalker/fragment.notes/api";
import { app } from "./build.ts";

type Browser = Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>;
// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

export async function startHereCheck(browser: Browser) {
  console.log("\nSomebody starts in their browser, and moves to the server later (#1376)");
  await app.buildWorkerd();
  const at = mkdtempSync(`${tmpdir()}/notes-start-`);
  const vars = { AUTH_DEV: "0", AUTH_OPEN: "1", AUTH_ARRIVALS: "1" };
  const h = await cellbHost(app, `${at}/project`, `${at}/data`, vars);
  const server = await servePage(app, 0, h.fetch, h.connect);
  const origin = `http://localhost:${(server.address() as AddressInfo).port}/`;
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await context.newPage();
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const inTab = (url: URL) => url.search.includes("host=browser");
  const booted = async () => {
    await page.waitForFunction(() => (window as Json).pm);
    await page.evaluate(() => (window as Json).pm.booted);
    const id = /#app=([a-z0-9]{12})$/.exec(page.url())?.[1];
    assert.ok(id, `the address has the application's ID: ${page.url()}`);
    return id;
  };
  const run = (command: { id: string }, input: object = {}): Promise<Json> =>
    page.evaluate(([id, input]) => (window as Json).pm.run(id, input), [
      command.id,
      input,
    ] as const);
  const notes = async () => JSON.stringify(await run(ListNotes));
  const menu = () => page.getByRole("button", { name: /^Application / }).click();
  const move = async (button: RegExp) => {
    await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Move This Application…" }).click();
    await page.getByRole("dialog").getByRole("button", { name: button }).click();
  };
  try {
    await page.goto(origin);
    const start = page.getByRole("button", { name: "Start in This Browser" });
    await start.waitFor();
    await shot("start-here");
    await start.click();
    await page.waitForURL(inTab);
    const first = await booted();
    await run(AddNote, { text: "Made on my own" });
    await menu();
    await page.getByText(/^On localhost/).waitFor();
    // the address changes first and the page loads again after it: wait for the page that comes
    await page.evaluate(() => ((window as Json).leaving = true));
    await page.getByRole("menuitem", { name: "New Application" }).click();
    await page.waitForURL((url) => !url.hash.endsWith(first));
    await page.waitForFunction(() => !(window as Json).leaving);
    const second = await booted();
    assert.doesNotMatch(await notes(), /Made on my own/);
    await run(AddNote, { text: "The second one" });
    console.log("   two applications in the browser, and nobody asked who they are");

    await page.waitForFunction(
      async () => !!(await navigator.serviceWorker.getRegistration())?.active,
      undefined,
      { timeout: 60_000 },
    );
    await context.setOffline(true);
    await page.reload();
    assert.equal(await booted(), second);
    assert.match(await notes(), /The second one/);
    await context.setOffline(false);
    // the plain address goes on where they work
    await page.goto("about:blank");
    await page.goto(origin);
    await page.waitForURL(inTab);
    assert.equal(await booted(), second);
    console.log("   without a network too, and the plain address leads back there");

    await page.goto("about:blank");
    await page.goto(`${origin}?host=browser#app=${first}`);
    assert.equal(await booted(), first);
    await move(/^Move to localhost/);
    await page.waitForURL((url) => !inTab(url));
    assert.equal(await booted(), first);
    assert.match(await notes(), /Made on my own/);
    await menu();
    await page.getByText("In This Browser").waitFor();
    assert.equal(await page.locator(`[data-application="${second}"]`).count(), 1);
    await shot("both-places");
    console.log("   one moved to the server, with its ID; the other is listed as in this browser");

    await page.locator(`[data-application="${second}"]`).click();
    await page.waitForURL(inTab);
    assert.equal(await booted(), second);
    await menu();
    await page.locator(`[data-application="${first}"]`).waitFor();
    await shot("both-places-tab");
    await page.locator(`[data-application="${first}"]`).click();
    await page.waitForURL((url) => !inTab(url));
    assert.equal(await booted(), first);
    await move(/^Take Offline$/);
    await page.waitForURL(inTab);
    assert.equal(await booted(), first);
    assert.match(await notes(), /Made on my own/);
    console.log("   switched between both, and taken back into the browser");
  } finally {
    await context.close();
    server.close();
    await h.close();
  }
}
