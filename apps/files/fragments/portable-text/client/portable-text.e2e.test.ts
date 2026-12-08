// The rich-text editor in Chromium, served from apps/files' `dist/` (`pnpm run build` first), each
// test in a fresh profile and memory storage: a Markdown file opens as rich text under its
// toolbar, the toolbar's and keyboard's formatting is saved back as Markdown (Ctrl+S), the tab is
// dirty until then, and closing a dirty tab asks first. The fragment is installed from its
// archive when the app's baseline does not hold it yet.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../..");
const DIST = join(ROOT, "dist");
const ID = "org.statewalker.fragment-portable-text";
const FILES = "org.statewalker.fragment-files";

let browser: Browser;
let app: Launched;
beforeAll(async () => {
  if (!existsSync(join(DIST, "archives", ID, "client", "index.js"))) {
    throw new Error(`no build of ${ID} in ${DIST}: run \`pnpm run build\` in apps/files first`);
  }
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
});

/** The app in a fresh profile and memory storage, with this fragment, `uri` open in it. */
async function openIn(uri: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await page.locator('[role="treeitem"][data-uri="file:///browser/welcome.md"]').waitFor();
  await page.evaluate(async (id) => {
    const { kernel } = window.platform;
    const known = await window.platform.commands.call<{ editors: { id: string }[] }>(
      "org.statewalker.fragment-files/editors-for",
      { uri: "file:///browser/welcome.md" },
    );
    if (known.editors.some((e) => e.id === "portable-text")) return;
    const root = `archives/${id}/`;
    const files = {
      "fragment.jsonc": await (await fetch(`${root}fragment.jsonc`)).text(),
      "fragment.client.jsonc": await (await fetch(`${root}fragment.client.jsonc`)).text(),
    };
    const [installed] = await kernel.install([files]);
    if (installed) await kernel.enable(installed.id);
  }, ID);
  await page.evaluate(
    ({ uri, files }) =>
      window.platform.commands.call(`${files}/open`, { uri, editor: "portable-text" }),
    { uri, files: FILES },
  );
  await editable(page).locator("h1").first().waitFor();
  return { page, errors };
}

const editable = (page: Page) =>
  page.locator('[data-testid="portable-text-editor"]:visible [data-testid="pt-editable"]');
const toolbar = (page: Page) =>
  page.locator('[data-testid="portable-text-editor"]:visible [data-testid="pt-toolbar"]');
const dialog = (page: Page) => page.getByTestId("dialog");

/** The file's text, read through the files fragment. */
const read = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, files }) =>
      (await window.platform.commands.call<{ text: string }>(`${files}/read`, { uri })).text,
    { uri, files: FILES },
  );

/** Whether the workbench lists the panel of `uri` in this editor as dirty. */
const dirty = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) => {
      const { views } = await window.platform.commands.call<{
        views: { view: string; instance?: string; dirty: boolean }[];
      }>("system.workbench/list-views");
      return views.find((v) => v.view === `${id}/editor` && v.instance === uri)?.dirty;
    },
    { uri, id: ID },
  );

/** Put the caret at the end of the block holding `text`. */
async function caretAfter(page: Page, text: string): Promise<void> {
  await editable(page).getByText(text, { exact: false }).first().click();
  await page.keyboard.press("End");
}

const WELCOME = "file:///browser/welcome.md";

