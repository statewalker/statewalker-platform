// The notes application moved, running, from a browser tab to a CellB server
// (statewalker/statewalker-root#1222): with its notes, a file, what search finds and an export half
// done, by the page's own "Move This Application…". Bob's notes on the server go on meanwhile, and the tab says
// where the application went. Then the way back (#1223): taken offline from the server's page, worked
// on, brought back; and taken again, where the server opens its copy and the late browser keeps its
// own.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { cellbHost, servePage } from "@statewalker/devkit.app.node/hosts";
import { AddNote, ListNotes } from "@statewalker/fragment.notes/api";
import { ID as EXPORT, ExportSlowly, ListExports } from "@statewalker/fragment.notes-export/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { app } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;
type Browser = Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>;

const ID = "alice/notes";
const FILE = "resource://notes/moved.md";

export async function moveCheck(browser: Browser) {
  console.log("\nThe notes application moves from this tab to a CellB server (#1222)");
  await app.buildWorkerd({ devLogin: true });
  const at = mkdtempSync(`${tmpdir()}/notes-move-`);
  const h = await cellbHost(app, `${at}/project`, `${at}/data`, { AUTH_ARRIVALS: "alice" });
  const server = await servePage(app, 0, h.fetch, h.connect);
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const open = async (query: string) => {
      await page.goto(`${origin}/?${query}`);
      // it may have gone on to another page by itself, whose script has not run yet
      await page.waitForFunction(() => (window as Json).pm);
      return page.evaluate(() =>
        (window as Json).pm.booted.then(
          () => "",
          (e: Error) => e.message,
        ),
      );
    };
    /** The page went elsewhere by itself: its application runs there. */
    const booted = async () => {
      await page.waitForFunction(() => (window as Json).pm);
      await page.evaluate(() => (window as Json).pm.booted);
    };
    const moveTo = async () => {
      await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
      await page.getByRole("menuitem", { name: "File", exact: true }).click();
      await page.getByRole("menuitem", { name: "Move This Application…" }).click();
    };
    const rt = (id: string, method: string, ...args: unknown[]): Promise<Json> =>
      page.evaluate(
        ([id, method, args]) =>
          (window as Json).pm.call("runtime", id, method, ...(args as unknown[])),
        [id, method, args] as const,
      );
    const run = (id: string, command: { id: string }, input: object = {}) =>
      rt(id, "run", command.id, input);

    assert.equal(await open(`runtime=bob/notes`), "");
    await run("bob/notes", AddNote, { text: "Bob's own" });

    assert.equal(await open("host=browser"), "");
    await rt(ID, "install", EXPORT);
    await run(ID, AddNote, { text: "Written in the tab" });
    await run(ID, WriteFile, { uri: FILE, text: "# Slates\n\nThe quarry opens on Monday.\n" });
    const search = () => run(ID, { id: "org.statewalker.search/search" }, { query: "quarry" });
    const found = async () => {
      for (let n = 0; n < 50; n++) {
        const hits = JSON.stringify(await search());
        if (hits.includes("moved.md")) return;
        await page.waitForTimeout(200);
      }
      throw new Error("search does not find the file");
    };
    await found();
    await run(ID, AddNote, { text: "And another" });
    await run(ID, ExportSlowly, { batch: 1, delay_ms: 8000 });
    await page.waitForTimeout(1000);
    assert.deepEqual((await run(ID, ListExports)).exports, []); // half done

    await moveTo();
    const move = page.getByRole("dialog").getByRole("button", { name: /^Move to 127/ });
    await move.waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/move.png` });
    await move.click();
    await page.waitForURL((url) => !url.search.includes("host=browser"));
    await booted();
    if (process.env.SHOTS) {
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${process.env.SHOTS}/moved.png` });
    }

    assert.match(JSON.stringify(await run(ID, ListNotes)), /Written in the tab/);
    assert.match(JSON.stringify(await run(ID, ReadFile, { uri: FILE })), /quarry/);
    await found();
    for (let n = 0; !(await run(ID, ListExports)).exports.length; n++) {
      assert.ok(n < 60, "the export goes on there");
      await page.waitForTimeout(500);
    }
    assert.match(JSON.stringify(await run("bob/notes", ListNotes)), /Bob's own/);
    console.log("   its notes, file, search and export went on there; bob's notes stayed");

    assert.match(await open("host=browser"), /moved to/);
    await page.getByRole("button", { name: "Open It There" }).click();
    await page.waitForURL((url) => !url.search.includes("host=browser"));
    console.log("   the tab says where it went");

    const place = async (button: RegExp, shot: string) => {
      await booted();
      await moveTo();
      const found = page.getByRole("dialog").getByRole("button", { name: button });
      await found.waitFor();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${shot}.png` });
      return found;
    };
    const atTab = (url: URL) => url.search.includes("host=browser");
    const takeOffline = async () => {
      await (await place(/^Take Offline$/, "take")).click();
      await page.waitForURL(atTab);
      await booted();
    };
    await takeOffline();
    assert.match(JSON.stringify(await run(ID, ListNotes)), /Written in the tab/);
    // the dialog it was asked in did not come along, nor its group as a tab
    assert.equal(await page.locator(".dv-tab").filter({ hasText: "Where it runs" }).count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    // a headless browser never agrees to keep what a site stores
    await page.getByText("This browser may clear the application").first().waitFor();
    // with the network off, a reload and a new tab open it (#1224)
    await page.waitForFunction(
      async () => !!(await navigator.serviceWorker.getRegistration())?.active,
      undefined,
      { timeout: 60_000 },
    );
    await context.setOffline(true);
    await page.reload();
    await booted();
    assert.match(JSON.stringify(await run(ID, ListNotes)), /Written in the tab/);
    await found();
    const offline = page.url();
    await page.goto("about:blank");
    // the server's own address leads to it too
    await page.goto(`${origin}/?runtime=${ID}`);
    await page.waitForURL(atTab);
    await booted();
    await run(ID, AddNote, { text: "Written in the plane" });
    assert.equal(page.url(), offline);
    if (process.env.SHOTS) {
      await moveTo();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.SHOTS}/nonet.png` });
      await page.keyboard.press("Escape");
    }
    await context.setOffline(false);
    console.log("   with the network off, a reload and a new page open it");
    assert.match(await open(`runtime=${ID}`), /offline in/);
    await page.getByRole("button", { name: "Open It in This Browser" }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/taken.png` });
    await page.getByRole("button", { name: "Open It in This Browser" }).click();
    await page.waitForURL(atTab);
    await (await place(/^Bring Back to 127/, "back")).click();
    await page.waitForURL((url) => !atTab(url));
    await booted();
    assert.match(JSON.stringify(await run(ID, ListNotes)), /Written in the plane/);
    console.log("   taken offline, worked on and brought back");

    await takeOffline();
    await run(ID, AddNote, { text: "Written too late" });
    await open(`runtime=${ID}`);
    await page.getByRole("button", { name: "Take Back…" }).click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/confirm.png` });
    const again = page.waitForEvent("load");
    await page.getByRole("button", { name: "Take Back the Copy" }).click();
    await again;
    await booted();
    assert.doesNotMatch(JSON.stringify(await run(ID, ListNotes)), /too late/);
    assert.equal(await open(`host=browser&runtime=${ID}`), "");
    assert.match(JSON.stringify(await run(ID, ListNotes)), /too late/);
    await moveTo();
    await page.getByText(/took its own copy back/).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tookback.png` });
    console.log("   the server took its copy back; the browser kept its own");
  } finally {
    await context.close();
    server.close();
    await h.close();
  }
}
