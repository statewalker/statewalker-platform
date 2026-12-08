// The file panels, drag and drop between views, and the user's default editors, in Chromium,
// served from `dist/` (`pnpm run build` first), each test in a fresh profile and memory storage.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";
const PANEL = `${FILES}/panel`;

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

async function open(): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await treeRow(page, "file:///browser/welcome.md").waitFor();
  await tab(page, "welcome.md").waitFor();
  return { page, errors };
}

const treeRow = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
/** The file panel showing `folder`. */
const panelOn = (page: Page, folder: string) =>
  page.locator(`[data-testid="files-panel"][data-folder="${folder}"]`);
const panelRow = (page: Page, folder: string, uri: string) =>
  panelOn(page, folder).locator(`[role="row"][data-uri="${uri}"]`);
const tab = (page: Page, title: string) =>
  page.locator(".dv-tab", { has: page.getByText(title, { exact: true }) });
const dialog = (page: Page) => page.getByTestId("dialog");

const call = <T>(page: Page, command: string, input: unknown = {}) =>
  page.evaluate(({ command, input }) => window.platform.commands.call<T>(command, input), {
    command,
    input,
  });

type ListedView = { id: string; view: string; instance?: string; input?: { uri?: string } };
const views = async (page: Page) =>
  (await call<{ views: ListedView[] }>(page, "system.workbench/list-views")).views;

const exists = async (page: Page, uri: string) =>
  (await call<{ exists: boolean }>(page, `${FILES}/stat`, { uri })).exists;

/** Answer the drop dialog with Copy or Move. */
async function answerDrop(page: Page, op: "Copy" | "Move"): Promise<void> {
  await dialog(page)
    .getByRole("option", { name: new RegExp(`^${op}`) })
    .click();
  await dialog(page).getByRole("button", { name: "OK" }).click();
}

describe("file panels", () => {
  it("open from the File menu, navigate, sort, open files, and come back after a reload", async () => {
    const { page, errors } = await open();
    // The editor restored at start-up may take the focus after the menu opened (a slow machine),
    // closing it: open the File menu until its entry shows.
    const newPanel = page.getByRole("menuitem", { name: /New File Panel/ });
    for (let attempt = 0; ; attempt++) {
      if (attempt === 10) throw new Error("the File menu did not show New File Panel");
      if (!(await newPanel.isVisible())) await page.getByRole("menuitem", { name: "File" }).click();
      const clicked = await newPanel.click({ timeout: 2_000 }).then(
        () => true,
        () => false,
      );
      if (clicked) break;
    }
    const browserPanel = panelOn(page, "file:///browser");
    await browserPanel.waitFor();
    await tab(page, "Browser Storage").waitFor();

    // A double click enters a folder: the panel's input and title follow; `..` goes back.
    await panelRow(page, "file:///browser", "file:///browser/notes").dblclick();
    const notes = panelOn(page, "file:///browser/notes");
    await notes.locator('[role="row"][data-uri="file:///browser/notes/ideas.md"]').waitFor();
    await tab(page, "notes").waitFor();
    expect((await views(page)).find((v) => v.view === PANEL)?.input?.uri).toBe(
      "file:///browser/notes",
    );
    await notes.locator('[role="row"][data-kind="up"]').dblclick();
    await browserPanel.waitFor();

    // The columns sort: Size twice reverses; folders stay first.
    await browserPanel.getByRole("button", { name: "Size" }).click();
    await expect
      .poll(() =>
        browserPanel.getByRole("columnheader", { name: "Size" }).getAttribute("aria-sort"),
      )
      .toBe("ascending");
    await browserPanel.getByRole("button", { name: "Size" }).click();
    await expect
      .poll(() =>
        browserPanel.getByRole("columnheader", { name: "Size" }).getAttribute("aria-sort"),
      )
      .toBe("descending");
    expect(
      await browserPanel.locator('[role="row"][data-uri]').first().getAttribute("data-kind"),
    ).toBe("folder");

    // Ctrl and Shift extend the selection.
    await panelRow(page, "file:///browser", "file:///browser/data").click();
    await panelRow(page, "file:///browser", "file:///browser/src").click({ modifiers: ["Shift"] });
    await panelRow(page, "file:///browser", "file:///browser/welcome.md").click({
      modifiers: ["Control"],
    });
    await expect
      .poll(() => browserPanel.locator('[role="row"][aria-selected="true"]').count())
      .toBe(6);

    // Keys: Home, Enter enters the folder, Backspace goes up.
    await panelRow(page, "file:///browser", "file:///browser/data").click();
    await page.keyboard.press("Enter");
    await panelOn(page, "file:///browser/data").waitFor();
    await page.keyboard.press("Backspace");
    await browserPanel.waitFor();

    // A double click on a file opens it in its editor.
    await panelRow(page, "file:///browser", "file:///browser/docs").dblclick();
    await panelRow(page, "file:///browser/docs", "file:///browser/docs/cheatsheet.md").dblclick();
    await tab(page, "cheatsheet.md").waitFor();

    // A second panel opens beside the first; both come back after a reload.
    await call(page, `${FILES}/new-panel`, { uri: "file:///temp" });
    await panelOn(page, "file:///temp").waitFor();
    await page.reload();
    // Boot restores the saved layout before it sets `window.platform`: the views are there at
    // once, however long the page then takes to answer (not a poll, whose 1 s a loaded machine's
    // first command after a reload outlasts: statewalker/statewalker-platform#155).
    await page.waitForFunction(() => window.platform !== undefined);
    expect(
      (await views(page))
        .filter((v) => v.view === PANEL)
        .map((v) => v.input?.uri)
        .sort(),
    ).toEqual(["file:///browser/docs", "file:///temp"]);
    await panelOn(page, "file:///temp").waitFor();
    await tab(page, "docs").click();
    await panelRow(page, "file:///browser/docs", "file:///browser/docs/cheatsheet.md").waitFor();
    expect(errors).toEqual([]);
  });

  it("runs the file commands on its own selection from its context menu", async () => {
    const { page, errors } = await open();
    await call(page, `${FILES}/new-panel`, { uri: "file:///browser/notes" });
    const notes = panelOn(page, "file:///browser/notes");
    await notes.waitFor();
    // New Folder on the background: it goes in the panel's folder and is selected there.
    await notes
      .locator("[data-panel-body]")
      .click({ button: "right", position: { x: 40, y: 200 } });
    await page.getByRole("menuitem", { name: /New Folder/ }).click();
    await dialog(page).getByRole("textbox").fill("later");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    const later = panelRow(page, "file:///browser/notes", "file:///browser/notes/later");
    await expect.poll(() => later.getAttribute("aria-selected")).toBe("true");
    // Rename a file from its row's menu.
    await dialog(page).waitFor({ state: "detached" });
    await panelRow(page, "file:///browser/notes", "file:///browser/notes/ideas.md").click({
      button: "right",
    });
    await page.getByRole("menuitem", { name: /Rename/ }).click();
    await dialog(page).getByRole("textbox").fill("thoughts.md");
    await dialog(page).getByRole("button", { name: "Rename" }).click();
    await panelRow(page, "file:///browser/notes", "file:///browser/notes/thoughts.md").waitFor();
    expect(await exists(page, "file:///browser/notes/ideas.md")).toBe(false);
    expect(errors).toEqual([]);
  });
});

