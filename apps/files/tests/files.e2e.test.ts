// The files demo in Chromium, served from `dist/` (`pnpm run build` first): the Explorer over the
// seeded storage (memory, `?storage=memory`, so each test starts from the seed), files opened in
// their editors' tabs, the file operations through the context menu, the keyboard, the dialogs
// and drag and drop, the open-by-URI command, and an editor contributed by manifest data alone.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";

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

/** The app in a fresh profile and fresh (memory) storage, the welcome file open. */
async function open(): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await row(page, "file:///browser/welcome.md").waitFor();
  await tab(page, "welcome.md").waitFor();
  return { page, errors };
}

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab", { has: page.getByText(title, { exact: true }) });
const dialog = (page: Page) => page.getByTestId("dialog");

/** The open view instances, as the workbench lists them. */
const views = (page: Page) =>
  page.evaluate(async () => {
    const { views } = await window.platform.commands.call<{
      views: { view: string; instance?: string; title?: string; dirty?: boolean }[];
    }>("system.workbench/list-views");
    return views;
  });

/** Whether the storage has an entry (the files fragment's own `stat` command). */
const exists = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) =>
      (await window.platform.commands.call<{ exists: boolean }>(`${id}/stat`, { uri })).exists,
    { uri, id: FILES },
  );

/** Right-click a row and pick a context menu entry. */
async function contextMenu(page: Page, uri: string, entry: RegExp): Promise<void> {
  // A dialog closing still holds the page's pointer events for its animation.
  await dialog(page).waitFor({ state: "detached" });
  await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents)).not.toBe("none");
  await row(page, uri).click({ button: "right" });
  await page.getByRole("menuitem", { name: entry }).click();
}

/** Expand a folder row (a click toggles it). */
async function expand(page: Page, uri: string): Promise<void> {
  const folder = row(page, uri);
  if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.click();
  await expect.poll(() => folder.getAttribute("aria-expanded")).toBe("true");
}

