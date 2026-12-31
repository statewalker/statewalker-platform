// A folder under git in the page (statewalker-platform#806), run by `scripts/run.ts browser`: made
// a repository from its context menu, its changes seen in the explorer and beside the lines of the
// code editor, committed in the Git panel, and discarded once the dialog is answered.

import type { Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and the runtime's answers
type Json = any;

/** Files of a small site under git, two of them changed since its commit, in the page's runtime. */
export async function changedSite(run: (id: string, args?: Json) => Promise<Json>) {
  const site = "resource://notes/site";
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${site}/${path}`, text });
  await write("src/main.ts", 'const who = "world";\nconsole.log(who);\n// the end\n');
  await write("readme.md", "# Site\n");
  await run("org.statewalker.git/init", { project: site });
  await run("org.statewalker.git/commit", { project: site, message: "The first version" });
  await write("src/main.ts", 'const who = "team";\nconsole.log(who);\n// more\n// the end\n');
  await write("src/new.ts", "export {};\n");
  return site;
}

/** A project whose first version is open as a folder beside it (statewalker-platform#831), in the
 * page's runtime: the folders' URIs. */
export async function versionBeside(run: (id: string, args?: Json) => Promise<Json>) {
  const doc = "resource://notes/doc";
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${doc}/${path}`, text });
  const commit = (message: string) => run("org.statewalker.git/commit", { project: doc, message });
  await write("guide.md", "# Guide\n\nThe first draft, kept short.\n");
  await write("old-notes.md", "# Notes\n\nThey went away in the second version.\n");
  await run("org.statewalker.git/init", { project: doc });
  await commit("First draft of the guide");
  await write("guide.md", "# Guide\n\nThe second version.\n\n## Install\n\nRun the setup.\n");
  await write("images/readme.md", "# Images\n");
  await run("system.files/delete", { uri: `${doc}/old-notes.md`, confirm: false });
  await commit("Add the install steps");
  const { commits } = await run("org.statewalker.git/log", { project: doc });
  const first = commits.at(-1).id as string;
  const { uri } = await run("org.statewalker.git/open-version", { project: doc, version: first });
  return { doc, version: uri as string, id: first };
}

export async function gitChecks(page: Page, open: (query: string) => Promise<unknown>) {
  const RT = "gina/files";
  await open(`runtime=${RT}`);
  const row = (name: string) => page.getByRole("treeitem", { name }).first();
  await row("welcome.md").waitFor();
  const run = (id: string, args: Json = {}): Promise<Json> =>
    page.evaluate(([r, i, a]) => (window as Json).pm.call("runtime", r, "run", i, a), [
      RT,
      id,
      args,
    ] as const);

  await run("system.files/write", { uri: "resource://notes/plain/a.txt", text: "one\n" });
  await row("plain").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Make a Git Repository" }).click();
  await row("plain").locator("[data-mark]").waitFor();
  console.log("   a folder made a repository from its menu");

  const site = await changedSite(run);
  await run("system.files/open", { uri: `${site}/src/main.ts` });
  await row("new.ts").locator('[data-sign="U"]').waitFor();
  await row("main.ts").locator('[data-sign="M"]').waitFor();
  const changed = page.locator(".cm-change-changed");
  await changed.waitFor();
  // (the cursor is on that line)
  const colour = await changed.evaluate((e) => getComputedStyle(e).backgroundColor);
  if (/^(transparent|rgba\(0, 0, 0, 0\))$/.test(colour)) throw new Error("a bar out of sight");
  await page.locator(".cm-change-added").waitFor();
  console.log("   letters in the explorer, bars beside the changed lines");

  await row("site").locator("[data-mark]").click();
  await page.getByRole("button", { name: "Open Git" }).click();
  await page.getByRole("button", { name: "Stage", exact: true }).first().click();
  // its commands are in the toolbox and in a menu while the panel is in front
  const tool = page.locator("[data-toolbox]").getByRole("button", { name: "Commit" });
  const menu = page.getByRole("menuitem", { name: "Git", exact: true });
  await tool.click();
  await menu.waitFor();
  await page.keyboard.type("For the team");
  await page.getByRole("button", { name: "Commit staged" }).click();
  await page.getByText("For the team").first().waitFor();
  await page.locator(".cm-change").first().waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
  await row("new.ts").waitFor({ state: "detached" });
  console.log("   committed in the panel, a new file discarded once asked");

  // a version from the history (#831): a folder beside the project's, closed from the panel
  await page.getByRole("button", { name: /The first version/ }).click();
  await page.getByRole("button", { name: "Open as a folder" }).click();
  // one view of the side at a time: the explorer, then the panel again
  const icon = (title: string) =>
    page.locator("[data-rail]").and(page.getByRole("button", { name: title, exact: true }));
  await icon("Explorer").click();
  const beside = page.getByRole("treeitem", { name: /site-[0-9a-f]{7}/ });
  await beside.first().waitFor();
  const { commits } = await run("org.statewalker.git/log", { project: site });
  // (opened already: the same folder)
  const { uri } = await run("org.statewalker.git/open-version", {
    project: site,
    version: commits.at(-1).id,
  });
  const old = await run("system.files/read", { uri: `${uri}/src/main.ts` });
  if (!JSON.stringify(old).includes("world")) throw new Error("not the version's own file");
  await icon("Git: site").click();
  await page.getByRole("button", { name: /^Close site-/ }).click();
  await icon("Explorer").click();
  await beside.first().waitFor({ state: "detached" });
  console.log("   a version opened as a folder beside the project's, then closed");

  // a phone: the panel is in a drawer over the file, its commands in the toolbox all the same
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 760 });
  await page.getByRole("navigation", { name: "Views" }).waitFor();
  await page.getByRole("button", { name: "Explorer" }).click();
  await page.locator("[data-drawer]").getByRole("button", { name: "Git: site" }).click();
  await page.locator("[data-drawer]").getByLabel("Commit message").waitFor();
  await tool.waitFor();
  await page.keyboard.press("Escape");
  await tool.waitFor({ state: "detached" });
  if (size) await page.setViewportSize(size);
  console.log("   on a phone, in its drawer");
}