describe("drag and drop", () => {
  it("asks Copy or Move, resolves name clashes, and opens files dropped on an editor", async () => {
    const { page, errors } = await open();
    await call(page, `${FILES}/new-panel`, { uri: "file:///browser" });
    await call(page, `${FILES}/new-panel`, { uri: "file:///temp" });
    const temp = panelOn(page, "file:///temp");
    await temp.waitFor();

    // Explorer → panel: Copy keeps the source.
    await treeRow(page, "file:///browser/welcome.md").dragTo(temp.locator("[data-panel-body]"));
    await expect.poll(() => dialog(page).innerText()).toContain("Copy or Move");
    await answerDrop(page, "Copy");
    await panelRow(page, "file:///temp", "file:///temp/welcome.md").waitFor();
    expect(await exists(page, "file:///browser/welcome.md")).toBe(true);

    // Panel → panel, Move, with a clash: Keep Both gives a free name; the open tab follows.
    await panelRow(page, "file:///browser", "file:///browser/welcome.md").dragTo(
      temp.locator("[data-panel-body]"),
    );
    await answerDrop(page, "Move");
    await expect.poll(() => dialog(page).innerText()).toContain("already holds");
    await dialog(page).getByRole("button", { name: "Keep Both" }).click();
    await panelRow(page, "file:///temp", "file:///temp/welcome%20copy.md").waitFor();
    expect(await exists(page, "file:///browser/welcome.md")).toBe(false);
    await expect
      .poll(async () => (await views(page)).map((v) => v.instance))
      .toContain("file:///temp/welcome%20copy.md");

    // Panel → a folder row of the other panel, Copy.
    await panelRow(page, "file:///temp", "file:///temp/welcome.md").dragTo(
      panelRow(page, "file:///browser", "file:///browser/docs"),
    );
    await answerDrop(page, "Copy");
    await expect.poll(() => exists(page, "file:///browser/docs/welcome.md")).toBe(true);

    // A breadcrumb segment takes drops too: the panel's mount root.
    await panelRow(page, "file:///browser", "file:///browser/docs").dblclick();
    const docs = panelOn(page, "file:///browser/docs");
    await docs.waitFor();
    await docs
      .locator('[role="row"][data-uri="file:///browser/docs/welcome.md"]')
      .dragTo(docs.locator('[data-crumb="file:///browser"]'));
    await answerDrop(page, "Move");
    await expect.poll(() => exists(page, "file:///browser/welcome.md")).toBe(true);
    expect(await exists(page, "file:///browser/docs/welcome.md")).toBe(false);

    // A file dropped on an editor opens there.
    await tab(page, "welcome copy.md").click();
    await panelRow(page, "file:///temp", "file:///temp/welcome.md").dragTo(
      page.locator(".dv-content-container", { has: page.locator(".cm-editor") }).first(),
    );
    await expect
      .poll(async () => (await views(page)).map((v) => v.instance))
      .toContain("file:///temp/welcome.md");
    expect(errors).toEqual([]);
  });

  it("copies and moves through copy-to and move-to", async () => {
    const { page, errors } = await open();
    const copied = await call<{ uris: string[] }>(page, `${FILES}/copy-to`, {
      from: ["file:///browser/welcome.md", "file:///browser/notes"],
      to: "file:///temp",
    });
    expect(copied.uris).toEqual(["file:///temp/welcome.md", "file:///temp/notes"]);
    expect(await exists(page, "file:///temp/notes/ideas.md")).toBe(true);
    const skipped = await call<{ uris: string[]; skipped: string[] }>(page, `${FILES}/move-to`, {
      from: ["file:///browser/welcome.md"],
      to: "file:///temp",
      clash: "skip",
    });
    expect(skipped).toEqual(
      expect.objectContaining({ uris: [], skipped: ["file:///browser/welcome.md"] }),
    );
    const replaced = await call<{ uris: string[] }>(page, `${FILES}/move-to`, {
      from: ["file:///browser/welcome.md"],
      to: "file:///temp",
      clash: "replace",
    });
    expect(replaced.uris).toEqual(["file:///temp/welcome.md"]);
    expect(await exists(page, "file:///browser/welcome.md")).toBe(false);
    const refused = await page.evaluate(
      (id) =>
        window.platform.commands
          .call(`${id}/copy-to`, { from: ["file:///temp/notes"], to: "file:///temp/notes" })
          .then(
            () => "copied",
            (error: Error) => String(error.cause ?? error),
          ),
      FILES,
    );
    expect(refused).toMatch(/inside itself/);
    expect(errors).toEqual([]);
  });
});

