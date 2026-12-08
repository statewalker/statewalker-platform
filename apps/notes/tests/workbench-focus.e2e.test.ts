// statewalker/statewalker-platform#147: the dock and the workbench model agree on the active view,
// a click activates a view whose content still holds the focus, and a view's `view/context` menu
// reads the context the view set in its own `onContextMenu`. The test adds to notes a `multiple`
// view, `pad`, whose component (appended to the notes bundle) is a focusable box that describes the
// item under the pointer on right click, and a `view/context` entry shown only for that item.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type StaticServer, serveStatic } from "@statewalker/app-shell.node/static-server";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DIST = resolve(import.meta.dirname, "..", "dist");
const NOTES = "org.statewalker.notes";
const NOTES_VIEW = `${NOTES}/notes`;
const PAD = `${NOTES}/pad`;

let server: StaticServer;
let browser: Browser;

beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/notes first`);
  }
  server = await serveStatic(DIST);
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/**
 * The pad view: a focusable box with a row; a right click describes the item under the pointer.
 * The row drags its instance (a custom MIME type), and a drop on the box shows what it got.
 */
const PAD_VIEW = `
import * as __padReact from "react";
const PAD_MIME = "application/x-pad";
export function PadView({ panel }) {
  const [dropped, setDropped] = __padReact.useState("");
  return __padReact.createElement(
    "div",
    {
      "data-testid": "pad-view",
      "data-pad": panel.instance ?? "",
      "data-dropped": dropped,
      tabIndex: 0,
      style: { height: "100%" },
      onContextMenu: (event) =>
        panel.setContext({
          padItem: event.target.closest("[data-testid=pad-row]") ? "row" : undefined,
        }),
      onDragOver: (event) => {
        if (event.dataTransfer.types.includes(PAD_MIME)) event.preventDefault();
      },
      onDrop: (event) => {
        event.preventDefault();
        setDropped(event.dataTransfer.getData(PAD_MIME));
      },
    },
    __padReact.createElement(
      "div",
      {
        "data-testid": "pad-row",
        draggable: true,
        onDragStart: (event) => event.dataTransfer.setData(PAD_MIME, panel.instance ?? ""),
      },
      "row " + (panel.instance ?? ""),
    ),
  );
}
`;

/** Open notes with the pad view, its context menu entry, and the notes view in the left zone. */
async function open(): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(`**/archives/${NOTES}/fragment.client.jsonc`, async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    const extensions = `"extensions": [
      { "point": "views", "data": { "id": "pad", "title": "Pad", "multiple": true },
        "reference": { "module": "./index.js", "export": "PadView" } },
      { "point": "menus", "data": { "menu": "view/context", "command": "${NOTES}/new-note",
        "when": "view == ${PAD} && padItem == row" } },`;
    await route.fulfill({ response, body: text.replace('"extensions": [', extensions) });
  });
  await page.route(`**/archives/${NOTES}/client/index.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + PAD_VIEW });
  });
  await page.goto(server.url);
  await page.getByTestId("notes-view").waitFor();
  await page.evaluate((id) => window.platform.workbench.move(id, "left"), NOTES_VIEW);
  return { page, errors };
}

const openPad = (page: Page, instance: string, zone?: string) =>
  page.evaluate(
    ({ view, instance, zone }) =>
      window.platform.commands.call<{ id: string }>("system.workbench/open-view", {
        view,
        instance,
        ...(zone ? { zone } : {}),
      }),
    { view: PAD, instance, zone },
  );

/** The model's active view (`list-views`). */
const modelActive = (page: Page) =>
  page.evaluate(
    async () =>
      (await window.platform.commands.call<{ active?: string }>("system.workbench/list-views"))
        .active,
  );

/** The views the dock shows in its active group. */
const dockActive = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".dv-active-group [data-testid]")]
      .map((e) => e.getAttribute("data-testid"))
      .filter((id) => id === "notes-view" || id === "pad-view"),
  );

describe("the workbench's active view", () => {
  it("stays the model's after update-view re-keys another view's tab", async () => {
    const { page, errors } = await open();
    try {
      await openPad(page, "a");
      await page.getByTestId("pad-view").waitFor();
      // The user works in the notes view (left), then something renames the pad's instance.
      await page.getByTestId("notes-view").click();
      await expect.poll(() => modelActive(page)).toBe(NOTES_VIEW);
      await page.evaluate(
        (id) =>
          window.platform.commands.call("system.workbench/update-view", { id, instance: "b" }),
        `${PAD}#a`,
      );
      await page.locator('[data-pad="b"]').waitFor();
      await expect.poll(() => modelActive(page)).toBe(NOTES_VIEW);
      await expect.poll(() => dockActive(page)).toEqual(["notes-view"]);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it("follows a click into a view whose content still holds the focus", async () => {
    const { page, errors } = await open();
    try {
      await openPad(page, "a");
      const pad = page.getByTestId("pad-view");
      await pad.click();
      await expect.poll(() => modelActive(page)).toBe(`${PAD}#a`);
      // Another view becomes active while the pad keeps the focus.
      await page.evaluate((id) => window.platform.workbench.setActive(id), NOTES_VIEW);
      await expect.poll(() => dockActive(page)).toEqual(["notes-view"]);
      await expect.poll(() => pad.evaluate((e) => document.activeElement === e)).toBe(true);
      await pad.click();
      await expect.poll(() => modelActive(page)).toBe(`${PAD}#a`);
      await expect.poll(() => dockActive(page)).toEqual(["pad-view"]);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});

describe("a view's context menu", () => {
  it("reads the context the view set in its own onContextMenu, the first time", async () => {
    const { page, errors } = await open();
    try {
      await openPad(page, "a");
      await page.getByTestId("pad-row").click({ button: "right" });
      await page.getByRole("menuitem", { name: "New note" }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("menu").waitFor({ state: "detached" });
      // Below the row the pad describes nothing: no entries, no workbench menu.
      await page.getByTestId("pad-view").click({ button: "right", position: { x: 10, y: 200 } });
      await page.waitForTimeout(300);
      await expect(page.getByRole("menu").count()).resolves.toBe(0);
      // And the row again, the first right click since the context was cleared.
      await page.getByTestId("pad-row").click({ button: "right" });
      await page.getByRole("menuitem", { name: "New note" }).waitFor();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});

describe("drag and drop between views", () => {
  it("reaches another view's body: dockview's own drop targets let a custom type through", async () => {
    const { page, errors } = await open();
    try {
      await openPad(page, "a");
      await openPad(page, "b", "right");
      const a = page.locator('[data-pad="a"]');
      const b = page.locator('[data-pad="b"]');
      await b.waitFor();
      await a.getByTestId("pad-row").dragTo(b, { targetPosition: { x: 40, y: 120 } });
      await expect.poll(() => b.getAttribute("data-dropped")).toBe("a");
      await b.getByTestId("pad-row").dragTo(a, { targetPosition: { x: 40, y: 120 } });
      await expect.poll(() => a.getAttribute("data-dropped")).toBe("b");
      // The views stay where they were: no dockview drop moved a panel.
      await expect(
        page.evaluate(() => window.platform.workbench.zoneOf("org.statewalker.notes/pad#b")),
      ).resolves.toBe("right");
      await expect(
        page.evaluate(() => window.platform.workbench.zoneOf("org.statewalker.notes/pad#a")),
      ).resolves.toBe("center");
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
