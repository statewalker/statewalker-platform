// The files application's page in a browser, driven by clicks (statewalker-platform#338; the
// browser host of apps/platform-model's runner before): the explorer, the editors, menus, dialogs,
// settings and languages with an agent on the same runtime, a PDF, a folder of many files, several
// explorers, mounts, the toolbar, Open With, upload and download, editors saving by themselves,
// keys; then phones (scripts/phone.ts), files dragged (scripts/drag.ts), the two file panes (scripts/panes.ts) and apps/files' data carried into the application.

import { createRequire } from "node:module";
import { Subscriber } from "@statewalker/core.host/testing";
import {
  type HostPage,
  type HostRun,
  minimalPdf,
  s3Target,
  servePage,
} from "@statewalker/devkit.app.node/hosts";
import { dialogsView } from "@statewalker/system.workbench/api";
import { app, root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

/** A real PNG (RGB, a gradient), for the image viewer: no codec, zlib only. */
function makePng(width: number, height: number): Buffer {
  const { crc32, deflateSync } = createRequire(import.meta.url)(
    "node:zlib",
  ) as typeof import("node:zlib");
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      raw.set([(x * 255) / width, (y * 255) / height, 200], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A PDF of a page per name, each a bookmark of its outline; its readers find its objects without
 * a table of them. */
function bookmarkedPdf(names: readonly string[]): string {
  const of = (i: number) => ({ page: 10 + 3 * i, text: 11 + 3 * i, mark: 12 + 3 * i });
  const objects: [number, string][] = [
    [1, "<< /Type /Catalog /Pages 2 0 R /Outlines 3 0 R >>"],
    [
      2,
      `<< /Type /Pages /Kids [${names.map((_, i) => `${of(i).page} 0 R`).join(" ")}] /Count ${names.length} >>`,
    ],
    [
      3,
      `<< /Type /Outlines /First ${of(0).mark} 0 R /Last ${of(names.length - 1).mark} 0 R /Count ${names.length} >>`,
    ],
    [4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  ];
  names.forEach((name, i) => {
    const { page, text, mark } = of(i);
    const stream = `BT /F1 24 Tf 72 720 Td (${name}) Tj ET`;
    const next = i + 1 < names.length ? ` /Next ${of(i + 1).mark} 0 R` : "";
    const previous = i ? ` /Prev ${of(i - 1).mark} 0 R` : "";
    objects.push(
      [
        page,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${text} 0 R /Resources << /Font << /F1 4 0 R >> >> >>`,
      ],
      [text, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`],
      [mark, `<< /Title (${name}) /Parent 3 0 R /Dest [${page} 0 R /Fit]${previous}${next} >>`],
    );
  });
  const body = objects.map(([n, o]) => `${n} 0 obj\n${o}\nendobj\n`).join("");
  return `%PDF-1.4\n${body}trailer\n<< /Root 1 0 R >>\n%%EOF\n`;
}

export async function filesPageChecks(
  connect: HostRun["connect"],
  { browser, page, open, origin }: HostPage,
) {
  const { compareChecks } = await import("./compare.ts");
  const { dragChecks } = await import("./drag.ts");
  const { gitChecks } = await import("./git.ts");
  const { panesChecks } = await import("./panes.ts");
  const { phoneChecks } = await import("./phone.ts");
  console.log(
    "\n16. The files app in the page, driven by clicks, and an agent on the same runtime",
  );
  const RT = "carol/files";
  await open(`runtime=${RT}`);
  const agent = new Subscriber("agent", await connect(RT));
  const panel = (surfaceId: string) => page.locator(`[data-panel="${surfaceId}"]`);
  const tree = panel("explorer");
  const tab = (title: string) => page.locator(".dv-tab", { hasText: title });
  /** Closes a view at a side, whose tab is an icon: with its menu. */
  const closeAside = async (title: string) => {
    await tab(title).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Close", exact: true }).click();
  };
  const row = (name: string) => tree.getByRole("treeitem", { name, exact: false }).first();
  // the editors are CodeMirror: its content element takes fill() and shows the text
  const code = (surfaceId: string) => panel(surfaceId).locator(".cm-content").first();
  /** Opens a menu of the bar, then its submenus, and runs the last entry named. */
  const menu = async (bar: string, ...items: string[]) => {
    await page
      .getByRole("menubar", { name: "Menu bar" })
      .getByRole("menuitem", { name: bar })
      .click();
    // a submenu by its whole name: "New" is also the start of "New Explorer"; an entry's has its key
    for (const [i, name] of items.entries())
      await page.getByRole("menuitem", { name, exact: i < items.length - 1 }).click();
  };
  const dialog = page.getByRole("dialog");
  const shot = async (name: string) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${root}data/files-${name}.png` });
    console.log(`   data/files-${name}.png`);
  };
  const call = (command: string, args: Json) =>
    page.evaluate(([c, a, r]) => (window as Json).pm.call("runtime", r, "run", c, a), [
      command,
      args,
      RT,
    ] as const);

  // these steps are of the Markdown as text; the rich text is step 14's
  const markdownEditor = (value: string | null) =>
    call("system.workbench/set-setting", { key: "system.files/markdown-editor", value });
  await markdownEditor("org.statewalker.markdown/editor");
  await row("welcome.md").click();
  const WELCOME = "editor:resource://notes/welcome.md";
  await agent.until(() => agent.model(WELCOME)?.text);
  await tab("welcome.md").waitFor();
  console.log("   the page opened welcome.md (a DockView tab); the agent sees:", agent.surfaces());
  await code(WELCOME).fill("# Clicked\n\n## Saved from the page\n");
  await agent.until(() => agent.model(WELCOME).text.startsWith("# Clicked"));
  await page.locator("[data-toolbox]").getByRole("button", { name: "Save", exact: true }).click();
  await panel(WELCOME).getByText("Saved welcome.md").waitFor();
  await agent.until(() => agent.model(WELCOME).status.startsWith("Saved"));
  console.log("   typed and saved in the page; the agent sees:", agent.model(WELCOME).status);
  // the Outline came forward with the file: it lists the headings, and goes to one
  const outline = page.getByRole("tree", { name: "Outline" });
  await outline.getByText("Saved from the page").click();
  await panel(WELCOME).locator(".cm-activeLine", { hasText: "## Saved from the page" }).waitFor();
  await closeAside("Outline");
  console.log("   the Outline came forward with the file, and goes to a heading");
  // while typing in the editor: Ctrl+O finds a file, Ctrl+P a command, by the keyboard alone
  await code(WELCOME).click();
  await page.keyboard.press("Control+o");
  await page.getByPlaceholder("Find a file").waitFor();
  const first = page.getByRole("option").first();
  await first.waitFor();
  if (!(await first.textContent())?.includes("welcome.md"))
    throw new Error(`the file last opened is not first: ${await first.textContent()}`);
  await page.keyboard.type("sample");
  await page.keyboard.press("Enter");
  await tab("sample.json").waitFor();
  await code("editor:resource://notes/data/sample.json").click();
  await page.keyboard.press("Control+p");
  await page.getByPlaceholder("Find a command").fill("propert");
  await page.keyboard.press("Enter");
  await tab("Properties").waitFor();
  await closeAside("Properties");
  await tab("sample.json").getByRole("button", { name: "Close" }).click();
  await tab("welcome.md").click();
  console.log("   Ctrl+O opens a file and Ctrl+P runs a command, from the editor");
  await agent.write(WELCOME, "/text", "# From the agent\n");
  await page.waitForFunction(
    (id) =>
      document
        .querySelector<HTMLElement>(`[data-panel="${id}"] .cm-content`)
        ?.textContent.trim() === "# From the agent",
    WELCOME,
  );
  console.log("   the agent typed; the page's editor shows it");

  // Typing not yet saved, and the same file written from elsewhere (statewalker-root#906): the
  // typing stays, autosave stops, and the editor offers Keep mine and Take theirs.
  const WELCOME_URI = "resource://notes/welcome.md";
  const shows = (text: string) =>
    page.waitForFunction(
      ([id, t]) =>
        document
          .querySelector<HTMLElement>(`[data-panel="${id}"] .cm-content`)
          ?.innerText.trim() === t,
      [WELCOME, text.trim()] as const,
    );
  const onDisk = async () => (await call("system.files/read", { uri: WELCOME_URI })).text;
  const conflictWith = async (mine: string, theirs: string) => {
    await code(WELCOME).fill(mine);
    // the typing reached the runtime, not yet saved (autosave waits for a pause of 500 ms)
    await agent.until(() => agent.model(WELCOME).text === mine);
    await call("system.files/write", { uri: WELCOME_URI, text: theirs });
    await panel(WELCOME).getByRole("button", { name: "Take theirs" }).waitFor();
  };
  await conflictWith("# Mine\n", "# Theirs\n");
  await page.waitForTimeout(1500); // longer than autosave's pause: it saved nothing
  await shows("# Mine");
  if ((await onDisk()) !== "# Theirs\n") throw new Error("autosave wrote over theirs");
  await shot("conflict");
  console.log("   typing kept over a write from elsewhere; autosave stopped; the conflict shown");
  await panel(WELCOME).getByRole("button", { name: "Take theirs" }).click();
  await shows("# Theirs");
  await panel(WELCOME).getByRole("button", { name: "Take theirs" }).waitFor({ state: "detached" });
  if ((await onDisk()) !== "# Theirs\n") throw new Error("Take theirs: not theirs on disk");
  console.log("   Take theirs: the editor shows their text, the conflict is gone");
  await conflictWith("# Mine again\n", "# Theirs again\n");
  await panel(WELCOME).getByRole("button", { name: "Keep mine" }).click();
  await panel(WELCOME).getByRole("button", { name: "Keep mine" }).waitFor({ state: "detached" });
  for (let i = 0; (await onDisk()) !== "# Mine again\n"; i++) {
    if (i > 50) throw new Error("Keep mine: the typing was not saved");
    await page.waitForTimeout(100);
  }
  await shows("# Mine again");
  console.log("   Keep mine: the typing saved over theirs, the conflict is gone");

  await tree.locator('[data-uri="resource://notes"]').click(); // the project's root: new entries go there
  await menu("File", "New", "New File…");
  await dialog.getByLabel("Name").fill("ideas.md");
  await dialog.getByRole("button", { name: /^(Create|Rename)$/ }).click();
  await row("ideas.md").waitFor();
  await tab("ideas.md").waitFor();
  console.log("   File > New > New File…, answered in the dialog: ideas.md listed and opened");
  await row("ideas.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await dialog.getByLabel("Name").fill("plans.md");
  await page.keyboard.press("Enter");
  await row("plans.md").waitFor();
  await tab("plans.md").waitFor();
  console.log("   context menu > Rename…: plans.md, its tab followed");
  await row("plans.md").click();
  await page.locator("body").press("Delete");
  await dialog.getByText("Delete plans.md?").waitFor();
  await dialog.getByRole("button", { name: "Delete for Good", exact: true }).waitFor();
  await shot("3-delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await row("plans.md").waitFor({ state: "detached" });
  const trashed = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Moved to the trash: plans.md" });
  await trashed.getByRole("button", { name: "Undo" }).click();
  await row("plans.md").click();
  console.log("   the Delete key asked and moved it to the trash, and Undo brought it back");
  await page.locator("body").press("Shift+Delete");
  await dialog.getByText("Delete plans.md?").waitFor();
  // the agent sees the same dialog, and could answer it
  await agent.until(() => agent.model(dialogsView("carol"))?.dialog?.title === "Delete plans.md?");
  await shot("0-delete-dialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await row("plans.md").waitFor({ state: "detached" });
  await tab("plans.md").waitFor({ state: "detached" });
  console.log("   Shift+Delete asked (the agent saw the dialog too); deleted, its tab closed");
  await row("welcome.md").click();
  await page.locator("body").press("Control+c");
  const copied = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Copied welcome.md" })
    .first();
  await copied.waitFor();
  console.log("   Ctrl+C: a notification");
  // what a person reads on top while a dialog is open; nothing outside it takes the pointer then
  await page.locator("body").press("Shift+Delete");
  await dialog.getByText("Delete welcome.md?").waitFor();
  // this notification, which is in front: an older one still shown stands behind it
  const isAbove = () =>
    copied.evaluate((toast) => {
      const all = document.createElement("style");
      all.textContent = "* { pointer-events: auto !important }";
      document.head.append(all);
      const { left, top, width, height } = toast.getBoundingClientRect();
      const there = document.elementFromPoint(left + width / 2, top + height / 2);
      all.remove();
      return toast.contains(there);
    });
  // it moves to its place as others come and go
  for (let tries = 0; !(await isAbove()); tries++) {
    if (tries === 20) throw new Error("an open dialog covers the notification");
    await page.waitForTimeout(100);
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  console.log("   the notification stays above an open dialog");
  await page.screenshot({ path: `${root}data/browser.png` });
  // a floating window's edge reaches out of the dock, as the dock itself does by a fraction of a
  // pixel at a fractional scale: a page that scrolled for it got a scrollbar, which resized the
  // dock, which took the scrollbar away, without end
  await page.locator("body").press("F1");
  await page.locator(".dv-resize-container").waitFor();
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.waitForTimeout(400);
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  if (tall > 600) throw new Error(`The page scrolls: ${tall}px high in a window of 600px`);
  await closeAside("Help");
  await page.locator(".dv-resize-container").waitFor({ state: "detached" });
  console.log("   Help floating in a low window: the page has no scrollbar");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole("button", { name: "Explorer", exact: true }).click();
  await row("welcome.md").waitFor();
  await page.screenshot({ path: `${root}data/browser-phone.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log("   phone width: no docking, the explorer in a drawer (data/browser-phone.png)");

  console.log(
    "\n17. A PDF opens in the PDF fragment's viewer (EmbedPDF, loaded by its client half)",
  );
  await call("system.files/write", {
    uri: "resource://notes/paper.pdf",
    text: minimalPdf("Hello from a PDF"),
  });
  await row("paper.pdf").click();
  const sheet = panel("editor:resource://notes/paper.pdf").locator('[data-page="1"]');
  await sheet.locator("img").first().waitFor({ timeout: 30000 });
  await page.getByRole("textbox", { name: "Page" }).waitFor(); // its controls, in the toolbox
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await page.getByRole("textbox", { name: "Find" }).fill("hello");
  await page.getByText("1 / 1", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  if (await page.locator('[data-panel^="outline"]').isVisible())
    throw new Error("The Outline came back after it was closed");
  console.log("   the page is drawn, and its text found");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${root}data/browser-pdf.png` });
  await tab("paper.pdf").getByRole("button", { name: "Close", exact: true }).click(); // close it
  // its outline marks the bookmark gone to, and follows the page's number
  const parts = ["Part 1", "Part 2", "Part 3", "Part 4"];
  await call("system.files/write", {
    uri: "resource://notes/parts.pdf",
    text: bookmarkedPdf(parts),
  });
  await row("parts.pdf").click();
  await panel("editor:resource://notes/parts.pdf")
    .locator('[data-page="1"] img')
    .first()
    .waitFor({ timeout: 30000 });
  await menu("View", "Outline");
  const outlined = page.locator('[data-panel^="outline"]');
  const read = (name: string) =>
    outlined.locator('[role=treeitem][aria-selected="true"]', { hasText: name });
  await outlined.getByRole("treeitem", { name: "Part 4" }).click();
  await read("Part 4").waitFor();
  const at = page.getByRole("textbox", { name: "Page" });
  await at.fill("2");
  await at.press("Enter");
  await read("Part 2").waitFor();
  // a zoom at the same moment keeps the page gone to, not the one before
  await at.fill("3");
  await at.evaluate((field) => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    document.querySelector<HTMLElement>('button[aria-label="Zoom in"]')?.click();
  });
  await read("Part 3").waitFor();
  // its pages are thumbnails under the bookmarks, and one goes there
  const thumbnail = outlined.locator("[data-outline-pages] button");
  await thumbnail.first().locator("canvas, img").waitFor();
  await thumbnail.nth(3).click();
  await read("Part 4").waitFor();
  console.log(
    "   its outline marks the page read, gone to by a bookmark, its number or a thumbnail",
  );
  // its side folded by the header's button, it stays away with the next file
  const rightSide = page.getByRole("button", { name: "Right Side", exact: true });
  await rightSide.click();
  await row("paper.pdf").click();
  await panel("editor:resource://notes/paper.pdf").locator('[data-page="1"]').waitFor();
  await page.waitForTimeout(1500);
  if (await outlined.isVisible()) throw new Error("The Outline unfolded the side put away");
  await tab("paper.pdf").getByRole("button", { name: "Close", exact: true }).click();
  await rightSide.click();
  await outlined.waitFor();
  console.log("   its side folded, it stays away");
  await closeAside("Outline");
  await tab("parts.pdf").getByRole("button", { name: "Close", exact: true }).click();

  console.log("\n18. The files app in several states (data/files-*.png)");
  await call("system.files/write", {
    uri: "resource://notes/docs/plan.md",
    text: "# Plan\n\n## Explorer\n\n## Editors\n\n### Markdown\n",
  });
  await call("system.files/write", {
    uri: "resource://notes/docs/specs/api.md",
    text: "# API\n\n## Views\n\n## Commands\n",
  });
  await call("system.files/write", {
    uri: "resource://notes/docs/todo.txt",
    text: "tree, selection, rename, move, copy, delete",
  });
  await call("system.files/write", {
    uri: "resource://notes/images/gradient.png",
    base64: makePng(240, 160).toString("base64"),
  });
  // Each expansion inserts rows: wait for them before the next click, or it lands on a row that moved.
  await row("docs").click();
  await row("specs").waitFor();
  await row("specs").click();
  await row("api.md").waitFor();
  await row("plan.md").click();
  await code("editor:resource://notes/docs/plan.md").waitFor();
  await shot("1-tree-and-markdown");
  await row("docs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in File Panel" }).waitFor();
  await shot("2-context-menu");
  await page.keyboard.press("Escape");
  await menu("File", "New", "New Folder…");
  await dialog.getByLabel("Name").fill("drafts");
  await shot("3-dialog");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await row("images").click();
  await row("gradient.png").waitFor();
  await row("gradient.png").click();
  await panel("editor:resource://notes/images/gradient.png").locator("img").waitFor();
  await menu("View", "File Properties");
  await panel("properties").getByText("Type: image/png").waitFor();
  await shot("4-image-and-properties");
  await row("docs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in File Panel" }).click();
  const filePanel = panel("panel-1");
  await filePanel.getByRole("row", { name: /plan\.md/ }).waitFor();
  await filePanel.getByRole("row", { name: /plan\.md/ }).click();
  await filePanel.getByRole("row", { name: /todo\.txt/ }).click({ modifiers: ["Control"] });
  await filePanel.getByText("2 of 3 selected").waitFor();
  await shot("5-file-panel");
  // The settings dialog: groups, a search, the User scope; a setting set there and reset.
  await menu("File", "Settings");
  const settings = page.getByRole("dialog", { name: "Settings" });
  const group = (name: string) => settings.getByRole("button", { name, exact: true });
  await group("Files").click();
  await settings.getByText("Confirm delete").waitFor();
  await shot("6-settings");
  await settings.getByLabel("Search settings").fill("theme");
  // the markdown preview's theme and the workbench's
  await settings.getByText("2 found").waitFor();
  await settings.getByRole("heading", { name: "Editor › Markdown" }).waitFor();
  await settings.getByRole("heading", { name: "Appearance" }).waitFor();
  if (await settings.getByRole("heading", { name: "Files › Explorer" }).count())
    throw new Error("the search kept a group without matches");
  await shot("6-settings-search");
  await settings.getByLabel("Search settings").fill("");
  await group("Explorer").click();
  await settings.getByRole("tab", { name: "For me" }).click();
  const hidden = settings.locator('[data-setting="system.explorer/show-hidden"]');
  await hidden.getByRole("switch").click();
  await hidden.and(page.locator("[data-modified]")).waitFor();
  await shot("6-settings-user");
  await hidden.getByRole("button", { name: "Reset Show hidden files" }).click();
  await hidden.and(page.locator(":not([data-modified])")).waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
  // The display language from View > Appearance > Display Language…: the menus, the dialogs, the page's own
  // texts and the settings follow at once. It is the user's setting (the profile), so a reload
  // keeps it; dark mode the same way. Both reset at the end, for the steps after.
  await menu("View", "Appearance", "Display Language…");
  await dialog.getByRole("button", { name: "Français" }).click();
  const bar = page.getByRole("menubar", { name: "Barre de menus" });
  await bar.getByRole("menuitem", { name: "Fichier" }).click();
  await page.getByRole("menuitem", { name: "Nouveau", exact: true }).click();
  await page.getByRole("menuitem", { name: "Nouveau fichier…" }).waitFor();
  await shot("6-french-menu");
  // the French sidecar's asset, served beside the page as an SVG
  const badge = await page.evaluate(() =>
    fetch("build/fragments/system.workbench.l10n/assets/fr/language.svg").then(
      async (r) => `${r.headers.get("content-type")} ${(await r.text()).includes(">FR<")}`,
    ),
  );
  if (badge !== "image/svg+xml true") throw new Error(`the French badge: ${badge}`);
  await page.keyboard.press("Escape");
  await bar.getByRole("menuitem", { name: "Affichage" }).click();
  await page.getByRole("menuitem", { name: "Apparence" }).click();
  await page.getByRole("menuitem", { name: "Langue d'affichage…" }).waitFor();
  await shot("6-french-view-menu"); // the language item's badge: the French sidecar's asset
  await page.keyboard.press("Escape");
  await bar.getByRole("menuitem", { name: "Fichier" }).click();
  await page.getByRole("menuitem", { name: "Paramètres" }).click();
  const parametres = page.getByRole("dialog", { name: "Paramètres" });
  await parametres.getByRole("button", { name: "Apparence" }).click();
  await parametres.getByRole("tab", { name: "Pour moi" }).click();
  await parametres.locator('[data-setting="system.l10n/locale"][data-modified]').waitFor();
  await shot("6-french-settings");
  await page.keyboard.press("Escape");
  await parametres.waitFor({ state: "detached" });
  await page.reload();
  await bar.getByRole("menuitem", { name: "Affichage" }).click();
  if ((await page.evaluate(() => document.documentElement.lang)) !== "fr")
    throw new Error("the reloaded page lost the language");
  await page.getByRole("menuitem", { name: "Apparence" }).click();
  await page.getByRole("menuitem", { name: "Basculer le mode sombre" }).click();
  await page.locator("html.dark").waitFor({ state: "attached" });
  await page.reload();
  await page.locator("html.dark").waitFor({ state: "attached" });
  await bar.waitFor();
  await shot("6-french-dark");
  for (const key of ["system.l10n/locale", "system.workbench/theme"])
    await call("system.workbench/set-setting", { key, value: null, scope: "user" });
  await page.getByRole("menubar", { name: "Menu bar" }).waitFor();
  await page.locator("html:not(.dark)").waitFor({ state: "attached" });
  // A right-to-left language, the workbench's Arabic fixture (statewalker/statewalker-root#911):
  // the page turns to dir="rtl" at once, without a reload, and back to dir="ltr" with English.
  if ((await page.evaluate(() => document.documentElement.dir)) !== "ltr")
    throw new Error("the English page is not left-to-right");
  await menu("View", "Appearance", "Display Language…");
  await dialog.getByRole("button", { name: "العربية" }).click();
  await page.getByRole("menubar", { name: "شريط القوائم" }).waitFor();
  await page.locator('html[lang="ar"][dir="rtl"]').waitFor({ state: "attached" });
  // the zones mirrored, DockView left-to-right, the panels' contents right-to-left (#913)
  const explorerAt = async () => {
    const box = await tree.boundingBox();
    const width = page.viewportSize()?.width ?? 0;
    return box ? (box.x + box.width / 2 > width / 2 ? "right" : "left") : "none";
  };
  const explorerReads = (direction: string) =>
    page.waitForFunction((wanted) => {
      const panel = document.querySelector('[data-panel="explorer"]');
      return !!panel && getComputedStyle(panel).direction === wanted;
    }, direction);
  const strips = await page.evaluate(() =>
    [...document.querySelectorAll(".dv-tabs-container")].map((e) => getComputedStyle(e).direction),
  );
  if (!strips.length || strips.some((d) => d !== "ltr"))
    throw new Error(`DockView's tab strips are not left-to-right: ${strips}`);
  await explorerReads("rtl");
  if ((await explorerAt()) !== "right") throw new Error("the explorer is not at the start (right)");
  await call("system.workbench/set-setting", {
    key: "system.l10n/locale",
    value: null,
    scope: "user",
  });
  await page.getByRole("menubar", { name: "Menu bar" }).waitFor();
  await page.locator('html[lang="en"][dir="ltr"]').waitFor({ state: "attached" });
  await explorerReads("ltr");
  if ((await explorerAt()) !== "left") throw new Error("the explorer is not back on the left");
  await shot("6-english-ltr");
  console.log(
    "   Arabic turns the page right-to-left, the explorer to the right; English back, without a reload",
  );
  const s3 = await s3Target("page");
  if (s3) {
    // the button above the tree: a bucket at its top
    await page
      .getByRole("toolbar", { name: "Explorer" })
      .getByRole("button", { name: "Mount storage here" })
      .click();
    await page.getByRole("menuitem", { name: "S3 Bucket" }).click();
    await dialog.getByLabel("Name", { exact: true }).fill("Team bucket");
    await dialog.getByLabel("Endpoint").fill(s3.endpoint);
    await dialog.getByLabel("Bucket", { exact: true }).fill(s3.bucket);
    await dialog.getByLabel("Folder in the bucket (optional)").fill(s3.prefix);
    await dialog.getByLabel("Access key ID").fill(s3.accessKeyId);
    await dialog.getByLabel("Secret access key").fill(s3.secretAccessKey);
    await shot("7-add-s3");
    await dialog.getByRole("button", { name: "Mount", exact: true }).click();
    // the key goes to carol's vault: she has none yet, so the page asks for its password
    const vault = page.getByRole("dialog", { name: "Create Your Vault" });
    await vault.getByLabel("Vault password").fill("carol's password");
    await vault.getByLabel("The same password again").fill("carol's password");
    await shot("7-vault");
    await vault.getByRole("button", { name: "Create" }).click();
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Team bucket is mounted at /team-bucket" })
      .waitFor();
    await call("system.files/copy-to", {
      from: ["resource://notes/docs"],
      to: "resource://team-bucket",
    });
    await tree.locator('[data-uri="resource://team-bucket/docs"]').waitFor();
    await menu("File", "Settings");
    await page.getByRole("dialog").getByRole("button", { name: "S3 Storages" }).click();
    await panel("storages").getByText("Mounted").waitFor();
    await shot("8-s3-mounted");
    if ((await s3.object(`${s3.prefix}/docs/plan.md`))?.startsWith("# Plan") !== true)
      throw new Error("the bucket has no docs/plan.md");
    console.log(
      "   an S3 bucket added from its dialog, docs/ copied into it (checked in the bucket)",
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Explorer", exact: true }).click();
  await shot("9-phone-tree");
  await row("api.md").click();
  await code("editor:resource://notes/docs/specs/api.md").waitFor();
  await shot("10-phone-editor");
  await page.setViewportSize({ width: 1280, height: 800 });
  await menu("View", "Appearance", "Toggle Dark Mode");
  await shot("11-dark");
  await menu("View", "Appearance", "Toggle Dark Mode");
  await page.locator("html:not(.dark)").waitFor({ state: "attached" });

  console.log("\n19. Icons, a big folder, several explorers, the editors, mount points");
  // 2000 files: the tree draws the rows on the screen and asks the runtime for a window of them
  await page.evaluate(async (r) => {
    const pm = (window as Json).pm;
    for (let i = 0; i < 2000; i += 100)
      await Promise.all(
        Array.from({ length: 100 }, (_, k) =>
          pm.call("runtime", r, "run", "system.files/write", {
            uri: `resource://notes/big/file-${String(i + k).padStart(4, "0")}.txt`,
            text: `${i + k}`,
          }),
        ),
      );
  }, RT);
  await row("big").click();
  await row("file-0000.txt").waitFor();
  const drawn = await tree.getByRole("treeitem").count();
  // the tree scrolls with its view: the nearest scrolling parent
  const scrollTree = (to: "top" | "end") =>
    tree.evaluate((el, end) => {
      let p = el as HTMLElement | null;
      while (p && !(p.scrollHeight > p.clientHeight && getComputedStyle(p).overflowY !== "visible"))
        p = p.parentElement;
      if (p) p.scrollTop = end ? p.scrollHeight : 0;
    }, to === "end");
  await scrollTree("end");
  await row("file-1999.txt").waitFor();
  console.log(`   2000 files: ${drawn} rows drawn; scrolled to the end, file-1999.txt shown`);
  await shot("12-big-folder");
  await scrollTree("top");
  await row("big").click();
  await row("docs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in New Explorer" }).click();
  const second = panel("explorer-1");
  await second.getByRole("treeitem", { name: "plan.md" }).waitFor();
  await tab("Explorer: docs").waitFor();
  console.log("   a second explorer, on docs/");
  await shot("13-two-explorers");
  // the Markdown editor's choice, a setting, taken back: rich text for the files opened from now on
  await markdownEditor(null);
  await call("system.files/write", {
    uri: "resource://notes/docs/rich.md",
    text: "# Rich text\n\nA paragraph with **bold** and a [link](plan.md).\n\n- one\n- two\n",
  });
  await second.getByRole("treeitem", { name: "rich.md" }).click();
  const rich = panel("editor:resource://notes/docs/rich.md");
  await rich.locator("[contenteditable]").getByText("Rich text").waitFor();
  console.log("   the rich-text editor for rich.md, what Markdown files open in");
  await shot("14-rich-text");
  await markdownEditor("org.statewalker.markdown/editor");
  // back to the first explorer: a side shows one view, the one of its icon
  const icon = (title: string) =>
    page.locator("[data-rail]").and(page.getByRole("button", { name: title, exact: true }));
  await icon("Explorer").click();
  // a storage kept by this page (its OPFS), whatever the host; listed in Settings > Mounts
  // mounted inside a folder, with the button on its row
  await row("docs").hover();
  await row("docs").getByRole("button", { name: "Mount storage here" }).click();
  await page.getByRole("menuitem", { name: "In Memory" }).waitFor();
  await shot("15-mount-menu");
  await page.getByRole("menuitem", { name: "Browser Storage" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Browser");
  await shot("15-mount-form");
  await dialog.getByRole("button", { name: "Mount", exact: true }).click();
  const mounted = "resource://notes/docs/browser";
  await tree.locator(`[data-uri="${mounted}"]`).waitFor();
  await call("system.files/write", { uri: `${mounted}/hello.md`, text: "# Hello\n" });
  await call("system.explorer/reveal", { uri: `${mounted}/hello.md` });
  await tree.locator(`[data-uri="${mounted}/hello.md"]`).waitFor();
  console.log("   Browser Storage mounted in docs/; a file written there through the page");
  await tree.locator(`[data-uri="${mounted}"]`).hover();
  await tree.locator(`[data-uri="${mounted}"]`).getByRole("button", { name: "Reconnect" }).click();
  await page.locator("[data-sonner-toast]").filter({ hasText: "Browser is connected" }).waitFor();
  await menu("File", "Settings");
  await group("Mounts").click();
  await settings.getByText("/notes/docs/browser · browser:").waitFor();
  await shot("15-mounts");
  await settings.getByRole("button", { name: "Configure… Browser" }).click();
  const form = page.getByRole("dialog", { name: "Configure Browser" });
  await form.getByLabel("Path").fill("/browser");
  await form.getByRole("button", { name: "Save" }).click();
  await tree.locator('[data-uri="resource://browser"]').waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });

  console.log("\n20. The toolbar's icons, Open With, an open file's tab, upload and download");
  // every toolbar icon is drawn: an asset icon is a mask whose file loads
  const tools = page.getByRole("toolbar", { name: "Explorer" });
  const masks = await tools.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("[style*=mask]")].map(
      (m) => m.style.mask.match(/url\("?([^")]+)/)?.[1] ?? "",
    ),
  );
  const loaded = await page.evaluate(
    (urls) => Promise.all(urls.map(async (u) => (await fetch(u)).headers.get("content-type"))),
    masks,
  );
  if (masks.length !== 3 || loaded.some((type) => type !== "image/svg+xml"))
    throw new Error(`toolbar icons: ${JSON.stringify({ masks, loaded })}`);
  console.log(`   the toolbar's ${masks.length} asset icons load`);
  // a file whose editor is open, clicked again: its tab comes to the front
  await row("welcome.md").click();
  await icon("Explorer: docs").click();
  await second.getByRole("treeitem", { name: "rich.md" }).click();
  await icon("Explorer").click();
  await tab("rich.md").and(page.locator(".dv-active-tab")).waitFor();
  await row("welcome.md").click();
  await tab("welcome.md").and(page.locator(".dv-active-tab")).waitFor();
  console.log("   clicking an open file again shows its tab");
  // Open With: the editors by name, as a list
  await row("welcome.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open With…" }).click();
  const openWith = page.getByRole("dialog", { name: "Open welcome.md with…" });
  await openWith.getByRole("button", { name: "Rich Text" }).waitFor();
  await shot("16-open-with");
  await openWith.getByRole("button", { name: "Rich Text" }).click();
  await panel("editor:resource://notes/welcome.md#org.statewalker.portable-text/editor")
    .locator("[contenteditable]")
    .first()
    .waitFor();
  console.log("   Open With… lists the editors by name; welcome.md opened in Rich Text");
  // upload from the toolbar's "…" menu (into the selection's folder) and from a folder's context menu
  const more = async (name: string) => {
    await tools.getByRole("button", { name: "More options" }).click({ timeout: 10_000 });
    await page.getByRole("menuitem", { name }).click({ timeout: 10_000 });
  };
  const upload = async (click: () => Promise<void>, name: string) => {
    const chooser = page.waitForEvent("filechooser", { timeout: 20_000 });
    chooser.catch(() => {}); // a failed click reports first
    await click();
    await (await chooser).setFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(`uploaded ${name}`),
    });
  };
  await upload(() => more("Upload Files…"), "up.txt");
  await row("up.txt").waitFor();
  await upload(async () => {
    await row("docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Upload Files…" }).click();
  }, "into-docs.txt");
  await tree.locator('[data-uri="resource://notes/docs/into-docs.txt"]').waitFor();
  if (
    (await call("system.files/read", { uri: "resource://notes/docs/into-docs.txt" })).text !==
    "uploaded into-docs.txt"
  )
    throw new Error("the uploaded file's text");
  console.log("   uploaded from the toolbar's … menu (up.txt) and a folder's context menu (docs/)");
  await row("up.txt").click();
  const download = page.waitForEvent("download");
  await more("Download");
  const saved = await download;
  if (saved.suggestedFilename() !== "up.txt") throw new Error(saved.suggestedFilename());
  const { readFileSync } = await import("node:fs");
  if (readFileSync(await saved.path(), "utf8") !== "uploaded up.txt")
    throw new Error("the downloaded bytes");
  console.log("   Download saved up.txt");
  await shot("17-toolbar");

  console.log("\n21. Editors save by themselves; Properties shows a file and comes to the front");
  await row("up.txt").click();
  const UP = "editor:resource://notes/up.txt";
  await code(UP).fill("typed, never saved by hand\n");
  await page.waitForFunction(
    async ([r]) =>
      (
        await (window as Json).pm.call("runtime", r, "run", "system.files/read", {
          uri: "resource://notes/up.txt",
        })
      ).text === "typed, never saved by hand\n",
    [RT],
    { polling: 200, timeout: 10000 },
  );
  console.log("   typed in up.txt: written to the file with no Save");
  // on a phone one view shows at a time: Properties must replace the explorer on screen
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole("button", { name: "Explorer", exact: true }).click();
  await row("welcome.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "File Properties", exact: true }).click();
  const about = page.locator("[data-file-info]");
  await about.getByText("resource://notes/welcome.md").waitFor();
  await shot("18-file-info-phone");
  await page.keyboard.press("Escape");
  await about.waitFor({ state: "detached" });
  // File Properties is of the file being worked on
  await row("welcome.md").click();
  await page.locator('[data-panel="editor:resource://notes/welcome.md"]').waitFor();
  // the menus are behind one button there
  await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "File Properties" }).click();
  await panel("properties").getByText("Location: resource://notes/welcome.md").waitFor();
  await shot("18-properties-phone");
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log(
    "   context menu > File Properties over the files; View > File Properties: its panel, in front",
  );

  console.log(
    "\n22. The explorer by keys, F2 in place, the row's … menu, list mode and the breadcrumb",
  );
  const cursorRow = () => tree.locator('[role="treeitem"][aria-current="true"]');
  const pickedRows = () => tree.locator('[role="treeitem"][aria-selected="true"]');
  await row("welcome.md").click();
  await tree.getByRole("tree").focus();
  await page.keyboard.press("ArrowUp");
  await cursorRow().and(page.locator('[data-uri="resource://notes/up.txt"]')).waitFor();
  await page.keyboard.press("Shift+ArrowDown");
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-panel="explorer"] [role="treeitem"][aria-selected="true"]')
        .length === 2,
  );
  console.log("   Up moves the cursor, Shift+Down selects two:", await pickedRows().count());
  await page.keyboard.press("ArrowUp"); // up.txt alone
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-panel="explorer"] [role="treeitem"][aria-selected="true"]')
        .length === 1,
  );
  await cursorRow().and(page.locator('[data-uri="resource://notes/up.txt"]')).waitFor();
  await page.keyboard.press("F2");
  const renaming = tree.getByRole("textbox", { name: "up.txt" });
  await renaming.fill("renamed.txt");
  await renaming.press("Enter");
  await row("renamed.txt").waitFor();
  if (
    (await call("system.files/read", { uri: "resource://notes/renamed.txt" })).text !==
    "typed, never saved by hand\n"
  )
    throw new Error("the renamed file's text");
  console.log("   F2 renamed up.txt in place: renamed.txt");
  await row("renamed.txt").hover();
  await row("renamed.txt").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Copy Path" }).waitFor();
  await shot("19-row-menu");
  await page.keyboard.press("Escape");
  console.log("   the row's … button opens its context menu");
  // the list: one folder at a time, `..` first; the breadcrumb's dropdown goes to a sibling
  await row("docs").click();
  await more("List");
  await tree.locator('[role="tree"][data-mode="list"]').waitFor();
  await row("..").waitFor();
  await row("plan.md").waitFor();
  await tree.getByRole("button", { name: "docs ▾" }).click();
  await page.getByRole("menuitem", { name: "images" }).click();
  await row("gradient.png").waitFor();
  await tree.getByRole("navigation").getByRole("button", { name: "images", exact: true }).waitFor();
  await shot("20-list-mode");
  await page.keyboard.press("Escape");
  await tree.getByRole("tree").focus();
  await page.keyboard.press("Backspace"); // up: notes
  await row("welcome.md").waitFor();
  console.log("   list mode: docs, then images from the breadcrumb, Backspace back up");
  await more("Tree");
  await tree.locator('[role="tree"][data-mode="tree"]').waitFor();
  // sorted by the last change, then by name again
  const names = () => tree.locator('[data-kind="file"]').allInnerTexts();
  const byName = (await names()).join();
  const sortBy = async (name: string) => {
    await more("Sort");
    await page.getByRole("menuitem", { name }).click();
  };
  await sortBy("File name (Z to A)");
  await row("welcome.md").waitFor();
  for (let i = 0; i < 50 && (await names()).join() === byName; i++) await page.waitForTimeout(100);
  if ((await names()).join() === byName) throw new Error("sorting changed nothing");
  await sortBy("File name (A to Z)");
  for (let i = 0; i < 50 && (await names()).join() !== byName; i++) await page.waitForTimeout(100);
  if ((await names()).join() !== byName) throw new Error("sorting by name again");
  console.log("   sorted by name, backwards and forwards again");
  // following: the editor in front is the row selected
  await more("Follow the open file");
  await tab("plan.md").click();
  await cursorRow().and(page.locator('[data-uri="resource://notes/docs/plan.md"]')).waitFor();
  await tab("welcome.md").first().click();
  await cursorRow().and(page.locator('[data-uri="resource://notes/welcome.md"]')).waitFor();
  await more("Follow the open file");
  console.log("   follows the open file");
  // File Properties follows the tab in front
  await tab("plan.md").click();
  await panel("properties").getByText("Location: resource://notes/docs/plan.md").waitFor();
  await row("images").click(); // a folder: nothing opens, the explorer is in front
  await panel("properties").getByText("Location: resource://notes/images").waitFor();
  console.log("   File Properties follows the editor in front, then the explorer's selection");
  await viewStateChecks(connect, page, RT);
  console.log("\n24. Files dragged between storages, and from the computer (#580)");
  await dragChecks(page, open);

  console.log("\n25. Two file panes: a file opened from one shows in the other (#793)");
  await panesChecks(page, open);

  console.log(
    "\n26. A folder under git: its state in the files, the editor and the Git panel (#806)",
  );
  await gitChecks(page, open);
  console.log("\n27. Three folders compared");
  await compareChecks(page, open);

  console.log("\n23. On phones: iPhone 14 portrait and landscape, Pixel 7, with touch (#635)");
  await phoneChecks(browser, origin, `${root}data/`);
  await filesAppDataChecks(browser);
  console.log(
    "   screenshots: data/browser.png, data/browser-phone.png, data/browser-pdf.png\n\nOK: the page works",
  );
}

