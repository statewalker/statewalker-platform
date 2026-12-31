// The notes application moved, running, from a browser tab to a CellB server
// (statewalker/statewalker-root#1222): with its notes, a file, what search finds and an export half
// done, by the page's own "Move to…". Bob's notes on the server go on meanwhile, and the tab says
// where the application went.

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
      return page.evaluate(() =>
        (window as Json).pm.booted.then(
          () => "",
          (e: Error) => e.message,
        ),
      );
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

    await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const move = page.getByRole("dialog").getByRole("button", { name: /^Move to 127/ });
    await move.waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/move.png` });
    await move.click();
    await page.waitForURL((url) => !url.search.includes("host=browser"));
    await page.evaluate(() => (window as Json).pm.booted);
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
  } finally {
    await context.close();
    server.close();
    await h.close();
  }
}
