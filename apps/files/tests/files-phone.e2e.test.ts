// The files demo on phones (statewalker/statewalker-root#635), served from `dist/` (`pnpm run
// build` first), at iPhone 14 in portrait and in landscape and at Pixel 7, with touch: the app
// starts in its phone mode (landscape included), the Explorer opens a file on a tap, the file is
// saved from the header's Save button, and with six views open the Explorer is still on the tab
// bar. Tap targets (tree rows, header buttons, tabs, menu entries) are at least 44 px tall; a long
// press selects its row before the context menu opens, and touch menus show no shortcuts; the
// Settings list and form stack in portrait. Screenshots of each go to `test-results/phone/`.
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, devices, type Locator, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, "test-results", "phone");
const FILES = "org.statewalker.fragment-files";
const TOUCH = 44;

const DEVICES = [
  { name: "iphone-14-portrait", device: devices["iPhone 14"], portrait: true },
  { name: "iphone-14-landscape", device: devices["iPhone 14 landscape"], portrait: false },
  { name: "pixel-7", device: devices["Pixel 7"], portrait: true },
] as const;

let browser: Browser;
let app: Launched;
beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  }
  mkdirSync(SHOTS, { recursive: true });
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
});

/**
 * `expect.poll` with the page's own budget (20 s): its default 1 s is too short on a slow CI
 * runner, where the welcome file opens after the Explorer starts.
 */
const poll = <T>(read: () => T | Promise<T>) => expect.poll(read, { timeout: 20_000 });

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const header = (page: Page) => page.getByTestId("phone-header");
const tab = (page: Page, title: string) => page.getByRole("tab", { name: title, exact: true });

/** The app on `device`, in fresh (memory) storage: the welcome file opens first. */
async function open(device: (typeof DEVICES)[number]["device"]) {
  const context = await browser.newContext({ ...device, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await poll(() => header(page).textContent()).toContain("welcome.md");
  return { context, page, errors };
}

/** The open view instances, as the workbench lists them. */
const views = (page: Page) =>
  page.evaluate(async () => {
    const { views } = await window.platform.commands.call<{
      views: { view: string; instance?: string; dirty?: boolean }[];
    }>("system.workbench/list-views");
    return views;
  });

const read = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) =>
      (await window.platform.commands.call<{ text: string }>(`${id}/read`, { uri })).text,
    { uri, id: FILES },
  );

/** The heights of the visible elements `locator` finds. */
async function heights(locator: Locator): Promise<number[]> {
  const result: number[] = [];
  for (const element of await locator.all()) {
    if (!(await element.isVisible())) continue;
    const box = await element.boundingBox();
    if (box) result.push(Math.round(box.height));
  }
  return result;
}

/** Each visible element `locator` finds is at least 44 px tall (and there is one). */
async function expectTouchSized(locator: Locator, what: string) {
  const found = await heights(locator);
  expect(found.length, `${what}: none visible`).toBeGreaterThan(0);
  for (const height of found) expect(height, what).toBeGreaterThanOrEqual(TOUCH);
}

