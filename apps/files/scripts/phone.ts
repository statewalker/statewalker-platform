// PROTOTYPE: the page on phones (statewalker/statewalker-root#635), run by `scripts/run.ts
// browser` as its last step: iPhone 14 in portrait and in landscape and Pixel 7, with touch, each
// on a runtime of its own. The page is the phone's (one surface at a time, landscape included); a
// tap opens a file and what is typed is saved; with six views open the explorer is still the
// first tab; buttons, menu entries and rows are at least 44 px tall; a long press selects its row
// and opens its menu, without opening the file; touch menus show no shortcuts. Screenshots go to
// data/phone-<device>-*.png. A touch tablet (iPad Pro 11) is checked for its rows only.
import type { Browser, Locator, Page } from "playwright-core";
import { devices } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and the runtime's answers, untyped as in run.ts
type Json = any;
const TOUCH = 44;

const DEVICES = [
  ["iphone-14", devices["iPhone 14"]],
  ["iphone-14-landscape", devices["iPhone 14 landscape"]],
  ["pixel-7", devices["Pixel 7"]],
] as const;

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`phone: ${what}`);
}

/** Each visible element `locator` finds is at least 44 px tall (and there is one). */
async function touchSized(locator: Locator, what: string) {
  let seen = 0;
  for (const el of await locator.all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (!box) continue;
    seen++;
    check(box.height >= TOUCH - 0.5, `${what}: ${Math.round(box.height)} px tall`);
  }
  check(seen > 0, `${what}: none visible`);
}