/** An editor is where it was left (statewalker-platform#746): its scroll and its cursor, after
 * another tab, at phone width, on the page loaded again and on a second page of the same member. */
async function viewStateChecks(connect: HostRun["connect"], page: Json, runtime: string) {
  console.log("\n22. A view is where it was left, wherever it is drawn again (#746)");
  const LONG = "resource://notes/long.txt";
  const run = (on: Json, id: string, args: object) =>
    on.evaluate(
      ([r, id, args]: [string, string, object]) =>
        (window as Json).pm.call("runtime", r, "run", id, args),
      [runtime, id, args],
    );
  const text = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");
  await run(page, "system.files/write", { uri: LONG, text });
  const editor = (on: Json) => on.locator(`[data-panel="editor:${LONG}"]`);
  const open = async (on: Json) => {
    await run(on, "system.files/open", { uri: LONG });
    await editor(on).locator(".cm-line").first().waitFor();
  };
  /** The first line in sight, once it is `line` or its neighbour. */
  const at = (on: Json, line: number, where: string) =>
    on
      .waitForFunction(
        ([panel, line]: [string, number]) => {
          const scroller = document.querySelector(`[data-panel="${panel}"] .cm-scroller`);
          if (!scroller?.clientHeight) return false;
          const { top } = scroller.getBoundingClientRect();
          const seen = [...scroller.querySelectorAll(".cm-line")].find(
            (l) => l.getBoundingClientRect().bottom > top + 4,
          );
          return Math.abs(Number(seen?.textContent?.split(" ")[1]) - line) <= 1;
        },
        [`editor:${LONG}`, line],
        { timeout: 10_000 },
      )
      .catch(() => {
        throw new Error(`${where}: the editor is not at line ${line}`);
      });
  await open(page);
  await editor(page).locator(".cm-line", { hasText: "line 7" }).first().click();
  const line = await editor(page)
    .locator(".cm-scroller")
    .evaluate((scroller: HTMLElement) => {
      const { height } = (scroller.querySelector(".cm-line") as Element).getBoundingClientRect();
      scroller.scrollTop = height * 150;
      return 151;
    });
  await at(page, line, "scrolled");
  await run(page, "system.files/open", { uri: "resource://notes/welcome.md" });
  await editor(page).waitFor({ state: "hidden" });
  await page.locator(".dv-tab", { hasText: "long.txt" }).first().click();
  await at(page, line, "another tab and back");
  // told to the runtime: the member's next page reads it there
  const agent = new Subscriber("states", await connect(runtime));
  const told = () =>
    agent
      .surfaces()
      .map((id) => agent.model(id))
      .find((m) => m?.view === `editor:${LONG}`)?.state?.editor?.top;
  await agent.until(told);
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 800 });
  const views = page.locator('nav[aria-label="Views"]');
  await views.getByRole("button", { name: "long.txt" }).first().click();
  await at(page, line, "at phone width");
  await page.setViewportSize(size);
  await page.reload();
  await page.evaluate(() => (window as Json).pm.booted);
  await open(page);
  await at(page, line, "loaded again");
  await editor(page).locator(".cm-content").focus();
  await page.keyboard.type("here ");
  await editor(page).locator(".cm-line", { hasText: "here" }).waitFor();
  const typed = await editor(page).locator(".cm-line", { hasText: "here" }).textContent();
  if (!/7/.test(typed)) throw new Error(`the cursor was not kept: typed in "${typed}"`);
  console.log("   long.txt: its line and its cursor, after a tab, at phone width and loaded again");
}

