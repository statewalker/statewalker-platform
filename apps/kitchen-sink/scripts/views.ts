// Opens every view of the View and Help menus, of the File menu and of the settings, and every dialog
// that a menu opens (an item that ends in "…"), on a desktop and on a phone, and looks at each (scripts/look.ts). It knows nothing of what
// they are for: that is what the use cases are for (docs/use-cases.md).
//
// What is wrong today is listed in views.known.json, by finding, with where it shows. The run fails
// on a finding that is not listed there, and on a listed one that no longer shows: the list only
// gets shorter. `node scripts/run.ts views` leaves its report and its pictures in data/views/;
// `node scripts/run.ts views write` writes the list anew, for a change that mends some of it.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { declaredContributions, type MenuItem } from "@statewalker/core.sdk";
import { type HostApp, launchChromium, serveLocalPage } from "@statewalker/devkit.app.node/hosts";
import { ToggleTheme } from "@statewalker/system.workbench/api";
import type { Browser, Locator, Page } from "playwright-core";
import { kitchenSinkApp } from "../application.ts";
import { arm, look, selfCheck } from "./look.ts";
import { openDialog, openView, selfCheckOpen, watchErrors } from "./open.ts";
import { runIn, welcomed } from "./page.ts";

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const PORT = 8791;
const WHOLE = "the page";
/** Not in the walk: the browser's own picker of files; the theme, which the end of the walk changes. */
const NOT_RUN = new Set(["system.explorer/upload", ToggleTheme.id]);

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
        } else if (
          ["view", "help", "settings"].includes(m.menu) ||
          // a command that shows a view, and the same one when it runs again
          (m.menu === "file" && m.command.split("/")[1]?.startsWith("show"))
        )
          views.set(m.command, item);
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

/** Chooses a page of the settings, as a person does. */
async function chooseSetting(page: Page, title: string) {
  await choose(page, { menu: "file", command: "", title: "Settings", args: {} });
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings
    .getByRole("button", { name: title, exact: true })
    .click()
    .catch(async (e) => {
      await page.keyboard.press("Escape");
      throw e;
    });
}

/** The item of that title in the `depth`th open menu, or in a submenu of it, which is then open. */
async function itemOf(page: Page, title: string, depth: number): Promise<Locator | undefined> {
  const menus = page.locator("[role=menu]");
  const items = menus.nth(depth).locator('[role^="menuitem"]:visible');
  for (const i of await items.filter({ hasText: title }).all())
    if (
      (await i.innerText()).split("\n")[0]?.trim() === title &&
      (await i.getAttribute("aria-haspopup")) === null
    )
      return i;
  for (const sub of await items.and(page.locator('[aria-haspopup="menu"]')).all()) {
    await sub.press("Enter");
    await menus.nth(depth + 1).waitFor();
    const found = await itemOf(page, title, depth + 1);
    if (found) return found;
    await page.keyboard.press("ArrowLeft");
    await menus.nth(depth + 1).waitFor({ state: "detached" });
  }
}

/** Chooses an item in its menu, or in a submenu of it, as a person does. */
async function choose(page: Page, { menu, title }: Item) {
  if (menu === "settings") return chooseSetting(page, title);
  // a phone holds the menus in one
  const one = page.getByRole("menubar").getByRole("menuitem", { name: "Menu", exact: true });
  const phone = await one.isVisible();
  if (phone) await one.click();
  const top = page.getByRole("menuitem", { name: MENUS[menu] as string, exact: true });
  await top.first().click();
  await page.waitForTimeout(100);
  const found = await itemOf(page, title, phone ? 1 : 0);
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
  watchErrors(page, add);
  // a person of its own: the theme is a person's, on all of their pages
  const runtime = `${size}/views`;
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
  const choosing = (item: Item) => () =>
    choose(page, item).catch(async (e) => {
      await closeMenus(page);
      throw e;
    });
  for (const item of views) {
    where = item.command;
    // it shows already: the call only tells its name
    await openView(
      page,
      add,
      choosing(item),
      async () => (await run(item.command, item.args))?.surfaceId as string | undefined,
    );
    await shot(item.command);
    if (size === "phone") await page.keyboard.press("Escape");
  }
  for (const item of dialogs) {
    where = item.command;
    await openDialog(page, add, choosing(item), () => shot(item.command));
  }
  where = `${WHOLE}, at the end`;
  for (const found of await look(page)) add(found);
  where = `${WHOLE}, dark`;
  await run(ToggleTheme.id);
  // axe reads the colors there are: no finding means something only on a page that is dark
  await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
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
    await Promise.all([selfCheck(await browser.newPage()), selfCheckOpen(await browser.newPage())]);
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
