// The template app in Chromium, on each launch configuration (@statewalker/app-shell.node):
//
//   browser   CellB in the page's origin: a ServiceWorker routing to a pool of shard workers;
//   node      CellB on Node: one fragment host serving every server half;
//   wrangler  `wrangler dev` behind the app's server;
//   celld     `celld dev` behind the app's server (where its binary is found).
//
// Which of them run: `NOTES_RUNTIMES`, else every one that can start here
// (@statewalker/app-shell.node/runtimes). The built app (`pnpm run build`) opens on the hello view;
// its `greet` command reaches the hello fragment's server half, which counts the greetings in its
// SQLite storage, and `/fragments/org.statewalker.hello/…` answers the page directly.
//
// `SCREENSHOTS=<dir>` saves screenshots there: desktop (the start, a greeting, the settings
// window) and two phones (the start, the More menu).
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { runtimes } from "@statewalker/app-shell.node/runtimes";
import { type Browser, type BrowserContextOptions, chromium, devices, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const HELLO = "org.statewalker.hello";
const SCREENSHOTS = process.env.SCREENSHOTS;
const DESKTOP: BrowserContextOptions = {
  viewport: { width: 1440, height: 860 },
  deviceScaleFactor: 1,
};
const PHONES = { "iphone-14": devices["iPhone 14"], "pixel-7": devices["Pixel 7"] } as const;
/** How long a check waits for the page: a server half may still be starting. */
const POLL = { timeout: 15_000 };
const MODES = runtimes(["browser", "node", "wrangler", "celld"]);

let browser: Browser;
beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/template first`);
  }
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
});

/** The app opened in a fresh context, its server halves ready (in the browser: the pool). */
async function open(app: Launched, options: BrowserContextOptions = DESKTOP): Promise<Page> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(app.url);
  await ready(app, page);
  return page;
}

/** The page booted, its server halves ready (in the browser: the pool following the kernel). */
async function ready(app: Launched, page: Page): Promise<void> {
  await page.waitForFunction(() => window.platform !== undefined && window.launch !== undefined);
  if (app.mode === "browser") {
    await page.waitForFunction(() => window.fragmentServers !== undefined);
    await page.evaluate(() => window.fragmentServers?.settled());
  }
  await page.getByTestId("hello-view").waitFor();
}

async function screenshot(page: Page, name: string): Promise<void> {
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, `template-${name}.png`) });
}

/** A request from the page, as a client half would make it. */
const call = (page: Page, path: string, init?: { method: string; body?: unknown }) =>
  page.evaluate(
    async ([p, i]) => {
      const res = await fetch(p, {
        method: i?.method ?? "GET",
        ...(i?.body !== undefined
          ? { body: JSON.stringify(i.body), headers: { "content-type": "application/json" } }
          : {}),
      });
      const text = await res.text();
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: res.status, json };
    },
    [path, init] as const,
  );

/** Greet through the view: the name typed, the button pressed, the answer shown. */
async function greetInView(page: Page, name: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Greet" }).click();
  await expect
    .poll(() => page.getByTestId("hello-message").textContent(), POLL)
    .toBe(`Hello, ${name}!`);
}

for (const mode of MODES) {
  describe(`launch configuration: ${mode}`, () => {
    let app: Launched;
    let data: string | undefined;
    beforeAll(async () => {
      data = mode === "browser" ? undefined : mkdtempSync(join(tmpdir(), `template-${mode}-`));
      app = await launch(mode, data ? { data } : {});
    }, 180_000);
    afterAll(async () => {
      await app?.close();
      if (data) rmSync(data, { recursive: true, force: true });
    });

    it("opens on the hello view, greets through the server half, which keeps the count", async () => {
      const page = await open(app);
      try {
        await expect
          .poll(() => page.getByTestId("hello-count").textContent(), POLL)
          .toBe("Greetings counted by the server half: 0");
        if (mode === MODES[0]) await screenshot(page, "desktop-start");

        await greetInView(page, "Ada");
        await expect
          .poll(() => page.getByTestId("hello-count").textContent(), POLL)
          .toBe("Greetings counted by the server half: 1");
        if (mode === MODES[0]) await screenshot(page, "desktop-greeted");

        // The command on the bus answers what the server half counted.
        const answer = await page.evaluate(
          (id) => window.platform.commands.call(`${id}/greet`, { name: "Grace" }),
          HELLO,
        );
        expect(answer).toEqual({ message: "Hello, Grace!", count: 2 });

        // The count is the server half's: the page loaded again reads it back.
        await page.reload();
        await ready(app, page);
        await expect
          .poll(() => page.getByTestId("hello-count").textContent(), POLL)
          .toBe("Greetings counted by the server half: 2");
        const read = await call(page, `fragments/${HELLO}/greetings`);
        expect(read.status).toBe(200);
        expect(read.json).toMatchObject({ count: 2, last: { name: "Grace" } });

        const posted = await call(page, `fragments/${HELLO}/greetings`, {
          method: "POST",
          body: { name: "Linus" },
        });
        expect(posted).toEqual({ status: 201, json: { message: "Hello, Linus!", count: 3 } });
        // A request the server half refuses, a path it does not have, a fragment that is not here.
        expect(
          (await call(page, `fragments/${HELLO}/greetings`, { method: "POST", body: { name: "" } }))
            .status,
        ).toBe(400);
        expect((await call(page, `fragments/${HELLO}/nothing`)).status).toBe(404);
        expect((await call(page, "fragments/org.statewalker.absent/greetings")).status).toBe(404);
      } finally {
        await page.context().close();
      }
    });

    if (mode === MODES[0]) {
      it("opens the settings window", async () => {
        const page = await open(app);
        try {
          await page.evaluate(() =>
            window.platform.commands.call("system.settings/open-dialog", {}),
          );
          await page.locator('[data-testid="settings-view"][data-surface="dialog"]').waitFor();
          await screenshot(page, "desktop-settings");
        } finally {
          await page.context().close();
        }
      });

      for (const [name, device] of Object.entries(PHONES)) {
        it(`on a phone (${name}): one panel, and the More menu`, async () => {
          const page = await open(app, device);
          try {
            await screenshot(page, `${name}-start`);
            // Nothing wider than the screen: every control stays reachable.
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            );
            expect(overflow).toBeLessThanOrEqual(0);
            await page.getByRole("button", { name: "More" }).click();
            await page.getByRole("menu").waitFor();
            await screenshot(page, `${name}-more`);
            // The menu bar's Hello menu is there: its Greet entry greets the world.
            // A phone is touched, not clicked.
            await page.getByRole("menu").getByRole("menuitem", { name: "Hello" }).tap();
            await page.getByRole("menuitem", { name: "Greet someone" }).waitFor();
            await screenshot(page, `${name}-hello-menu`);
            await page.getByRole("menuitem", { name: "Greet someone" }).tap();
            await expect
              .poll(() => page.getByTestId("hello-message").textContent(), POLL)
              .toBe("Hello, World!");
            await greetInView(page, "Margaret");
            await screenshot(page, `${name}-greeted`);
          } finally {
            await page.context().close();
          }
        });
      }
    }
  });
}