/** A finger resting on `locator` (CDP touch events: Playwright's `tap` is a short one). */
async function longPress(page: Page, locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  check(box, "nothing to press");
  const point = { x: box.x + Math.min(60, box.width / 2), y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(800);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** A touch tablet (not the phone page): 44 px tree rows that don't overlap (#212's review). */
async function tabletRows(browser: Browser, base: string, data: string) {
  const context = await browser.newContext({ ...devices["iPad Pro 11"], deviceScaleFactor: 1 });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/?host=browser&runtime=alice/tablet-${Date.now().toString(36)}`);
    await page.evaluate(() => (window as Json).pm.booted);
    const rows = page.getByRole("treeitem");
    await rows.filter({ hasText: "welcome.md" }).first().waitFor();
    let bottom = Number.NEGATIVE_INFINITY;
    for (const row of await rows.all()) {
      const box = await row.boundingBox();
      if (!box) continue;
      check(box.height >= TOUCH - 0.5, `tablet row ${Math.round(box.height)} px tall`);
      check(box.y >= bottom - 0.5, "tablet rows overlap");
      bottom = box.y + box.height;
    }
    await page.screenshot({ path: `${data}phone-ipad-pro-11-rows.png` });
    console.log("   ipad-pro-11: 44 px tree rows, none overlapping");
  } finally {
    await context.close();
  }
}

export async function phoneChecks(browser: Browser, base: string, data: string) {
  await tabletRows(browser, base, data);
  for (const [name, device] of DEVICES) {
    const context = await browser.newContext({ ...device, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = (n: string) => page.screenshot({ path: `${data}phone-${name}-${n}.png` });
    try {
      const runtime = `alice/phone-${name}-${Date.now().toString(36)}`;
      await page.goto(`${base}/?host=browser&runtime=${runtime}`);
      await page.evaluate(() => (window as Json).pm.booted);
      // the open files, over them the explorer in its drawer, which the bar at the foot opens
      const open = page.locator('nav[aria-label="Views"]');
      const tabs = open.getByRole("button", { name: /^(?!Close ).*\.\w+$/ });
      const foot = page.locator('nav[aria-label="Actions"]');
      const files = foot.getByRole("button", { name: "Explorer", exact: true });
      const drawer = page.locator("[data-drawer]");
      const row = (kind: string, name: string) =>
        page.locator(`[role="treeitem"][data-kind="${kind}"]`, { hasText: name }).first();
      // the phone's page, in landscape too (one surface, no dock)
      await files.waitFor();
      check((await page.locator(".dv-dockview").count()) === 0, "a dock on a phone");
      await row("file", "welcome.md").waitFor();
      await shot("1-start");

      // targets: the menu bar, the explorer's toolbar, its rows, the tab strip
      const bar = page.getByRole("menubar", { name: "Menu bar" });
      await touchSized(page.getByRole("button"), "buttons");
      await touchSized(bar.getByRole("menuitem"), "the menu bar's menus");
      await touchSized(page.getByRole("treeitem"), "tree rows");

      // a long press selects the row and opens its menu; the file does not open
      const target = row("file", "welcome.md");
      check((await target.getAttribute("aria-selected")) !== "true", "welcome.md selected");
      await longPress(page, target);
      const menu = page.getByRole("menu");
      await menu.waitFor();
      check((await target.getAttribute("aria-selected")) === "true", "long press: not selected");
      check((await tabs.count()) === 0, "long press opened the file");
      await touchSized(menu.getByRole("menuitem"), "context menu entries");
      await shot("2-long-press");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });

      // the View menu, behind the bar's one button: 44 px entries, no shortcuts (Explorer has Alt+E)
      const viewMenu = async () => {
        await bar.getByRole("menuitem", { name: "Menu", exact: true }).tap();
        await menu.getByRole("menuitem", { name: "View", exact: true }).tap();
        await menu.nth(1).waitFor();
      };
      await viewMenu();
      // as long as it is, it stays on the screen, and scrolls
      const screen = page.viewportSize() ?? { width: 0, height: 0 };
      const long = await menu.nth(1).boundingBox();
      check(
        !!long && long.y + long.height <= screen.height && long.x + long.width <= screen.width,
        `the View menu goes off the screen: ${JSON.stringify(long)}`,
      );
      await touchSized(menu.getByRole("menuitem"), "View menu entries");
      const hints = page.locator('[data-slot="menubar-shortcut"]');
      check((await hints.count()) > 0, "the View menu names no keys");
      for (const hint of await hints.all())
        check(!(await hint.isVisible()), "a shortcut shows on a touch screen");
      await shot("3-menu");
      while (await menu.count()) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(100);
      }

      // the Markdown as text, whose preview comes first on a phone
      await page.evaluate(
        ([rt]) =>
          (window as Json).pm.call("runtime", rt, "run", "system.workbench/set-setting", {
            key: "system.files/markdown-editor",
            value: "org.statewalker.markdown/editor",
          }),
        [runtime],
      );
      // a tap opens a file; what is typed is saved (editors save by themselves; Save if shown)
      await row("file", "welcome.md").tap();
      // a text is read first there; its text to edit is one tap away
      await page.locator("[data-preview]:visible").waitFor();
      await page.getByRole("button", { name: "Edit", exact: true }).tap();
      const editor = page.locator(".cm-content:visible").first();
      await editor.waitFor();
      // the menus and the bell are on one row
      const bell = await page.locator("header > button:visible").last().boundingBox();
      const menus = await bar.boundingBox();
      check(!!bell && !!menus && bell.y <= menus.y + 8, "the bell is on a row under the menus");
      const field = await page.locator(".cm-editor:visible").first().boundingBox();
      const around = await page.locator("[data-panel]:visible").first().boundingBox();
      check(!!field && !!around && field.y - around.y < 12, "a gap over the editor");
      await editor.tap();
      await page.keyboard.press("Control+End");
      await page.keyboard.type("\nSaved on a phone.");
      const save = page.getByRole("button", { name: "Save", exact: true });
      if (await save.isVisible()) {
        await touchSized(save, "Save");
        await save.tap();
      }
      await page.waitForFunction(
        async ([rt]) =>
          (
            await (window as Json).pm.call("runtime", rt, "run", "system.files/read", {
              uri: "resource://notes/welcome.md",
            })
          ).text.includes("Saved on a phone."),
        [runtime],
        { polling: 200, timeout: 10000 },
      );
      await shot("4-saved");

      // four files, each opened from the explorer's drawer, which it closes; File Properties at the
      // other side
      await files.tap();
      await drawer.waitFor();
      await row("directory", "notes").tap();
      await row("directory", "data").tap();
      for (const f of ["ideas.md", "todo.txt", "sample.json"]) {
        if (!(await drawer.count())) await files.tap();
        await row("file", f).tap();
        await drawer.waitFor({ state: "detached" });
        await page.locator(".cm-content:visible, [data-preview]:visible").first().waitFor();
      }
      await viewMenu();
      await page.getByRole("menuitem", { name: /File Properties/ }).tap();
      await page.locator('[data-drawer="end"]').waitFor();
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      check((await tabs.count()) === 4, `${await tabs.count()} files' tabs, not 4`);
      await touchSized(tabs, "tabs");
      await touchSized(foot.getByRole("button"), "the bar at the foot");
      await files.tap();
      await page.locator('[role="treeitem"][data-kind="mount"]').first().waitFor();
      await shot("5-views");
      check(errors.length === 0, `page errors: ${errors.join("; ")}`);
      console.log(
        `   ${name}: phone page, 44 px targets, long press, menus, drawers, tap and save`,
      );
    } finally {
      await context.close();
    }
  }
}
