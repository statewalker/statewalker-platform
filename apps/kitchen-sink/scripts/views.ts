// Opens every view of the View and Help menus and every dialog that a menu opens (an item that ends
// in "…"), on a desktop and on a phone, and looks at each (scripts/look.ts). It knows nothing of what
// they are for: that is what the use cases are for (docs/use-cases.md).
//
// What is wrong today is listed in views.known.json, by finding, with where it shows. The run fails
// on a finding that is not listed there, and on a listed one that no longer shows: the list only
// gets shorter. `node scripts/run.ts views` leaves its report and its pictures in data/views/;
// `node scripts/run.ts views write` writes the list anew, for a change that mends some of it.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { declaredContributions, type MenuItem } from "@statewalker/core.sdk";
import { type HostApp, launchChromium, serveLocalPage } from "@statewalker/devkit.app.node/hosts";
import type { Browser, Page } from "playwright-core";
import { kitchenSinkApp } from "../application.ts";
import { arm, look, selfCheck } from "./look.ts";
import { runIn, welcomed } from "./page.ts";

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const PORT = 8791;
const WHOLE = "the page";
const DARK = "system.workbench/toggle-theme";
/** Not in the walk: the browser's own picker of files; the theme, which the end of the walk changes. */
const NOT_RUN = new Set(["system.explorer/upload", DARK]);

interface Item {
  menu: string;
  command: string;
  title: string;
  args: Record<string, unknown>;
}

/** The menus' items, as the catalog's fragments declare them. */
function items(app: HostApp): { views: Item[]; dialogs: Item[] } {
  const views = new Map<string, Item>();
  const dialogs = new Map<string, Item>();
  for (const id of kitchenSinkApp.fragments) {
    const fragment = app.catalog.fragments.get(id);
    for (const c of (fragment && declaredContributions(fragment)) ?? []) {
      // biome-ignore lint/suspicious/noExplicitAny: contributions of every kind
      const any = c as any;
      const own: MenuItem[] =
        c.kind === "menu"
          ? [any]
          : c.kind === "command"
            ? (any.menus ?? []).map((m: MenuItem) => ({ ...m, command: any.id }))
            : [];
      for (const m of own) {
        const item = { menu: m.menu, command: m.command, title: m.title, args: { ...m.args } };
        if (m.page || NOT_RUN.has(m.command)) continue;
        if (m.title.endsWith("…")) {
          if (["file", "edit", "view", "run", "help"].includes(m.menu))
            dialogs.set(m.command, item);
        } else if (m.menu === "view" || m.menu === "help") views.set(m.command, item);
      }
    }
  }
  // the help floats over the other views: last
  const last = (i: Item) => Number(i.menu === "help");
  return {
    views: [...views.values()].sort((a, b) => last(a) - last(b)),
    dialogs: [...dialogs.values()],
  };
}

const MENUS: Record<string, string> = {
  file: "File",
  edit: "Edit",
  view: "View",
  run: "Run",
  help: "Help",
};

/** Chooses an item in its menu, or in a submenu of it, as a person does. */
async function choose(page: Page, { menu, title }: Item) {
  // a phone holds the menus in one
  const one = page.getByRole("menubar").getByRole("menuitem", { name: "Menu", exact: true });
  if (await one.isVisible()) await one.click();
  const top = page.getByRole("menuitem", { name: MENUS[menu] as string, exact: true });
  await top.first().click();
  await page.waitForTimeout(100);
  // the menu opened last: a phone's own holds "Help" too
  const item = page
    .locator("[role=menu]")
    .last()
    .locator('[role^="menuitem"]:visible', { hasText: title });
  const named = async () => {
    for (const i of await item.all())
      if ((await i.innerText()).split("\n")[0]?.trim() === title) return i;
  };
  let found = await named();
  if (!found) {
    const menus = page.locator("[role=menu]");
    const subs = menus.nth((await menus.count()) - 1).locator('[aria-haspopup="menu"]');
    for (let i = 0; i < (await subs.count()) && !found; i++) {
      await subs.nth(i).click();
      await page.waitForTimeout(150);
      found = await named();
    }
  }
  if (found && (await found.getAttribute("aria-disabled")) !== "true") return found.click();
  throw new Error(found ? "its menu item is disabled" : "its menu does not have it");
}

