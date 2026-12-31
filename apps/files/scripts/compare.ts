// Three folders compared in the page, run by `scripts/run.ts browser`: chosen in the explorer and
// opened from their menu, their files with what each side did, and the versions of one.

import type { Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and the runtime's answers
type Json = any;

const GUIDE = [
  "# Guide",
  "",
  "Install the tools.",
  "Open the project.",
  "Write a page.",
  "Look at it.",
  "",
  "Then publish it.",
  "",
].join("\n");

/** A site's folder, `doc`, and two versions of it that went on from there. */
export async function threeVersions(run: (id: string, args?: Json) => Promise<Json>) {
  const at = "resource://notes/versions";
  const base: Record<string, string> = {
    "readme.md": "# Site\n",
    "guide/start.md": GUIDE,
    "guide/words.md": "# Words\n\nPage: one file.\n",
    "guide/faq.md": "# Questions\n",
    "src/main.ts": 'const who = "world";\nconsole.log(who);\n',
    "src/old.ts": "export {};\n",
    "style/page.css": "body { margin: 0 }\n",
  };
  const without = (path: string) =>
    Object.fromEntries(Object.entries(base).filter(([p]) => p !== path));
  const versions = {
    doc: base,
    "doc-anna": {
      ...base,
      "guide/start.md": GUIDE.replace("Install the tools.", "Install the tools and sign in."),
      "src/main.ts": 'const who = "team";\nconsole.log(who);\n',
      "src/menu.ts": "export const menu = [];\n",
    },
    "doc-ben": {
      ...without("src/old.ts"),
      "guide/start.md": GUIDE.replace("Then publish it.", "Then publish it for everyone."),
      "guide/words.md": "# Words\n\nPage: one file.\nSite: many pages.\n",
      "src/main.ts": 'const who = "everyone";\nconsole.log(who);\n',
    },
  };
  for (const [name, files] of Object.entries(versions))
    for (const [path, text] of Object.entries(files))
      await run("system.files/write", { uri: `${at}/${name}/${path}`, text });
  return at;
}

export async function compareChecks(page: Page, open: (query: string) => Promise<unknown>) {
  const RT = "gina/files";
  await open(`runtime=${RT}`);
  const row = (name: string) => page.getByRole("treeitem").getByText(name, { exact: true }).first();
  const run = (id: string, args: Json = {}): Promise<Json> =>
    page.evaluate(([r, i, a]) => (window as Json).pm.call("runtime", r, "run", i, a), [
      RT,
      id,
      args,
    ] as const);
  const at = await threeVersions(run);
  await run("system.explorer/reveal", { uri: `${at}/doc` });
  await row("doc").click();
  for (const name of ["doc-anna", "doc-ben"])
    await row(name).click({ modifiers: ["ControlOrMeta"] });
  // the menu is that of the folders that show as chosen
  await page.getByRole("treeitem", { selected: true }).nth(2).waitFor();
  await row("doc-ben").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Compare These Three Folders" }).click();
  const tree = page.getByRole("tree", { name: "Compare" });
  await tree.getByRole("treeitem", { name: "start.md" }).waitFor();
  await tree
    .getByRole("img", { name: /^Conflict/ })
    .last()
    .waitFor();
  console.log("   three folders chosen in the explorer, compared from their menu");
  await tree.getByText("main.ts").click();
  await page.locator(".cm-mergeView .cm-changedText").first().waitFor();
  console.log("   a file in conflict, both versions side by side");
}
