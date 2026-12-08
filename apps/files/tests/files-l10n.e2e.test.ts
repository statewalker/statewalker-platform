// The files demo in another language, in Chromium (served from `dist/`): the language switched
// from the status bar's language item (live, no reload) and asked for with `?lang=`; the explorer's
// context menu, a dialog, the settings window's Files and Editor categories, the PortableText
// toolbar and the editors' status bar follow. `L10N_SHOTS=<dir>` also saves screenshots there.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";
const SHOTS = process.env.L10N_SHOTS;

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

/** The app in a fresh profile and memory storage; `query` adds to the address (`&lang=de`). */
async function open(query = ""): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory${query}`);
  await page.waitForFunction(() => window.platform !== undefined);
  await row(page, "file:///browser/welcome.md").waitFor();
  return { page, errors };
}

const row = (page: Page, uri: string) => page.locator(`[role="treeitem"][data-uri="${uri}"]`);
const dialog = (page: Page) => page.getByTestId("dialog");
const statusbar = (page: Page) => page.getByTestId("statusbar");
const call = <T>(page: Page, command: string, input: unknown = {}) =>
  page.evaluate(({ command, input }) => window.platform.commands.call<T>(command, input), {
    command,
    input,
  });

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `l-${name}.png`) });
}

/** A menu or dialog closing still holds the page's pointer events for its animation. */
async function settled(page: Page): Promise<void> {
  await dialog(page).waitFor({ state: "detached" });
  await page.getByRole("menu").waitFor({ state: "detached" });
  await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents)).not.toBe("none");
}

/** The context menu of a row, open: its entries' texts. */
async function contextMenuOf(page: Page, uri: string): Promise<string[]> {
  await settled(page);
  await row(page, uri).click({ button: "right" });
  const menu = page.getByRole("menu");
  await menu.waitFor();
  return menu.getByRole("menuitem").allInnerTexts();
}

describe("the files demo in other languages", () => {
  it("switches to French from the status bar, live", async () => {
    const { page, errors } = await open();
    await expect.poll(() => statusbar(page).innerText()).toContain("English");

    // The status bar's language item asks in a dialog; picking Français switches at once.
    await statusbar(page).getByText("English", { exact: true }).click();
    await expect.poll(() => dialog(page).innerText()).toContain("Display Language");
    await dialog(page)
      .getByRole("option", { name: /^Français/ })
      .click();
    await dialog(page).getByRole("button", { name: "Switch" }).click();
    await expect.poll(() => page.evaluate(() => window.platform.l10n.locale())).toBe("fr");
    await expect.poll(() => statusbar(page).innerText()).toContain("Français");
    await expect.poll(() => statusbar(page).innerText()).toContain("Li 1, Col 1");

    // The explorer: mounts, its context menu.
    await expect
      .poll(() => page.locator('[role="treeitem"][data-kind="root"]').allInnerTexts())
      .toEqual(["STOCKAGE DU NAVIGATEUR", "TEMPORAIRE"]);
    const entries = (await contextMenuOf(page, "file:///browser/welcome.md")).join("\n");
    expect(entries).toMatch(/Renommer…/);
    expect(entries).toMatch(/Propriétés/);
    expect(entries).not.toMatch(/Rename|Properties/);
    await shot(page, "fr-context-menu");
    await page.keyboard.press("Escape");

    // A dialog: New Folder, from the explorer's context menu.
    expect((await contextMenuOf(page, "file:///browser")).join("\n")).toMatch(/Nouveau dossier/);
    await page.getByRole("menuitem", { name: /Nouveau dossier/ }).click();
    await expect.poll(() => dialog(page).innerText()).toContain("Nom du dossier");
    await dialog(page).getByRole("button", { name: "Annuler" }).click();
    await dialog(page).waitFor({ state: "detached" });

    // The settings: the Files and Editor categories, the Files page's settings.
    await call(page, "system.settings/open");
    const tree = page.getByTestId("settings-tree");
    await expect.poll(() => tree.innerText()).toContain("Fichiers");
    await expect.poll(() => tree.innerText()).toContain("Éditeur");
    await tree.getByText("Fichiers", { exact: true }).first().click();
    const files = page.locator(`[data-testid="settings-page"][data-fragment="${FILES}"]`);
    await expect.poll(() => files.innerText()).toContain("Afficher les fichiers masqués");
    await expect.poll(() => files.innerText()).toContain("Confirmer avant de supprimer");
    await shot(page, "fr-settings");

    // The PortableText editor's toolbar.
    await call(page, `${FILES}/open`, {
      uri: "file:///browser/welcome.md",
      editor: "portable-text",
    });
    const toolbar = page.getByRole("toolbar", { name: "Mise en forme" });
    await toolbar.waitFor();
    await toolbar.getByRole("button", { name: "Gras" }).waitFor();
    await toolbar.getByRole("button", { name: "Annuler" }).waitFor();
    expect(errors).toEqual([]);
  });

  it("starts in German with ?lang=de: context menu, the Copy/Move dialog, the toolbar", async () => {
    const { page, errors } = await open("&lang=de");
    expect(await page.evaluate(() => window.platform.l10n.locale())).toBe("de");
    await expect.poll(() => statusbar(page).innerText()).toContain("Deutsch");
    const entries = (await contextMenuOf(page, "file:///browser/welcome.md")).join("\n");
    expect(entries).toMatch(/Umbenennen…/);
    expect(entries).toMatch(/Eigenschaften/);
    await page.keyboard.press("Escape");
    await settled(page);

    // Explorer → a file panel: the drop asks Copy or Move.
    await call(page, `${FILES}/new-panel`, { uri: "file:///temp" });
    const temp = page.locator('[data-testid="files-panel"][data-folder="file:///temp"]');
    await temp.waitFor();
    await expect.poll(() => temp.innerText()).toContain("Dieser Ordner ist leer.");
    await row(page, "file:///browser/welcome.md").dragTo(temp.locator("[data-panel-body]"));
    await expect.poll(() => dialog(page).innerText()).toContain("Kopieren oder verschieben");
    await expect.poll(() => dialog(page).innerText()).toContain("„welcome.md“");
    await shot(page, "de-copy-move-dialog");
    await dialog(page)
      .getByRole("option", { name: /^Kopieren/ })
      .click();
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await temp.locator('[role="row"][data-uri="file:///temp/welcome.md"]').waitFor();

    // The settings and the PortableText toolbar.
    await call(page, "system.settings/open");
    await expect.poll(() => page.getByTestId("settings-tree").innerText()).toContain("Dateien");
    await call(page, `${FILES}/open`, {
      uri: "file:///browser/welcome.md",
      editor: "portable-text",
    });
    const toolbar = page.getByRole("toolbar", { name: "Formatierung" });
    await toolbar.getByRole("button", { name: "Fett" }).waitFor();
    expect(errors).toEqual([]);
  });

  it("writes Russian in the PortableText editor, and remembers the language", async () => {
    const { page, errors } = await open("&lang=ru");
    await call(page, `${FILES}/open`, {
      uri: "file:///browser/welcome.md",
      editor: "portable-text",
    });
    const toolbar = page.getByRole("toolbar", { name: "Форматирование" });
    await toolbar.getByRole("button", { name: "Полужирный" }).waitFor();
    await expect.poll(() => statusbar(page).innerText()).toContain("Слов:");
    // The block style list names the styles in Russian.
    await toolbar.getByRole("button", { name: "Стиль блока" }).click();
    await page.getByRole("menuitem", { name: "Заголовок 2" }).waitFor();
    await shot(page, "ru-portable-text");
    await page.keyboard.press("Escape");

    // Switched without `?lang=`, the language is kept for the next start.
    await call(page, `${FILES}/choose-language`, { locale: "fr" });
    await page.goto(`${app.url}?storage=memory`);
    await page.waitForFunction(() => window.platform !== undefined);
    expect(await page.evaluate(() => window.platform.l10n.locale())).toBe("fr");
    expect(errors).toEqual([]);
  });
});