/** apps/files' data (statewalker-root#827): what the old files app left in a browser (its Browser
 * Storage folder in OPFS, its settings in localStorage) is carried into filesApp on the page's
 * first start at the same origin (system.s3/client's `migrateFilesAppData`), once. */
async function filesAppDataChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n25. apps/files' data in this browser, carried into filesApp (#827)");
  const server = await servePage(app, 8796);
  const context = await browser.newContext();
  try {
    const tab = await context.newPage();
    tab.on("pageerror", (e) => console.log("page error:", e.message));
    const url = "http://127.0.0.1:8796/?host=browser&runtime=alice/migrated";
    await tab.goto(`${url}&boot=none`);
    await tab.evaluate(async () => {
      const prefix = "org.statewalker.apps.files:";
      localStorage.setItem(
        `${prefix}settings/org.statewalker.fragment-files`,
        // system.settings' stored form, as apps/files wrote it
        JSON.stringify({
          version: 1,
          values: { showHidden: true, "editor.markdown": "portable-text" },
        }),
      );
      localStorage.setItem(`${prefix}l10n/locale`, JSON.stringify("fr"));
      const root = await navigator.storage.getDirectory();
      const old = await root.getDirectoryHandle("org.statewalker.fragment-files", { create: true });
      const notes = await old.getDirectoryHandle("notes", { create: true });
      const out = await (await notes.getFileHandle("kept.md", { create: true })).createWritable();
      await out.write("# Kept from apps/files\n");
      await out.close();
    });
    const MARK = "org.statewalker.apps.files:migrated-to/org.statewalker.app.files";
    await tab.goto(url);
    await tab.evaluate(() => (window as Json).pm.booted);
    await tab.waitForFunction((mark) => localStorage.getItem(mark), MARK, { timeout: 30_000 });
    const run = (command: string, args: object) =>
      tab.evaluate(([c, a]) => (window as Json).pm.call("runtime", "alice/migrated", "run", c, a), [
        command,
        args,
      ] as const) as Promise<Json>;
    const read = await run("system.files/read", { uri: "resource://browser/notes/kept.md" });
    if (read.text !== "# Kept from apps/files\n")
      throw new Error(`kept.md: ${JSON.stringify(read)}`);
    const { editors } = await run("system.files/editors-for", {
      uri: "resource://browser/notes/kept.md",
    });
    const def = editors.find((e: Json) => e.default)?.id;
    if (def !== "org.statewalker.portable-text/editor") throw new Error(`default editor: ${def}`);
    await tab.getByText("Fichier", { exact: true }).waitFor();
    // a second start carries nothing again
    const report = await tab.evaluate((mark) => localStorage.getItem(mark), MARK);
    await tab.reload();
    await tab.evaluate(() => (window as Json).pm.booted);
    if ((await tab.evaluate((mark) => localStorage.getItem(mark), MARK)) !== report)
      throw new Error("carried over twice");
    console.log(`   the Browser Storage's file, the Markdown editor and French carried: ${report}`);
  } finally {
    await context.close();
    server.close();
  }
}
