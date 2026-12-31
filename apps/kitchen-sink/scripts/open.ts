// The rules on what opens: a view, a dialog, and a page that throws. Each takes the way to choose it,
// so that `selfCheck` shows it red on a bad page and quiet on a good one with the code that the walk
// through the application uses (scripts/views.ts).

import type { Page } from "playwright-core";
import { arm, look } from "./look.ts";

type Add = (found: string) => void;

/** What a page tells its person beside the views: a command that failed says so there. */
const TOASTS = "[data-sonner-toast]";
const DIALOG = "[role=dialog][data-state=open], [role=alertdialog]";

const firstLine = (e: unknown) => (e as Error).message.split("\n")[0];

/** What the page throws, from now on. */
export const watchErrors = (page: Page, add: Add) =>
  page.on("pageerror", (e) => add(`page error: ${firstLine(e)}`));

async function lookAtToasts(page: Page, add: Add) {
  if (!(await page.locator(TOASTS).count())) return;
  // one may go while it is looked at
  for (const f of await look(page, TOASTS)) if (f !== "nothing shows") add(f);
}

/** The views that show. */
const visible = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-surface]")]
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => e.dataset.surface as string),
  );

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

/** Chooses a view and looks at it. `idOf` tells its name once it is open. */
export async function openView(
  page: Page,
  add: Add,
  choose: () => Promise<void>,
  idOf: () => Promise<string | undefined>,
) {
  try {
    const before = (await visible(page)).join();
    await choose();
    for (let i = 0; i < 20 && (await visible(page)).join() === before; i++)
      await page.waitForTimeout(100);
    await page.waitForTimeout(250);
    const now = await visible(page);
    await lookAtToasts(page, add);
    const id = await idOf();
    if (id && !now.includes(id)) add("choosing it shows nothing");
    else if (id) {
      await settled(page, `[data-surface="${id}"]`);
      for (const f of await look(page, `[data-surface="${id}"]`)) add(f);
    }
  } catch (e) {
    add(`it does not open: ${firstLine(e)}`);
  }
}

/** Chooses what opens a dialog, looks at it, and closes it by Escape. `shot` is called while it is
 * open. */
export async function openDialog(
  page: Page,
  add: Add,
  choose: () => Promise<void>,
  shot: () => Promise<unknown> = async () => {},
) {
  const box = page.locator(DIALOG).first();
  const told = await page.locator(TOASTS).count();
  try {
    await choose();
  } catch (e) {
    return add(`it does not open: ${firstLine(e)}`);
  }
  let shown = false;
  let answered = false;
  for (let i = 0; i < 30 && !shown && !answered; i++) {
    await page.waitForTimeout(100);
    shown = await box.isVisible();
    answered = (await page.locator(TOASTS).count()) > told;
  }
  await lookAtToasts(page, add);
  await shot();
  if (!shown) {
    // "Select a file or folder first" is an answer too
    if (!answered) add("no dialog opens");
    return;
  }
  for (const f of await look(page, DIALOG)) add(f);
  await page.keyboard.press("Escape");
  await box.waitFor({ state: "hidden", timeout: 2000 }).catch(() => add("Escape leaves it open"));
  await page.waitForTimeout(200);
  if (await page.evaluate(() => (document.activeElement ?? document.body) === document.body))
    add("the focus is lost once it closes");
}

/** A page whose buttons open a view and a dialog, well or not. */
const PAGE = `<!doctype html><html lang="en"><title>t</title><main>
  <button id="view">View</button><button id="blank">Blank</button><button id="none">None</button>
  <button id="ask">Ask…</button><button id="lost">Lost…</button><button id="stays">Stays…</button>
  <button id="throws">Throws</button><button id="tells">Tells…</button>
  <section data-surface="view" hidden>Notes</section>
  <section data-surface="blank" hidden><div style="height:9px"></div></section></main><script>{
  const on = (id, run) => { document.getElementById(id).onclick = run; };
  const show = (id) => { document.querySelector('[data-surface=' + id + ']').hidden = false; };
  on("view", () => show("view")); on("blank", () => show("blank"));
  const dialog = (id, closes, back) => on(id, () => {
    const box = document.createElement("div");
    box.role = "dialog"; box.dataset.state = "open"; box.ariaLabel = "Name"; box.tabIndex = -1;
    box.innerHTML = "<button>Cancel</button>";
    box.onkeydown = (e) => { if (e.key !== "Escape" || !closes) return;
      box.remove(); if (back) document.getElementById(id).focus(); };
    document.querySelector("main").append(box); box.firstChild.focus();
  });
  dialog("ask", true, true); dialog("lost", true, false); dialog("stays", false, false);
  on("throws", () => { throw new Error("no such note"); });
  on("tells", () => { const t = document.createElement("p"); t.dataset.sonnerToast = "";
    t.textContent = "Select a file first"; document.querySelector("main").append(t); });
  }</script></html>`;

export async function selfCheckOpen(page: Page) {
  page.setDefaultTimeout(1000);
  let found: string[] = [];
  const add = (f: string) => found.push(f);
  watchErrors(page, add);
  const same = async (what: string, run: () => Promise<unknown>, expected: string[]) => {
    await page.setContent(PAGE);
    await arm(page);
    found = [];
    await run();
    if (found.join("\n") !== expected.join("\n"))
      throw new Error(`The rules are wrong on ${what}: ${JSON.stringify(found)}`);
  };
  const press = (id: string) => () => page.click(`#${id}`);
  const view = (id: string, name = id) => openView(page, add, press(id), async () => name);
  await same("a view that opens", () => view("view"), []);
  await same("a blank view", () => view("blank"), ["nothing shows"]);
  await same("a view that does not show", () => view("none", "view"), [
    "choosing it shows nothing",
  ]);
  await same("a view with no way to it", () => view("missing"), [
    "it does not open: page.click: Timeout 1000ms exceeded.",
  ]);
  await same("a dialog", () => openDialog(page, add, press("ask")), []);
  await same("an answer instead of a dialog", () => openDialog(page, add, press("tells")), []);
  await same("no dialog", () => openDialog(page, add, press("none")), ["no dialog opens"]);
  await same("a dialog that loses the focus", () => openDialog(page, add, press("lost")), [
    "the focus is lost once it closes",
  ]);
  await same("a dialog that Escape leaves", () => openDialog(page, add, press("stays")), [
    "Escape leaves it open",
  ]);
  await same(
    "a page that throws",
    () => page.click("#throws").then(() => page.waitForTimeout(100)),
    ["page error: no such note"],
  );
}
