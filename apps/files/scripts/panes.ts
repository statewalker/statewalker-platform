// The two file panes (statewalker-platform#793), run by `scripts/run.ts browser`: a file opened from
// one shows over the other's list, by the mouse and by the keys, and the list comes back; copying to
// the opposite folder; the folders kept over a reload; then the same page as a phone's.

import type { Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and the runtime's answers
type Json = any;

export async function panesChecks(page: Page, open: (query: string) => Promise<unknown>) {
  const RT = "paula/files";
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1360, height: 800 });
  await open(`runtime=${RT}`);
  await page.getByRole("treeitem", { name: "welcome.md" }).first().waitFor();
  const run = (id: string, args: Json = {}): Promise<Json> =>
    page.evaluate(([r, i, a]) => (window as Json).pm.call("runtime", r, "run", i, a), [
      RT,
      id,
      args,
    ] as const);
  for (const file of ["docs/plan.md", "docs/budget.md", "src/main.ts"])
    await run("system.files/write", { uri: `resource://notes/${file}`, text: `// ${file}\n` });
  const list = (n: number) => page.locator(`[data-panel="pane-${n}"] [role=grid]`);
  const row = (n: number, name: string) => list(n).locator("[role=row]", { hasText: name });
  const inFront = (tab: string) => page.locator(".dv-active-tab", { hasText: tab }).waitFor();
  /** Where the keys go: a view's surface. */
  const keysIn = (surface: string) =>
    page.waitForFunction(
      (s) => document.activeElement?.closest<HTMLElement>("[data-panel]")?.dataset.panel === s,
      surface,
    );

  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Two File Panes" }).click();
  await row(1, "docs").dblclick();
  await row(2, "src").dblclick();
  await row(2, "main.ts").waitFor();
  const explorer = await page.locator('[data-panel="explorer"]').boundingBox();
  if (Math.round(explorer?.width ?? 0) !== 340) throw new Error("panes: the explorer's width");
  await row(1, "plan.md").dblclick();
  await inFront("plan.md");
  await keysIn("pane-1");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await inFront("budget.md");
  if (await page.locator(".dv-tab", { hasText: "plan.md" }).count())
    throw new Error("panes: the file shown before is still in a tab");
  // over a covered list too
  await page.keyboard.press("F5");
  await page.keyboard.press("F4");
  await keysIn("editor:resource://notes/docs/budget.md");
  await page.keyboard.press("Escape");
  await keysIn("pane-1");
  await page.keyboard.press("Escape");
  await row(2, "budget.md").waitFor();
  await page.keyboard.press("Tab");
  await keysIn("pane-2");
  console.log("   opened opposite, copied there, closed: by the keys, which stay in the pane");

  await open(`runtime=${RT}`);
  await row(1, "plan.md").waitFor();
  await row(2, "main.ts").waitFor();
  console.log("   each pane's folder is there again after a reload");

  await page.setViewportSize({ width: 390, height: 760 });
  const views = page.getByRole("navigation", { name: "Views" });
  await views.getByRole("button", { name: "docs", exact: true }).click();
  await views.getByRole("button", { name: "src", exact: true }).waitFor();
  await row(1, "plan.md").dblclick();
  await page.locator('[data-panel="editor:resource://notes/docs/plan.md"]').waitFor();
  await views.getByRole("button", { name: "Back" }).click();
  await row(1, "plan.md").click();
  await page.getByRole("button", { name: "Copy to src" }).waitFor();
  console.log("   on a phone: one pane at a time, and Back from a file to its list");
  if (size) await page.setViewportSize(size);
}