/** A finger resting on `locator` for `ms` (CDP touch events: Playwright's `tap` is a short one). */
async function longPress(page: Page, locator: Locator, ms = 1000) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("nothing to press");
  const point = { x: box.x + Math.min(60, box.width / 2), y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

describe.each(DEVICES)("the files explorer on $name", ({ name, device, portrait }) => {
  it("opens and saves a file, and comes back to the Explorer with six views open", async () => {
    const { context, page, errors } = await open(device);
    try {
      // A phone's mode, in landscape too (the dock of a tablet started blank there).
      expect(await page.getByTestId("workbench").getAttribute("data-mode")).toBe("phone");
      await page.screenshot({ path: join(SHOTS, `${name}-1-start.png`) });

      // The Explorer from the tab bar; a tap on a folder opens it, a tap on a file opens it.
      await tab(page, "Explorer").tap();
      await row(page, "file:///browser/notes").tap();
      await row(page, "file:///browser/notes/ideas.md").tap();
      await poll(() => header(page).textContent()).toContain("ideas.md");

      // Edited, then saved from the header's Save button: no keyboard shortcut needed.
      const uri = "file:///browser/notes/ideas.md";
      await page.locator(".cm-content:visible").first().tap();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" Saved by a tap.");
      await poll(async () => (await views(page)).some((v) => v.instance === uri && v.dirty)).toBe(
        true,
      );
      const save = header(page).getByRole("button", { name: "Save", exact: true });
      await expectTouchSized(save, "the Save button");
      await save.tap();
      await poll(() => read(page, uri)).toContain("Saved by a tap.");
      await page.screenshot({ path: join(SHOTS, `${name}-2-saved.png`) });

      // Six views open: the Explorer, two Markdown files and three more.
      for (const path of ["/docs/cheatsheet.md", "/src/hello.ts", "/data/sample.json"]) {
        await page.evaluate(({ uri, id }) => window.platform.commands.call(`${id}/open`, { uri }), {
          uri: `file:///browser${path}`,
          id: FILES,
        });
      }
      await poll(async () => (await views(page)).length).toBe(6);
      await poll(() => header(page).textContent()).toContain("sample.json");
      // Every tab's label is whole (two lines at most, not cut with an ellipsis).
      for (const label of await page.getByRole("tab").all()) {
        const clipped = await label.evaluate((el) => {
          const text = el.firstElementChild as HTMLElement;
          return text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth;
        });
        expect(clipped, (await label.textContent()) ?? "").toBe(false);
      }
      await expectTouchSized(page.getByRole("tab"), "the tab bar's tabs");
      await page.screenshot({ path: join(SHOTS, `${name}-3-six-views.png`) });
      await tab(page, "Explorer").tap();
      await poll(() => header(page).textContent()).toContain("Explorer");
      expect(await row(page, "file:///browser/welcome.md").isVisible()).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it("has 44 px tap targets, selects a long-pressed row, and shows touch menus without shortcuts", async () => {
    const { context, page, errors } = await open(device);
    try {
      await tab(page, "Explorer").tap();
      await row(page, "file:///browser/welcome.md").waitFor();
      await expectTouchSized(page.getByRole("treeitem"), "the tree's rows");
      await expectTouchSized(header(page).getByRole("button"), "the header's buttons");

      // A long press selects its row, then the context menu opens, without shortcuts.
      const target = row(page, "file:///browser/docs");
      expect(await target.getAttribute("aria-selected")).toBe("false");
      await longPress(page, target);
      await poll(() => target.getAttribute("aria-selected")).toBe("true");
      const menu = page.getByRole("menu");
      await menu.waitFor();
      await expectTouchSized(menu.getByRole("menuitem"), "the context menu's entries");
      expect(await heights(page.locator('[data-slot="context-menu-shortcut"]'))).toEqual([]);
      await page.screenshot({ path: join(SHOTS, `${name}-4-context-menu.png`) });
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });

      // More: its entries 44 px tall; the menu bar's File menu opens beside it without covering
      // the tab bar, and shows no shortcuts (Save has Ctrl+S).
      await page.getByRole("button", { name: "More" }).tap();
      const more = page.getByTestId("phone-more");
      await more.waitFor();
      await expectTouchSized(more.getByRole("menuitem"), "More's entries");
      await more.getByRole("menuitem", { name: "File", exact: true }).tap();
      const file = page.locator('[data-slot="dropdown-menu-sub-content"]');
      await file.waitFor();
      await expectTouchSized(file.getByRole("menuitem"), "the File menu's entries");
      const shortcuts = page.locator('[data-slot="dropdown-menu-shortcut"]');
      expect(await shortcuts.count(), "the File menu has keybindings").toBeGreaterThan(0);
      expect(await heights(shortcuts)).toEqual([]);
      // The page is aria-hidden while the menu is open: the bar by its markup.
      const bar = await page.locator('nav[aria-label="Tab bar"]').boundingBox();
      for (const menu of [more, file]) {
        const box = await menu.boundingBox();
        if (!box || !bar) throw new Error("no menu or tab bar");
        expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      }
      await page.screenshot({ path: join(SHOTS, `${name}-5-more.png`) });
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it("shows Settings usable: the list and the form stacked in portrait", async () => {
    const { context, page, errors } = await open(device);
    try {
      await page.getByRole("button", { name: "More" }).tap();
      await page.getByRole("menuitem", { name: "Settings", exact: true }).tap();
      const list = page.getByTestId("settings-tree");
      const form = page.getByTestId("settings-pane");
      await list.waitFor();
      await page.screenshot({ path: join(SHOTS, `${name}-6-settings.png`) });
      const a = await list.boundingBox();
      const b = await form.boundingBox();
      if (!a || !b) throw new Error("no settings");
      if (portrait) {
        // Stacked: the list above the form, each the panel's width.
        expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);
        expect(Math.round(b.width)).toBeGreaterThanOrEqual(Math.round(a.width) - 1);
      }
      // The form has room for its fields either way.
      expect(b.width).toBeGreaterThanOrEqual(portrait ? 300 : 400);
      expect(b.height).toBeGreaterThan(100);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
  it("shows a file panel as a list for the finger: name and size, a tap opening", async () => {
    const { context, page, errors } = await open(device);
    try {
      await page.evaluate(
        ({ id }) => window.platform.commands.call(`${id}/new-panel`, { uri: "file:///browser" }),
        { id: FILES },
      );
      const panel = page.getByTestId("files-panel");
      await panel.locator('[data-uri="file:///browser/welcome.md"]').waitFor();
      const rows = panel.locator('[data-panel-body] [role="row"]');
      await expectTouchSized(rows, "the file panel's rows");
      // In portrait the panel is narrow: the modified date and the type columns are hidden.
      const hidden = await panel.getByRole("columnheader", { name: "Modified" }).isHidden();
      expect(hidden).toBe(portrait);
      await page.screenshot({ path: join(SHOTS, `${name}-7-file-panel.png`) });
      // A tap enters a folder, a tap on a file opens it.
      await panel.locator('[data-uri="file:///browser/data"]').tap();
      await panel.locator('[data-uri="file:///browser/data/sample.json"]').tap();
      await poll(async () =>
        (await views(page)).some((v) => v.instance === "file:///browser/data/sample.json"),
      ).toBe(true);
      await poll(() => header(page).textContent()).toContain("sample.json");
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