/** Closes the menus that a choice left open. */
async function closeMenus(page: Page) {
  for (let i = 0; i < 4 && (await page.locator("[role=menu]").count()); i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
}

/** Waits until what shows in `selector` stays the same for a moment: what it asks a server came. */
async function settled(page: Page, selector: string) {
  const read = () =>
    page
      .locator(selector)
      .first()
      .innerText({ timeout: 1000 })
      .catch(() => "");
  let last = await read();
  for (let same = 0, i = 0; same < 4 && i < 40; i++) {
    await page.waitForTimeout(100);
    const now = await read();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}

/** Finding → where it shows ("desktop <command>"). */
type Findings = Map<string, Set<string>>;

async function walk(app: HostApp, browser: Browser, size: keyof typeof SIZES, out: string) {
  const findings: Findings = new Map();
  const context = await browser.newContext({ viewport: SIZES[size] });
  const page = await context.newPage();
  // a view that cannot be reached is a finding, not a wait
  page.setDefaultTimeout(5000);
  let where = WHOLE;
  const add = (found: string) =>
    findings.set(found, (findings.get(found) ?? new Set()).add(`${size} ${where}`));
  page.on("pageerror", (e) => add(`page error: ${e.message.split("\n")[0]}`));
  const runtime = `alice/views-${size}`;
  const run = runIn(page, runtime);
  const open = async () => {
    await page.goto(`http://127.0.0.1:${PORT}/?runtime=${runtime}`);
    // biome-ignore lint/suspicious/noExplicitAny: the page's window
    await page.evaluate(() => (window as any).pm.booted);
    await arm(page);
  };
  const shot = (name: string) =>
    page.screenshot({ path: `${out}/${size}-${name.replace(/\W+/g, "_")}.png` });

  await open();
  await welcomed(page, size === "desktop");
  for (const found of await look(page)) add(found);
  await shot("start");
  // a page that is opened again serves its workspace as before
  await open();
  await page.waitForTimeout(500);

  const { views, dialogs } = items(app);
  const visible = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-surface]")]
        .filter((e) => e.getClientRects().length > 0)
        .map((e) => e.dataset.surface as string),
    );
  /** What a page tells its person beside the views: a command that failed says so there. */
  const toasts = "[data-sonner-toast]";
  const lookAtToasts = async () => {
    if (!(await page.locator(toasts).count())) return;
    // one may go while it is looked at
    for (const f of await look(page, toasts)) if (f !== "nothing shows") add(f);
  };
  for (const item of views) {
    where = item.command;
    try {
      const before = (await visible()).join();
      await choose(page, item);
      for (let i = 0; i < 20 && (await visible()).join() === before; i++)
        await page.waitForTimeout(100);
      await page.waitForTimeout(250);
      const now = await visible();
      await lookAtToasts();
      // it shows already: the call only tells its name
      const id = (await run(item.command, item.args))?.surfaceId as string | undefined;
      if (id && !now.includes(id)) add("choosing it shows nothing");
      else if (id) {
        await settled(page, `[data-surface="${id}"]`);
        for (const f of await look(page, `[data-surface="${id}"]`)) add(f);
      }
    } catch (e) {
      add(`it does not open: ${(e as Error).message.split("\n")[0]}`);
      await closeMenus(page);
    }
    await shot(item.command);
    if (size === "phone") await page.keyboard.press("Escape");
  }
  const box = page.locator("[role=dialog][data-state=open], [role=alertdialog]").first();
  for (const item of dialogs) {
    where = item.command;
    const told = await page.locator(toasts).count();
    try {
      await choose(page, item);
    } catch (e) {
      add(`it does not open: ${(e as Error).message.split("\n")[0]}`);
      await closeMenus(page);
      continue;
    }
    let shown = false;
    let answered = false;
    for (let i = 0; i < 30 && !shown && !answered; i++) {
      await page.waitForTimeout(100);
      shown = await box.isVisible();
      answered = (await page.locator(toasts).count()) > told;
    }
    await lookAtToasts();
    await shot(item.command);
    if (!shown) {
      // "Select a file or folder first" is an answer too
      if (!answered) add("no dialog opens");
      continue;
    }
    for (const f of await look(page, "[role=dialog][data-state=open], [role=alertdialog]")) add(f);
    await page.keyboard.press("Escape");
    await box.waitFor({ state: "hidden", timeout: 2000 }).catch(() => add("Escape leaves it open"));
    await page.waitForTimeout(200);
    if (await page.evaluate(() => (document.activeElement ?? document.body) === document.body))
      add("the focus is lost once it closes");
  }
  where = `${WHOLE}, at the end`;
  for (const found of await look(page)) add(found);
  where = `${WHOLE}, dark`;
  await run(DARK);
  await page.waitForTimeout(700);
  for (const found of await look(page)) add(found);
  await shot("dark");
  await context.close();
  return findings;
}

export async function viewsRun(app: HostApp, write: boolean) {
  await app.buildWeb();
  const out = `${app.root}data/views`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const server = await serveLocalPage(app, PORT);
  const browser = await launchChromium();
  try {
    await selfCheck(await browser.newPage());
    const sizes = Object.keys(SIZES) as (keyof typeof SIZES)[];
    const all: Findings = new Map();
    for (const findings of await Promise.all(sizes.map((s) => walk(app, browser, s, out))))
      for (const [found, places] of findings)
        all.set(found, new Set([...(all.get(found) ?? []), ...places]));
    const now = Object.fromEntries([...all].sort().map(([f, places]) => [f, [...places].sort()]));
    writeFileSync(`${out}/report.json`, `${JSON.stringify(now, null, 2)}\n`);
    const file = `${app.root}tests/views.known.json`;
    // a list that fits on a line is on one, as the linter wants it
    if (write)
      writeFileSync(
        file,
        `${JSON.stringify(now, null, 2).replace(/\[\s+("[^"\n]*")\s+\]/g, "[$1]")}\n`,
      );
    const known: Record<string, string[]> = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : {};
    const pairs = (o: Record<string, string[]>) =>
      Object.entries(o).flatMap(([f, places]) => places.map((p) => `${f}  (${p})`));
    const fresh = pairs(now).filter((p) => !pairs(known).includes(p));
    const mended = pairs(known).filter((p) => !pairs(now).includes(p));
    console.log(`${Object.keys(now).length} causes, in data/views/report.json`);
    if (fresh.length) console.log(`\nNew:\n  ${fresh.join("\n  ")}`);
    if (mended.length)
      console.log(`\nMended, to take off tests/views.known.json:\n  ${mended.join("\n  ")}`);
    if (fresh.length + mended.length) throw new Error("The views differ from views.known.json");
  } finally {
    await browser.close();
    server.close();
  }
}
