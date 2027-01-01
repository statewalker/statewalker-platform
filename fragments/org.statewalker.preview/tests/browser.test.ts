// The previewer in a browser (statewalker/statewalker-root#859, statewalker-platform#344's host
// tests): a cross-origin isolated page (the application's hosting need, served by the devkit's
// page server with COOP and COEP) frames a preview's session origin, PeerShare's session shell on
// `ps-pv-test.localhost` (COEP and CORP on it), whose ServiceWorker asks the page, which answers
// with `serveOutput`. The frame shows the output, loads its module, is isolated too, tells
// its console, its errors and the breakpoint it reached, takes new styles in place, and shows a
// rebuilt file after it loads itself again, where it was. Chromium: `$CHROME`, else Chrome, else Playwright's own.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePage } from "@statewalker/devkit.app.node";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, expect, test } from "vitest";

let browser: Browser | undefined;
const closing: { close(): void }[] = [];
afterAll(async () => {
  await browser?.close();
  for (const c of closing) c.close();
});

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

test("an isolated page frames the preview's session origin, which serves the output", async () => {
  const root = mkdtempSync(join(tmpdir(), "preview-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-browser.ts"),
    platform: "browser",
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  const { output } = await build.generate({ format: "esm", codeSplitting: false });
  await build.close();
  writeFileSync(join(root, "web", "entry.js"), output[0].code);
  writeFileSync(
    join(root, "web", "index.html"),
    '<!doctype html><title>page</title><script type="module" src="/entry.js"></script>',
  );
  // the session shell PeerShare's build makes (its assets' shell/)
  const shell = join(
    import.meta.dirname,
    "..",
    "node_modules",
    "@statewalker",
    "fragment.peershare",
    "src",
    "assets",
    "shell",
  );
  const server = await servePage({
    root,
    port: 0,
    hosting: { crossOriginIsolated: true },
    hosts: [{ match: /^ps-[a-z0-9-]+\.localhost$/, root: shell }],
  });
  closing.push(server);
  const port = (server.address() as AddressInfo).port;

  browser = await launch();
  const page = await browser.newPage({ hasTouch: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => "result" in globalThis, undefined, { timeout: 60_000 });
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const result: any = await page.evaluate(() => (globalThis as { result?: unknown }).result);
  expect(result.error).toBeUndefined();
  expect(result).toEqual({ origin: `http://ps-pv-test.localhost:${port}`, isolated: true });

  const frameOf = () =>
    page.frames().find((f) => f.url().startsWith(result.origin) && !f.url().includes("relay"));
  await page.waitForFunction(() => true);
  let frame = frameOf();
  expect(frame).toBeDefined();
  await frame?.waitForSelector("#v");
  expect(await frame?.textContent("#v")).toBe("one");
  // its module ran, inside an isolated frame
  await frame?.waitForFunction(() => document.body.dataset.isolated !== undefined);
  expect(await frame?.evaluate(() => document.body.dataset.isolated)).toBe("true");

  // what it told: the breakpoint of line 2, its console and its uncaught error, each where it is
  const told = () =>
    page.evaluate(() => (globalThis as unknown as { told: Record<string, string>[] }).told);
  await expect
    .poll(async () => (await told()).filter((m) => m.kind !== "path"), { timeout: 20_000 })
    .toEqual([
      { kind: "start", path: "/" },
      { kind: "reached", at: "resource://w/web/main.js:2" },
      {
        kind: "log",
        level: "log",
        text: "started {n: 1}",
        at: expect.stringMatching(/\/main\.js:2:\d+$/),
      },
      {
        kind: "log",
        level: "error",
        text: "Uncaught Error: late",
        at: expect.stringMatching(/\/main\.js:4:\d+$/),
      },
    ]);

  // what it shows, for an agent that asks
  await page.evaluate(() =>
    (globalThis as unknown as { ask(r: object): void }).ask({ do: "read", id: "q" }),
  );
  await expect
    .poll(async () => (await told()).filter((m) => m.kind === "page"), { timeout: 20_000 })
    .toEqual([{ kind: "page", id: "q", title: "preview", text: "one", controls: [] }]);

  // new styles, in the same document
  const mark = () => (globalThis as { kept?: boolean }).kept;
  await frame?.evaluate(() => {
    (globalThis as { kept?: boolean }).kept = true;
    location.hash = "#here";
  });
  const color = () => frame?.evaluate(() => getComputedStyle(document.body).color);
  expect(await color()).toBe("rgb(1, 2, 3)");
  await page.evaluate(() => (globalThis as unknown as { restyle(): void }).restyle());
  await expect.poll(color, { timeout: 20_000 }).toBe("rgb(4, 5, 6)");
  expect(await frame?.evaluate(mark)).toBe(true);

  // a rebuilt page: another document, at the same place
  await page.evaluate(() => (globalThis as unknown as { rebuild(): Promise<void> }).rebuild());
  await frame?.waitForSelector("#v:text('two')");
  frame = frameOf();
  expect(await frame?.evaluate(mark)).toBeUndefined();
  expect(await frame?.evaluate(() => location.hash)).toBe("#here");

  // styles that a build had not written yet when the page asked for them: it loads again, and what
  // it told of them goes with the document
  await frame?.evaluate(async () => {
    (globalThis as { kept?: boolean }).kept = true;
    const late = Object.assign(document.createElement("link"), {
      rel: "stylesheet",
      href: "/late.css",
    });
    await new Promise((missed) => {
      late.onerror = missed;
      document.head.append(late);
    });
  });
  await page.evaluate(() => (globalThis as unknown as { restyle(): void }).restyle());
  await expect
    .poll(() => frame?.evaluate(mark).catch(() => true), { timeout: 20_000 })
    .toBeUndefined();
  // the new document has run, up to its late error: before, it hears nothing it is asked
  await expect.poll(() => errors.length, { timeout: 20_000 }).toBe(3);

  // elements chosen, by the pointer and by the keys: the page hears none of it, each tells where it
  // is written
  const ask = (request: object) =>
    page.evaluate((r) => (globalThis as unknown as { ask(r: object): void }).ask(r), request);
  await ask({ do: "go", path: "/app.html" });
  await expect.poll(() => frameOf()?.locator("#add").count(), { timeout: 20_000 }).toBe(1);
  frame = frameOf();
  const before = (await told()).length;
  const since = async () => (await told()).slice(before) as unknown as Record<string, unknown>[];
  await ask({ do: "choose", on: true });
  await page.waitForTimeout(200);
  await frame?.locator("#add").click({ force: true });
  const button = {
    tag: "b",
    name: "Add",
    html: "<b>",
    path: "#add > b",
    places: [
      { file: "src/ui/button.tsx", line: 12 },
      { file: "src/app.tsx", line: 40 },
    ],
  };
  await expect.poll(since, { timeout: 20_000 }).toEqual([{ kind: "chosen", element: button }]);
  // a finger's tap chooses too
  await frame?.locator("#add").tap({ force: true });
  await expect
    .poll(async () => (await since()).filter((m) => m.kind === "chosen").length, { timeout: 5_000 })
    .toBe(2);
  for (const key of ["ArrowLeft", "Enter", "ArrowDown", "ArrowDown", "ArrowDown", "Enter"])
    await page.keyboard.press(key);
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => (await since()).at(-1)?.kind, { timeout: 20_000 })
    .toBe("unchoosing");
  const chosen = (await since()).filter((m) => m.kind === "chosen").slice(2);
  expect(chosen.map((m) => m.element)).toMatchObject([
    { tag: "button", path: "#add", html: '<button id="add">', places: button.places },
    { tag: "i", name: "cell", places: [{ file: "notes/a.md", line: 7 }] },
  ]);
  expect(await frame?.title()).toBe("app");
  // ended, the page is its own again
  await frame?.locator("#add").click();
  expect(await frame?.title()).toBe("pressed");

  // used by an agent: what there is, by role and name, and a step at a time
  await ask({ do: "go", path: "/use.html" });
  await page.waitForFunction(() => document.querySelector("iframe") !== null);
  let id = 0;
  // biome-ignore lint/suspicious/noExplicitAny: what the page tells
  const answer = async (request: object): Promise<any> => {
    const mine = `r${++id}`;
    await ask({ ...request, id: mine });
    let found: unknown;
    await expect
      .poll(
        async () => {
          found = (await since()).find((m) => (m as { id?: string }).id === mine);
          return !!found;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    return found;
  };
  await expect
    .poll(async () => (await since()).some((m) => m.kind === "start" && m.path === "/use.html"), {
      timeout: 10_000,
    })
    .toBe(true);
  const { controls } = await answer({ do: "read" });
  expect(controls).toEqual([
    { role: "textbox", name: "Name", value: "" },
    { role: "textbox", name: "Secret" },
    { role: "combobox", name: "Size", value: "Small", options: ["Small", "Large"] },
    { role: "checkbox", name: "Gift", checked: false },
    { role: "spinbutton", name: "Count", value: "" },
    { role: "button", name: "Add" },
    { role: "button", name: "Pay", disabled: true },
    { role: "button", name: "Remove", nth: 1 },
    { role: "button", name: "Remove", nth: 2 },
    { role: "link", name: "Out", to: "https://example.com/x" },
    { role: "link", name: "Next", to: "/app.html" },
    { role: "other", name: "Card" },
  ]);
  const does = async (step: object) => (await answer({ do: "act", step })).problem;
  expect(await does({ do: "type", name: "name", text: "Ann" })).toBeUndefined();
  expect(await does({ do: "type", name: "Name", text: "Bo", enter: true })).toBeUndefined();
  expect(await does({ do: "choose", name: "Size", text: "large" })).toBeUndefined();
  expect(await does({ do: "click", name: "Gift" })).toBeUndefined();
  expect(await does({ do: "click", name: "Remove", nth: 2 })).toBeUndefined();
  expect(await does({ do: "click", name: "Card" })).toBeUndefined();
  expect(await does({ do: "click", role: "button", name: "Add" })).toBeUndefined();
  // why one can't be
  expect(await does({ do: "click", name: "Ghost" })).toBe('The page has no "Ghost" to use');
  expect(await does({ do: "click", name: "Pay" })).toBe('"Pay" is disabled');
  expect(await does({ do: "click", name: "Remove" })).toContain('has 2 times "Remove": say which');
  expect(await does({ do: "click", name: "Out" })).toContain("leads out of the page");
  expect(await does({ do: "type", name: "Add", text: "x" })).toContain("it is no field");
  expect(await does({ do: "type", name: "Count", text: "many" })).toContain("a field for number");
  expect(await does({ do: "choose", name: "Size", text: "Huge" })).toBe('It has no option "Huge"');
  const after = await answer({ do: "read" });
  expect(after.text).toContain("name=Ann name=Bo sent size=l gift=true removed1 card sent");
  expect(after.controls[1]).toEqual({ role: "textbox", name: "Secret" });
  // a link leads on: the page there tells
  await does({ do: "click", name: "Next" });
  await expect
    .poll(
      async () => (await since()).at(-1)?.kind === "start" || (await frame?.title()) === "app",
      {
        timeout: 10_000,
      },
    )
    .toBe(true);

  // a page that a fragment answers itself: its form posts, is sent on, and its answer shows
  const shown = async () => {
    const at = page.frames().find((f) => f.url().includes("pv-page") && !f.url().includes("relay"));
    return at?.textContent("#sent").catch(() => undefined);
  };
  const send = async (text: string) => {
    const at = page.frames().find((f) => f.url().includes("pv-page") && !f.url().includes("relay"));
    await at?.fill("input", text);
    await at?.click("button");
  };
  await expect.poll(shown, { timeout: 20_000 }).toBe("GET:");
  await send("one");
  await expect.poll(shown, { timeout: 20_000 }).toBe("GET:one");
  await send("two");
  await expect.poll(shown, { timeout: 20_000 }).toBe("POST:one,two");

  // the previewed page's own error alone, once in each document
  // (once for each time it was loaded)
  expect(errors).toEqual(["Error: late", "Error: late", "Error: late"]);
}, 120_000);
