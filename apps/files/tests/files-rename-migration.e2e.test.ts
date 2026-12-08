// The app started on data stored under the fragments' ids before their rename to
// `org.statewalker.fragment-*` (statewalker/statewalker-root#625): files in OPFS, a default editor,
// a saved layout. The old data is made from what this build stores, with the ids renamed back, so
// it has the exact shape the app wrote before the rename; the next start finds it under the new
// ids. Served from `dist/` (`pnpm run build` first).
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";
const RENAMED = ["files", "text-editor", "markdown", "image-viewer", "portable-text", "s3"];

let browser: Browser;
let app: Launched;
beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  }
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
});

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab", { has: page.getByText(title, { exact: true }) });

async function start(page: Page): Promise<void> {
  await page.goto(app.url);
  await page.waitForFunction(() => window.platform !== undefined);
  await row(page, "file:///browser/welcome.md").waitFor();
}

/** Turn this origin's stored data back into what the app stored before the rename. */
async function renameBack(page: Page): Promise<void> {
  // A page of the same origin that is not the app: nothing runs while the data is rewritten.
  await page.goto(new URL("launch.json", app.url).href);
  await page.evaluate(async (names) => {
    const back = (text: string) =>
      text.replace(
        new RegExp(`org\\.statewalker\\.fragment-(${names.join("|")})(?![\\w.-])`, "g"),
        "org.statewalker.$1",
      );
    const entries: [string, string][] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) as string;
      entries.push([key, localStorage.getItem(key) as string]);
    }
    for (const [key, value] of entries) {
      localStorage.removeItem(key);
      // The migration's own marks did not exist before it.
      if (key.endsWith(":app/fragment-ids") || key.endsWith(":app/fragment-ids-vault")) continue;
      localStorage.setItem(back(key), back(value));
    }
    type Dir = FileSystemDirectoryHandle & {
      entries(): AsyncIterable<[string, FileSystemHandle]>;
    };
    const copy = async (from: Dir, to: FileSystemDirectoryHandle) => {
      for await (const [name, handle] of from.entries()) {
        if (handle.kind === "directory")
          await copy(handle as Dir, await to.getDirectoryHandle(name, { create: true }));
        else {
          const writable = await (await to.getFileHandle(name, { create: true })).createWritable();
          await writable.write(
            await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer(),
          );
          await writable.close();
        }
      }
    };
    const root = await navigator.storage.getDirectory();
    const renamed = (await root.getDirectoryHandle("org.statewalker.fragment-files")) as Dir;
    await copy(renamed, await root.getDirectoryHandle("org.statewalker.files", { create: true }));
    await root.removeEntry("org.statewalker.fragment-files", { recursive: true });
  }, RENAMED);
}

/** What this origin stores: localStorage's keys and values, OPFS's top-level folders. */
async function stored(page: Page): Promise<{ storage: string; opfs: string[] }> {
  return page.evaluate(async () => {
    let storage = "";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) as string;
      storage += `${key}=${localStorage.getItem(key)}\n`;
    }
    const opfs: string[] = [];
    const root = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & {
      keys(): AsyncIterable<string>;
    };
    for await (const name of root.keys()) opfs.push(name);
    return { storage, opfs: opfs.sort() };
  });
}

describe("data stored under the old ids", () => {
  it("is found under the new ids at the next start", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    // The app as it was used: a file written to Browser Storage (OPFS), Markdown opened in the
    // PortableText editor by default, the file open in a tab (the saved layout).
    await start(page);
    await page.evaluate(
      async ({ id }) => {
        await window.platform.commands.call(`${id}/write`, {
          uri: "file:///browser/kept.md",
          text: "# Kept across the rename\n",
        });
        window.platform.settings.of(id).set("editor.markdown", "portable-text");
        await window.platform.commands.call(`${id}/open`, { uri: "file:///browser/kept.md" });
      },
      { id: FILES },
    );
    await tab(page, "kept.md").waitFor();
    await expect
      .poll(async () => (await stored(page)).storage)
      .toContain("file:///browser/kept.md");

    await renameBack(page);
    const before = await stored(page);
    expect(before.opfs).toContain("org.statewalker.files");
    expect(before.opfs).not.toContain("org.statewalker.fragment-files");
    expect(before.storage).toContain("settings/org.statewalker.files=");
    expect(before.storage).not.toContain("org.statewalker.fragment-");

    await start(page);
    // The file, the default editor and the layout, under the new ids.
    await row(page, "file:///browser/kept.md").waitFor();
    await tab(page, "kept.md").waitFor();
    const read = await page.evaluate(
      async ({ id }) => ({
        file: await window.platform.commands.call<{ text?: string }>(`${id}/read`, {
          uri: "file:///browser/kept.md",
        }),
        editor: window.platform.settings.of(id).get("editor.markdown"),
        views: (
          await window.platform.commands.call<{ views: { view: string; instance?: string }[] }>(
            "system.workbench/list-views",
          )
        ).views.filter((v) => v.instance === "file:///browser/kept.md"),
      }),
      { id: FILES },
    );
    expect(read.file.text).toBe("# Kept across the rename\n");
    expect(read.editor).toBe("portable-text");
    expect(read.views.map((v) => v.view)).toEqual([
      "org.statewalker.fragment-portable-text/editor",
    ]);

    const after = await stored(page);
    expect(after.opfs).toContain("org.statewalker.fragment-files");
    expect(after.opfs).not.toContain("org.statewalker.files");
    expect(after.storage).not.toMatch(
      /org\.statewalker\.(files|text-editor|markdown|image-viewer|portable-text|s3)(?![\w.-])/,
    );
    expect(errors).toEqual([]);
    await context.close();
  });
});
