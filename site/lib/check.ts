// What `sw-site check` does on each page once its cells ran (site.json `check`): it presses the
// live demos' buttons as a reader would, and fails the page unless each demo answers as it should.
import type { CheckContext } from "@statewalker/site-astro/check";

type Page = CheckContext["page"];

const ready = (page: Page, demo: string) =>
  page.locator(`[data-demo="${demo}"] [data-ready]`).first().waitFor({ timeout: 20_000 });

/** Views over A2UI (Elements): a name typed in pane A, Greet pressed in pane B, both greet. */
async function views(page: Page) {
  await ready(page, "views");
  const a = page.locator('[data-demo="views"] [data-pane="a"]');
  const b = page.locator('[data-demo="views"] [data-pane="b"]');
  await a.locator("input").first().fill("Lin");
  await b.locator("input").first().waitFor();
  await page.waitForFunction(
    () =>
      (document.querySelector('[data-demo="views"] [data-pane="b"] input') as HTMLInputElement)
        ?.value === "Lin",
    undefined,
    { timeout: 10_000 },
  );
  await b.getByRole("button", { name: "Greet", exact: true }).click();
  for (const pane of [a, b]) await pane.getByText("Hello, Lin!").waitFor({ timeout: 10_000 });
}

/** Composition (Why): Tally added, its command and view appear and count, then it is removed. */
async function composition(page: Page) {
  await ready(page, "composition");
  const demo = page.locator('[data-demo="composition"]');
  const tally = "org.statewalker.tally";
  await demo.locator(`[data-toggle="${tally}"]`).click();
  await demo.locator(`[data-command="${tally}/increment"]`).waitFor({ timeout: 10_000 });
  const view = demo.locator(`[data-view="${tally}"]`);
  await view.getByRole("button", { name: "+1", exact: true }).click();
  await view.getByText("1", { exact: true }).waitFor({ timeout: 10_000 });
  await demo.locator(`[data-toggle="${tally}"]`).click();
  await demo.locator(`[data-command="${tally}/increment"]`).waitFor({ state: "detached" });
  await view.waitFor({ state: "detached", timeout: 10_000 });
}

export default async function check({ page, path }: CheckContext) {
  if (path === "/why/") await composition(page);
  if (path === "/elements/") await views(page);
}