describe("default editors", () => {
  it("marks the default in Open With and sets another one for '*.md'", async () => {
    const { page, errors } = await open();
    await treeRow(page, "file:///browser/welcome.md").click({ button: "right" });
    await page.getByRole("menuitem", { name: /Open With/ }).click();
    const options = dialog(page).getByRole("option");
    await expect.poll(() => options.first().innerText()).toMatch(/Markdown Editor\s+Default/);
    const configure = dialog(page).getByRole("option", {
      name: "Configure Default Editor for '*.md'…",
    });
    await configure.click();
    await dialog(page).getByRole("button", { name: "Open" }).click();
    await expect.poll(() => dialog(page).innerText()).toContain("Open '*.md' files with:");
    await dialog(page)
      .getByRole("option", { name: /^Text Editor/ })
      .click();
    await dialog(page).getByRole("button", { name: "Make Default" }).click();
    await expect
      .poll(
        async () =>
          (
            await call<{ editors: { id: string; default: boolean }[] }>(
              page,
              `${FILES}/editors-for`,
              { uri: "file:///browser/notes/ideas.md" },
            )
          ).editors.find((e) => e.default)?.id,
      )
      .toBe("text");
    await call(page, `${FILES}/open`, { uri: "file:///browser/notes/ideas.md" });
    expect(
      (await views(page)).find((v) => v.instance === "file:///browser/notes/ideas.md")?.view,
    ).toBe("org.statewalker.fragment-text-editor/editor");
    expect(errors).toEqual([]);
  });

  it("takes the default editor for Markdown and the associations from the Settings view", async () => {
    const { page, errors } = await open();
    await call(page, "system.workbench/open-view", { view: "system.settings/settings" });
    const files = page.locator(
      '[data-testid="settings-page"][data-fragment="org.statewalker.fragment-files"]',
    );
    await files.waitFor();
    await files.getByRole("combobox", { name: "Default editor for Markdown" }).click();
    await page.getByRole("option", { name: "Markdown Preview (read only)" }).click();
    await expect
      .poll(async () => {
        await call(page, `${FILES}/open`, { uri: "file:///browser/docs/cheatsheet.md" });
        return (await views(page)).find((v) => v.instance === "file:///browser/docs/cheatsheet.md")
          ?.view;
      })
      .toBe("org.statewalker.fragment-markdown/preview");
    // An association wins over it.
    await call(page, "system.workbench/open-view", { view: "system.settings/settings" });
    const field = files.getByRole("textbox", { name: "Editor associations" });
    await field.fill("*.md=text");
    await field.press("Tab");
    await expect
      .poll(async () => {
        await call(page, `${FILES}/open`, { uri: "file:///browser/notes/ideas.md" });
        return (await views(page)).find((v) => v.instance === "file:///browser/notes/ideas.md")
          ?.view;
      })
      .toBe("org.statewalker.fragment-text-editor/editor");
    expect(errors).toEqual([]);
  });
});
