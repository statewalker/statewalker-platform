// The EmDash spike end to end (statewalker/statewalker-root#1062), `node tests/e2e/run.ts`: in
// Chromium, the workbench starts EmDash from the fragment's declaration; in its frame EmDash is set
// up, an account made with a passkey, a post published; the site shows it; after the whole host
// restarted, EmDash runs again by itself with the post, and the passkey signs in again; the
// manager stops it. Screenshots go to data/shots/.

import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, launchChromium } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { startHost } from "./host.ts";

const step = (s: string) => console.log(`\n${s}`);
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`Not so: ${what}`);
  console.log(`   ${what}`);
};
const data = process.env.DATA ?? mkdtempSync(join(tmpdir(), "emdash-e2e-"));
const shots = `${app.root}data/shots`;
mkdirSync(shots, { recursive: true });

await app.buildWeb();
const [port, appsPort] = [await freePort(), await freePort()];
let host = await startHost(data, port, appsPort);
const browser = await launchChromium();
const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await context.newPage();
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 300)));
const shot = (name: string) => page.screenshot({ path: `${shots}/${name}.png` });
const state = page.locator("[data-emdash=state]");
const frame = page.frameLocator('iframe[title="EmDash"]');
const visible = (l: ReturnType<typeof frame.locator>, timeout = 20_000) =>
  l.first().waitFor({ timeout });
try {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  step("The manager starts EmDash");
  await page.goto(`${host.workbench}/`);
  await visible(state);
  check((await state.textContent()) === "stopped", "EmDash is stopped at first");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await visible(page.locator('iframe[title="EmDash"]'));
  const src = new URL((await page.locator('iframe[title="EmDash"]').getAttribute("src")) ?? "");
  const site = src.origin;
  check(
    src.hostname.endsWith(".workbench.localhost") && src.port === String(appsPort),
    `framed from an origin of its own: ${src}`,
  );

  step("In the frame: setup, an account with a passkey, a post");
  await visible(frame.getByRole("heading", { name: "Set up your site" }));
  await frame.getByLabel("Site Title").fill("From the workbench");
  await frame.getByLabel("Tagline").fill("EmDash beside the platform");
  await shot("1-setup");
  await frame.getByRole("button", { name: /Continue/ }).click();
  await visible(frame.getByRole("heading", { name: "Create your account" }), 120_000);
  await frame.getByLabel("Your Email").fill("owner@example.com");
  await frame.getByLabel("Your Name").fill("Owner");
  await frame.getByRole("button", { name: /Continue/ }).click();
  await frame.getByRole("button", { name: "Create passkey" }).click();
  await visible(frame.getByText("Passkey created"));
  check(true, "the passkey was made in the frame");
  await page.reload();
  const welcome = frame.getByRole("button", { name: "Get Started" });
  await welcome.click({ timeout: 30_000 }).catch(() => {});
  await visible(frame.getByRole("link", { name: "Posts" }));
  await shot("2-admin");
  await frame.getByRole("link", { name: "Posts" }).first().click();
  await frame
    .getByRole("link", { name: /Add New|New|Create/ })
    .first()
    .click();
  await frame.getByLabel("Title").fill("Written in the workbench");
  await frame.locator("[contenteditable=true]").first().click();
  const TEXT = "This post was written in a frame of the workbench.";
  await page.keyboard.type(TEXT);
  await visible(frame.locator("[contenteditable=true]").filter({ hasText: TEXT }), 10_000);
  await frame.getByRole("button", { name: "Save" }).first().click();
  const publish = frame.getByRole("button", { name: /Publish now/ });
  await publish.first().click({ timeout: 60_000 });
  await frame
    .getByRole("alertdialog")
    .or(frame.getByRole("dialog"))
    .getByRole("button", { name: /Publish now/ })
    .click();
  await frame.getByText("Draft version").waitFor({ state: "hidden", timeout: 60_000 });
  await shot("3-published");
  const reader = await browser.newContext(); // nobody signed in
  const publicPage = await reader.newPage();
  const POST = `${site}/posts/written-in-the-workbench`;
  await publicPage.goto(POST);
  await visible(publicPage.getByText("This post was written in a frame of the workbench."));
  check(true, `the site shows the post: ${POST}`);
  await publicPage.screenshot({ path: `${shots}/4-site.png` });

  step("The whole host restarts");
  await host.close();
  host = await startHost(data, port, appsPort);
  await page.goto(`${host.workbench}/`);
  await visible(state);
  check((await state.textContent()) === "running", "EmDash runs again with no one asking");
  await publicPage.goto(POST);
  await visible(publicPage.getByText("This post was written in a frame of the workbench."));
  check(true, "the post is there");
  await visible(frame.getByRole("link", { name: "Posts" }));
  check(true, "still signed in, in the frame");

  step("Signed out, the passkey signs in again, in the frame");
  await context.clearCookies();
  await page.reload();
  await frame
    .getByRole("button", { name: /passkey/i })
    .first()
    .click({ timeout: 60_000 });
  await visible(frame.getByRole("link", { name: "Posts" }));
  check(true, "signed in with the passkey");

  step("What the declaration's frame settings do");
  const passkeys = (f: ReturnType<typeof page.frames>[number]) =>
    f.evaluate(() =>
      (
        document as unknown as { featurePolicy: { allowsFeature(f: string): boolean } }
      ).featurePolicy.allowsFeature("publickey-credentials-get"),
    );
  const framed = page.frames().find((f) => f.url().startsWith(site));
  check(framed && (await passkeys(framed)), "`allow`: the framed admin may use passkeys");
  const bare = await page.evaluate(async (url) => {
    const el = Object.assign(document.createElement("iframe"), { src: url, name: "bare" });
    document.body.append(el);
    await new Promise((ok) => el.addEventListener("load", ok, { once: true }));
    return el.name;
  }, src.href);
  const bareFrame = page.frame({ name: bare });
  check(bareFrame && !(await passkeys(bareFrame)), "without it, the same page may not");
  // a page of another site, served from this machine too, so only its origin differs
  const other = createServer((_, res) =>
    res.setHeader("content-type", "text/html").end(`<iframe src="${src.href}"></iframe>`),
  );
  await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
  const refused = publicPage.waitForEvent("requestfailed", { timeout: 20_000 });
  await publicPage.goto(
    `http://elsewhere.localhost:${(other.address() as { port: number }).port}/`,
  );
  const why = (await refused).failure()?.errorText;
  other.close();
  check(why === "net::ERR_BLOCKED_BY_RESPONSE", `another site's frame of it is refused: ${why}`);

  step("The manager stops EmDash");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("button", { name: "Start", exact: true }).waitFor({ timeout: 30_000 });
  check((await publicPage.goto(POST))?.status() === 503, "the site answers 503");
  await shot("5-stopped");
  console.log("\nOK: every step passed");
} catch (e) {
  await shot("failure").catch(() => {});
  throw e;
} finally {
  await browser.close();
  await host.close();
}
process.exit(0);