describe("the files demo", () => {
  it("shows the mounts and the seed, and opens a file from the explorer in its editor", async () => {
    const { page, errors } = await open();
    await expect
      .poll(() => page.locator('[role="treeitem"][data-kind="root"]').allInnerTexts())
      .toEqual(["BROWSER STORAGE", "TEMPORARY"]);
    await expand(page, "file:///browser/notes");
    await row(page, "file:///browser/notes/ideas.md").dblclick();
    await tab(page, "ideas.md").waitFor();
    const opened = await views(page);
    expect(opened).toContainEqual(
      expect.objectContaining({ instance: "file:///browser/notes/ideas.md", title: "ideas.md" }),
    );
    // Markdown opens in the Markdown fragment's editor, the PNG in the image viewer.
    const ideas = opened.find((v) => v.instance === "file:///browser/notes/ideas.md");
    expect(ideas?.view).toMatch(/^org\.statewalker\.fragment-(markdown|text-editor)\//);
    await expand(page, "file:///browser/media");
    await row(page, "file:///browser/media/gradient.png").dblclick();
    await tab(page, "gradient.png").waitFor();
    expect(
      (await views(page)).find((v) => v.instance === "file:///browser/media/gradient.png")?.view,
    ).toBe("org.statewalker.fragment-image-viewer/viewer");
    // The viewer read the image through the streamed `read`: the picture decoded.
    await expect
      .poll(() =>
        page
          .locator('img[src^="blob:"]')
          .first()
          .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
          .catch(() => false),
      )
      .toBe(true);
    expect(errors).toEqual([]);
  });

  it("creates, renames, copies and pastes, moves by drag and deletes entries", async () => {
    const { page, errors } = await open();

    // A new folder in the mount, through the context menu and its dialog.
    await contextMenu(page, "file:///browser", /New Folder/);
    await dialog(page).getByRole("textbox").fill("drafts");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await row(page, "file:///browser/drafts").waitFor();

    // A new file in it: it opens in its editor.
    await contextMenu(page, "file:///browser/drafts", /New File/);
    await dialog(page).getByRole("textbox").fill("plan.md");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await row(page, "file:///browser/drafts/plan.md").waitFor();
    await tab(page, "plan.md").waitFor();

    // F2 renames the selected entry; its open tab follows it.
    await row(page, "file:///browser/drafts/plan.md").click();
    await page.keyboard.press("F2");
    await dialog(page).getByRole("textbox").fill("roadmap.md");
    await dialog(page).getByRole("button", { name: "Rename" }).click();
    await row(page, "file:///browser/drafts/roadmap.md").waitFor();
    await tab(page, "roadmap.md").waitFor();
    expect(await exists(page, "file:///browser/drafts/plan.md")).toBe(false);
    expect((await views(page)).map((v) => v.instance)).toContain(
      "file:///browser/drafts/roadmap.md",
    );

    // Copy, then paste into the same folder: a free name.
    await contextMenu(page, "file:///browser/welcome.md", /^Copy(?! Path)/);
    await contextMenu(page, "file:///browser/drafts", /Paste/);
    await row(page, "file:///browser/drafts/welcome.md").waitFor();
    await contextMenu(page, "file:///browser/drafts", /Paste/);
    await row(page, "file:///browser/drafts/welcome%20copy.md").waitFor();
    expect(await exists(page, "file:///browser/welcome.md")).toBe(true);

    // Drag a file onto another folder: the drop dialog asks, Move moves it.
    await expand(page, "file:///browser/docs");
    await row(page, "file:///browser/drafts/roadmap.md").dragTo(row(page, "file:///browser/docs"));
    await dialog(page).getByRole("option", { name: /^Move/ }).click();
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await row(page, "file:///browser/docs/roadmap.md").waitFor();
    expect(await exists(page, "file:///browser/drafts/roadmap.md")).toBe(false);
    await tab(page, "roadmap.md").waitFor();
    expect((await views(page)).map((v) => v.instance)).toContain("file:///browser/docs/roadmap.md");

    // Delete asks first; the folder and what it holds go.
    await row(page, "file:///browser/drafts").click();
    await page.locator(".dv-active-group [data-testid=files-tree]").waitFor();
    await page.keyboard.press("Delete");
    await expect.poll(() => dialog(page).innerText()).toContain("drafts");
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await row(page, "file:///browser/drafts").waitFor({ state: "detached" });
    expect(await exists(page, "file:///browser/drafts/welcome.md")).toBe(false);

    // Deleting an open file closes its tab.
    await contextMenu(page, "file:///browser/docs/roadmap.md", /Delete/);
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await tab(page, "roadmap.md").waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  });

  it("keeps a file whose dirty editor's Save changes? was cancelled, on delete and replace", async () => {
    const { page, errors } = await open();
    const welcome = "file:///browser/welcome.md";
    await page.locator(".cm-content:visible").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Unsaved.");
    await expect
      .poll(async () => (await views(page)).some((v) => v.instance === welcome && v.dirty))
      .toBe(true);
    const before = await page.evaluate(
      async ({ uri, id }) =>
        (await window.platform.commands.call<{ text: string }>(`${id}/read`, { uri })).text,
      { uri: welcome, id: FILES },
    );

    // Delete, then Cancel at "Save changes?": the file and its dirty tab stay.
    const deleting = page.evaluate(
      ({ uri, id }) => window.platform.commands.call(`${id}/delete`, { uri }),
      { uri: welcome, id: FILES },
    );
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await dialog(page).getByText("Save changes?").waitFor();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    expect(await deleting).toEqual({ deleted: false });
    expect(await exists(page, welcome)).toBe(true);

    // Replace it by a copy of another welcome.md, then Cancel: nothing is replaced.
    const other = "file:///temp/welcome.md";
    await page.evaluate(
      ({ uri, id }) => window.platform.commands.call(`${id}/write`, { uri, text: "# Other\n" }),
      { uri: other, id: FILES },
    );
    const copying = page.evaluate(
      ({ from, id }) =>
        window.platform.commands.call<{ uris: string[] }>(`${id}/copy-to`, {
          from: [from],
          to: "file:///browser",
          clash: "replace",
        }),
      { from: other, id: FILES },
    );
    await dialog(page).getByText("Save changes?").waitFor();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    expect((await copying).uris).toEqual([]);
    expect(
      await page.evaluate(
        async ({ uri, id }) =>
          (await window.platform.commands.call<{ text: string }>(`${id}/read`, { uri })).text,
        { uri: welcome, id: FILES },
      ),
    ).toBe(before);
    expect((await views(page)).some((v) => v.instance === welcome && v.dirty)).toBe(true);
    expect(errors).toEqual([]);
  });

  it("lets a renamed file's editor take the place of a stale tab on its new name", async () => {
    const { page, errors } = await open();
    const welcome = "file:///browser/welcome.md";
    const stale = "file:///browser/gone.md";
    const editor = (await views(page)).find((v) => v.instance === welcome)?.view;
    expect(editor).toBeDefined();
    // Unsaved edits in the file's editor: they must follow it to its new name.
    await page.locator(".cm-content:visible").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Unsaved.");
    await expect
      .poll(async () => (await views(page)).some((v) => v.instance === welcome && v.dirty))
      .toBe(true);
    // A tab on a file that is not there (removed by another client of the storage, say).
    await page.evaluate(
      ({ view, uri }) =>
        window.platform.commands.call("system.workbench/open-view", {
          view,
          instance: uri,
          input: { uri },
          title: "gone.md",
        }),
      { view: editor, uri: stale },
    );
    await page.evaluate(
      ({ uri, id }) => window.platform.commands.call(`${id}/rename`, { uri, name: "gone.md" }),
      { uri: welcome, id: FILES },
    );
    await expect
      .poll(async () =>
        (await views(page))
          .filter((v) => v.view === editor)
          .map((v) => ({ instance: v.instance, dirty: v.dirty })),
      )
      .toEqual([{ instance: stale, dirty: true }]);
    expect(errors).toEqual([]);
  });

  it("opens a file by URI, revealing it, and reports a missing one", async () => {
    const { page, errors } = await open();
    await page.evaluate(
      (id) => window.platform.commands.call(`${id}/open`, { uri: "file:///browser/src/hello.ts" }),
      FILES,
    );
    await tab(page, "hello.ts").waitFor();
    await expect
      .poll(() => row(page, "file:///browser/src/hello.ts").getAttribute("aria-selected"))
      .toBe("true");
    const refused = await page.evaluate(
      (id) =>
        window.platform.commands.call(`${id}/open`, { uri: "file:///browser/nope.md" }).then(
          () => "opened",
          // The bus keeps the handler's error as the cause.
          (error: Error) => String(error.cause ?? error),
        ),
      FILES,
    );
    expect(refused).toMatch(/nope\.md/);
    // Reading and writing by URI, as other fragments do.
    const text = await page.evaluate(async (id) => {
      await window.platform.commands.call(`${id}/write`, {
        uri: "file:///temp/a.txt",
        text: "hello",
      });
      return (
        await window.platform.commands.call<{ text: string }>(`${id}/read`, {
          uri: "file:///temp/a.txt",
        })
      ).text;
    }, FILES);
    expect(text).toBe("hello");
    expect(errors).toEqual([]);
  });

  it("shows the selection's properties, whose buttons run the commands", async () => {
    const { page, errors } = await open();
    await expand(page, "file:///browser/media");
    await contextMenu(page, "file:///browser/media/gradient.png", /Properties/);
    const panel = page.getByTestId("files-properties");
    await expect.poll(() => panel.innerText()).toContain("image/png");
    expect(await panel.innerText()).toContain("Image Viewer");
    // The selection moves: the surface follows.
    await row(page, "file:///browser/welcome.md").click();
    await expect.poll(() => panel.innerText()).toContain("text/markdown");
    await panel.getByRole("button", { name: "Open" }).click();
    await expect
      .poll(
        async () =>
          (await views(page)).filter((v) => v.instance === "file:///browser/welcome.md").length,
      )
      .toBe(1);
    expect(errors).toEqual([]);
  });

  it("uses an editor that a fragment contributes by manifest data alone", async () => {
    const { page, errors } = await open();
    await page.evaluate(
      (id) =>
        window.platform.commands.call(`${id}/write`, {
          uri: "file:///temp/report.demo",
          text: "x,y",
        }),
      FILES,
    );
    // No editor takes `application/x-demo` yet.
    const before = await page.evaluate(
      (id) =>
        window.platform.commands.call<{ editors: { id: string }[] }>(`${id}/editors-for`, {
          uri: "file:///temp/report.demo",
        }),
      FILES,
    );
    expect(before.editors.map((e) => e.id)).not.toContain("demo");

    // A fragment with no code: a file type and an editor entry pointing at the text editor's view.
    await page.evaluate(async () => {
      const manifest = JSON.stringify({
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: "org.example.demo-files",
        version: "0.1.0",
        name: "Demo files",
        engines: { platform: "^0.1.0" },
        aspects: { client: {} },
      });
      const client = JSON.stringify({
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment-aspect.v1.schema.json",
        extensions: [
          {
            point: "org.statewalker.fragment-files/file-types",
            data: {
              mimeType: "application/x-demo",
              extensions: [".demo"],
              title: "Demo",
              binary: false,
            },
          },
          {
            point: "org.statewalker.fragment-files/editors",
            data: {
              id: "demo",
              title: "Demo Editor",
              view: "org.statewalker.fragment-text-editor/editor",
              mimeTypes: ["application/x-demo"],
              priority: 10,
            },
          },
        ],
      });
      const { kernel } = window.platform;
      const [installed] = await kernel.install([
        { "fragment.jsonc": manifest, "fragment.client.jsonc": client },
      ]);
      if (installed) await kernel.enable(installed.id);
    });
    await expect
      .poll(() =>
        page.evaluate(
          async (id) =>
            (
              await window.platform.commands.call<{
                mimeType: string;
                editors: { id: string; default: boolean }[];
              }>(`${id}/editors-for`, { uri: "file:///temp/report.demo" })
            ).editors[0],
          FILES,
        ),
      )
      .toEqual(expect.objectContaining({ id: "demo", default: true }));

    await expand(page, "file:///temp");
    await row(page, "file:///temp/report.demo").dblclick();
    await tab(page, "report.demo").waitFor();
    expect((await views(page)).find((v) => v.instance === "file:///temp/report.demo")?.view).toBe(
      "org.statewalker.fragment-text-editor/editor",
    );
    expect(errors).toEqual([]);
  });

  it("streams 200 MB through `write` and `read` between two mounts, in chunks of at most 1 MiB", async () => {
    const { page, errors } = await open();
    const result = await page.evaluate(async (id) => {
      const SIZE = 200 * 1024 * 1024;
      const MADE = 4 * 1024 * 1024;
      const MAX = 1024 * 1024;
      const call = window.platform.commands.call.bind(window.platform.commands);
      // The source: 4 MiB chunks made only when pulled, never the file at once.
      let made = 0;
      let consumed = 0;
      let ahead = 0;
      const source = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (made >= SIZE) return controller.close();
            const chunk = new Uint8Array(Math.min(MADE, SIZE - made)).fill((made / MADE) % 251);
            made += chunk.length;
            ahead = Math.max(ahead, made - consumed);
            controller.enqueue(chunk);
          },
        },
        { highWaterMark: 0 },
      );
      const counted = source.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            consumed += chunk.length;
            controller.enqueue(chunk);
          },
        }),
      );
      const written = await call<{ size: number }>(`${id}/write`, {
        uri: "file:///temp/big.bin",
        stream: counted,
      });
      // Temporary to Browser Storage: the read stream written into the other mount.
      let chunks = 0;
      let largest = 0;
      const read = await call<{ stream: ReadableStream<Uint8Array>; size: number }>(`${id}/read`, {
        uri: "file:///temp/big.bin",
        encoding: "stream",
      });
      const watched = read.stream.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            chunks += 1;
            largest = Math.max(largest, chunk.length);
            controller.enqueue(chunk);
          },
        }),
      );
      const copied = await call<{ size: number }>(`${id}/write`, {
        uri: "file:///browser/big.bin",
        stream: watched,
      });
      // The copy, read back as a stream: its bytes checked chunk by chunk.
      const back = await call<{ stream: ReadableStream<Uint8Array> }>(`${id}/read`, {
        uri: "file:///browser/big.bin",
        encoding: "stream",
      });
      let offset = 0;
      let wrong = 0;
      for await (const chunk of back.stream as unknown as AsyncIterable<Uint8Array>) {
        for (let i = 0; i < chunk.length; i += 65536)
          if (chunk[i] !== Math.floor((offset + i) / MADE) % 251) wrong += 1;
        offset += chunk.length;
      }
      return {
        written: written.size,
        size: read.size,
        copied: copied.size,
        chunks,
        largest,
        ahead,
        offset,
        wrong,
        max: MAX,
        made: MADE,
      };
    }, FILES);
    expect(result.written).toBe(200 * 1024 * 1024);
    expect(result.size).toBe(200 * 1024 * 1024);
    expect(result.copied).toBe(200 * 1024 * 1024);
    expect(result.offset).toBe(200 * 1024 * 1024);
    expect(result.wrong).toBe(0);
    expect(result.largest).toBeLessThanOrEqual(result.max);
    expect(result.chunks).toBeGreaterThanOrEqual(200);
    // The writer took the source chunk by chunk: never more than a couple of chunks ahead.
    expect(result.ahead).toBeLessThanOrEqual(2 * result.made);
    expect(errors).toEqual([]);
  }, 120_000);
});