describe("the PortableText editor", () => {
  it("shows a Markdown file as rich text under its toolbar, clean until edited", async () => {
    const { page, errors } = await openIn(WELCOME);
    await expect.poll(() => editable(page).locator("h1").allInnerTexts()).toEqual(["Welcome"]);
    await expect
      .poll(() => editable(page).locator("h2").allInnerTexts())
      .toEqual(["Getting started", "Files", "Markdown"]);
    await expect(editable(page).locator("em").first().innerText()).resolves.toBe(
      "Markdown: Open Preview to the Side",
    );
    for (const name of ["Bold", "Italic", "Link", "Bulleted list", "Numbered list", "Quote"])
      await expect(toolbar(page).getByRole("button", { name }).count()).resolves.toBe(1);
    expect(await dirty(page, WELCOME)).toBe(false);
    expect(errors).toEqual([]);
  });

  it("saves bold text, a heading, a list and a link back as Markdown", async () => {
    const { page, errors } = await openIn(WELCOME);
    await caretAfter(page, "save with Ctrl+S.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Plain then ");
    await page.keyboard.press("Control+b");
    await page.keyboard.type("strong");
    await page.keyboard.press("Control+b");
    await expect.poll(() => dirty(page, WELCOME)).toBe(true);

    // A new block made a heading through the style menu.
    await page.keyboard.press("Enter");
    await page.keyboard.type("Sub heading");
    await toolbar(page).getByTestId("pt-style").click();
    await page.getByRole("menuitem", { name: "Heading 3" }).click();
    await editable(page).locator("h3", { hasText: "Sub heading" }).waitFor();

    // A numbered list.
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await toolbar(page).getByTestId("pt-list-number").click();
    await page.keyboard.type("first");

    // A link on a selected word, through the link dialog.
    // Select the word through a DOM range (key presses were lost on a loaded runner): the editor
    // follows the DOM selection asynchronously, so select until the page keeps it.
    await caretAfter(page, "Plain then");
    const selectWord = () =>
      page.evaluate(() => {
        const root = document.querySelector(
          '[data-testid="portable-text-editor"] [data-testid="pt-editable"]',
        );
        const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.startsWith("Plain then")) continue;
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, 5);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          return true;
        }
        return false;
      });
    await expect
      .poll(async () => {
        if (!(await selectWord())) return "";
        await page.waitForTimeout(150);
        return page.evaluate(() => window.getSelection()?.toString());
      })
      .toBe("Plain");
    await page.waitForTimeout(100);
    await toolbar(page).getByTestId("pt-link").click();
    await dialog(page).getByRole("textbox").fill("https://example.com/");
    await dialog(page).getByRole("button", { name: "Apply" }).click();
    await editable(page).locator("a.sw-pt-link").waitFor();

    await editable(page).click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => dirty(page, WELCOME)).toBe(false);
    const text = await read(page, WELCOME);
    expect(text).toContain("[Plain](https://example.com/) then **strong**");
    expect(text).toContain("### Sub heading");
    expect(text).toContain("1. first");
    expect(text).toContain("# Welcome\n");
    expect(errors).toEqual([]);
  });

  it("asks before a dirty tab closes, and Don't Save leaves the file", async () => {
    const { page, errors } = await openIn(WELCOME);
    const before = await read(page, WELCOME);
    await caretAfter(page, "save with Ctrl+S.");
    await page.keyboard.type(" More.");
    await expect.poll(() => dirty(page, WELCOME)).toBe(true);
    const id = `${ID}/editor#${encodeURIComponent(WELCOME)}`;
    const closing = page.evaluate(
      (id) => window.platform.commands.call("system.workbench/close-view", { id }),
      id,
    );
    await dialog(page).getByText("Save changes?").waitFor();
    await dialog(page).getByRole("button", { name: "Don't Save" }).click();
    expect(await closing).toEqual({ closed: true });
    expect(await read(page, WELCOME)).toBe(before);
    expect(errors).toEqual([]);
  });

  it("shows tables and code blocks, edits a code block, and keeps the rest on save", async () => {
    const uri = "file:///browser/docs/cheatsheet.md";
    const { page, errors } = await openIn(uri);
    await editable(page).locator("table th", { hasText: "Syntax" }).waitFor();
    await expect(editable(page).locator("pre").innerText()).resolves.toBe("# not a heading");
    expect(await dirty(page, uri)).toBe(false);

    await editable(page).locator("pre").click();
    const strip = page.getByTestId("pt-code-strip");
    await strip.getByRole("textbox", { name: "Code" }).fill("# still not a heading");
    await expect.poll(() => dirty(page, uri)).toBe(true);
    await page.evaluate((id) => window.platform.commands.call(`${id}/save`, {}), ID);
    const text = await read(page, uri);
    expect(text).toContain("```js\n# still not a heading\n```");
    expect(text).toContain("| `**bold**` | **bold** |");
    expect(errors).toEqual([]);
  });
});
