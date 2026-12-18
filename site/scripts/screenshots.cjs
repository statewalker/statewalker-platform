// Takes the live demos' screenshots (site/tests/screenshots/) at 2x, each after doing what its page
// asks the reader to do, from a built site served at the URL given (default http://localhost:4321,
// `sw-site preview site`). Needs Playwright with its Chromium: `node site/scripts/screenshots.cjs
// [url]` from a folder where `require("playwright")` resolves.
const { chromium } = require("playwright");
const { join } = require("node:path");
const BASE = process.argv[2] ?? "http://localhost:4321";
const OUT = join(__dirname, "../tests/screenshots");
(async () => {
  const b = await chromium.launch();
  const page = async (path) => {
    const p = await b.newPage({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2 });
    await p.goto(BASE + path);
    return p;
  };
  // 1. composition
  let p = await page("/why/");
  let d = p.locator('[data-demo="composition"]');
  await d.locator("[data-ready]").waitFor({ timeout: 20000 });
  await d.locator('[data-toggle="org.statewalker.tally"]').click();
  await d
    .locator('[data-view="org.statewalker.tally"]')
    .getByRole("button", { name: "+1" })
    .click();
  await d.locator('[data-view="org.statewalker.tally"]').getByText("1", { exact: true }).waitFor();
  await d.screenshot({ path: `${OUT}/1-composition.png` });
  // 2. commands
  p = await page("/elements/");
  d = p.locator('[data-demo="commands"]');
  await d.locator("[data-ready]").waitFor({ timeout: 20000 });
  await d.locator('[data-command="org.statewalker.todos/add"]').click();
  await d.getByLabel("Arguments (JSON)").fill('{"text":"Write the docs"}');
  await d.getByRole("button", { name: "Run", exact: true }).click();
  await d.locator("[data-answer]").getByText('"Write the docs"').waitFor();
  await d.getByLabel("Arguments (JSON)").fill('{"text":"Review it"}');
  await d.getByRole("button", { name: "Ask the agent", exact: true }).click();
  await d.locator("[data-view]").getByText("Review it").first().waitFor();
  await d.screenshot({ path: `${OUT}/2-commands.png` });
  // 3. views
  d = p.locator('[data-demo="views"]');
  await d.locator("[data-ready]").waitFor({ timeout: 20000 });
  await d.locator('[data-pane="a"] input').fill("Lin");
  await p.waitForFunction(
    () => document.querySelector('[data-demo="views"] [data-pane="b"] input')?.value === "Lin",
  );
  await d.locator('[data-pane="b"]').getByRole("button", { name: "Greet" }).click();
  for (const x of ["a", "b"])
    await d.locator(`[data-pane="${x}"]`).getByText("Hello, Lin!").waitFor();
  await d.screenshot({ path: `${OUT}/3-views.png` });
  // 4. isomorphism
  p = await page("/runs-everywhere/");
  d = p.locator('[data-demo="isomorphism"]');
  await d.locator("[data-ready]").waitFor({ timeout: 20000 });
  await d.getByRole("button", { name: "Run in this tab" }).click();
  await p.waitForFunction(
    () =>
      document
        .querySelector('[data-demo="isomorphism"] [data-state]')
        ?.getAttribute("data-state") === "same",
    undefined,
    { timeout: 20000 },
  );
  await d.screenshot({ path: `${OUT}/4-isomorphism.png` });
  await b.close();
})();
