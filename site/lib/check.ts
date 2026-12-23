// What `sw-site check` does on each page once its cells ran (site.json `check`): it presses the
// live demos' buttons as a reader would, and fails the page unless each demo answers as it should.
import type { CheckContext } from "@statewalker/site-astro/check";

type Page = CheckContext["page"];

const ready = (page: Page, demo: string) =>
  page.locator(`[data-demo="${demo}"] [data-ready]`).first().waitFor({ timeout: 20_000 });

/** Views over A2UI (Elements): a name typed on the laptop, Greet pressed on the phone, both greet. */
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
  await demo
    .locator(`[data-command="${tally}/increment"]`)
    .waitFor({ state: "attached", timeout: 10_000 });
  const view = demo.locator(`[data-view="${tally}"]`);
  await view.getByRole("button", { name: "+1", exact: true }).click();
  await view.getByText("1", { exact: true }).waitFor({ timeout: 10_000 });
  await demo.locator(`[data-toggle="${tally}"]`).click();
  await demo.locator(`[data-command="${tally}/increment"]`).waitFor({ state: "detached" });
  await view.waitFor({ state: "detached", timeout: 10_000 });
}

/** Commands (Elements): todos' add run as the reader, then called as an agent would over MCP; both
 * show in the todos view, and a command not exposed to agents cannot be called so. */
async function commands(page: Page) {
  await ready(page, "commands");
  if (await page.evaluate(() => scrollY)) throw new Error("the page scrolled by itself");
  const demo = page.locator('[data-demo="commands"]');
  const outcome = demo.locator("[data-outcome=ok]");
  const agent = demo.getByRole("button", { name: "Call it as an agent would (MCP)" });
  await demo.locator('[data-command="org.statewalker.todos/add"]').click();
  await demo.getByLabel("Arguments (JSON)").fill('{"text":"Write the docs"}');
  await demo.getByRole("button", { name: "Run", exact: true }).click();
  await outcome.getByText("Write the docs").waitFor({ timeout: 10_000 });
  await demo.getByLabel("Arguments (JSON)").fill('{"text":"Review it"}');
  await agent.click();
  await outcome.getByText("Review it").waitFor({ timeout: 10_000 });
  await demo.locator("[data-view]").getByText("Review it").first().waitFor({ timeout: 10_000 });
  await demo.locator('[data-command="org.statewalker.tally/increment"]').click();
  if (await agent.isEnabled())
    throw new Error("tally's increment is not exposed to agents, yet the agent may call it");
}

/** Isomorphism (Runs everywhere): the recorded workerd run replayed in the tab, every answer the
 * same. */
async function isomorphism(page: Page) {
  await ready(page, "isomorphism");
  const demo = page.locator('[data-demo="isomorphism"]');
  await demo.getByRole("button", { name: "Run in this tab", exact: true }).click();
  const state = demo.locator("[data-state]");
  await page.waitForFunction(
    () => {
      const s = document
        .querySelector('[data-demo="isomorphism"] [data-state]')
        ?.getAttribute("data-state");
      return s === "same" || s === "differs";
    },
    undefined,
    { timeout: 20_000 },
  );
  if ((await state.getAttribute("data-state")) !== "same")
    throw new Error("the tab's answers differ from the recorded workerd run");
}

export default async function check({ page, path }: CheckContext) {
  if (path === "/why/") await composition(page);
  if (path === "/runs-everywhere/") await isomorphism(page);
  if (path === "/elements/") {
    await commands(page);
    await views(page);
  }
}
