// The file-sync scenario in Chromium (statewalker/statewalker-root#861's acceptance, on the Node
// host): Alice's and Bob's machines, each a Node host serving the application's page on a port of
// its own, the hosts on one HTTPeers mesh (scripts/machines.ts). Everything a person does goes
// through the pages: Alice shares a folder from her Sync view (the link shows there), Bob pastes
// it into his and joins; each one's change reaches the other, seen in their explorer. Files are
// written through each runtime's command API as its user, as an editor would save them.
// Screenshots: `data/file-sync-*.png`, and with `shots` the in-use views at deviceScaleFactor 2.

import { mkdirSync } from "node:fs";
import { servePage } from "@statewalker/devkit.app-shell.node/hosts";
import { WriteFile } from "@statewalker/system.files/api";
import type { Browser, Page } from "playwright-core";
import { app } from "./build.ts";
import { type Host, machines } from "./machines.ts";

const ALICE_PORT = 8793;
const BOB_PORT = 8794;

async function pageOf(browser: Browser, port: number, user: string, scale: number) {
  const context = await browser.newContext({
    deviceScaleFactor: scale,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`${user}: page error:`, e.message));
  await page.goto(`http://127.0.0.1:${port}/?runtime=${user}/file-sync`);
  // biome-ignore lint/suspicious/noExplicitAny: the page's window
  await page.evaluate(() => (window as any).pm.booted);
  await page
    .locator(".dv-tab")
    .filter({ hasText: /^File sync$/ })
    .first()
    .waitFor();
  return page;
}

/** Writes a file as `user` on their runtime, through its edge. */
async function write(host: Host, user: string, uri: string, text: string) {
  const token = await host.login(user);
  const res = await host.fetch(
    new Request(`http://local/runtimes/${user}/file-sync/api/run`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ args: [WriteFile.id, { uri, text }] }),
    }),
  );
  if (res.status !== 200) throw new Error(`write ${uri}: ${res.status} ${await res.text()}`);
}

export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).first();
export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().click();

/** The explorer shows `name` in the folder `trip` (expanded when it is not). */
export async function seen(page: Page, name: string) {
  const file = page.getByText(name, { exact: true }).first();
  if (!(await file.isVisible())) {
    await page.getByText("trip", { exact: true }).first().waitFor({ timeout: 20_000 });
    // the explorer may draw the file once the change stream reaches it: open the folder once
    if (!(await file.isVisible())) await page.getByText("trip", { exact: true }).first().click();
  }
  await file.waitFor({ timeout: 20_000 });
}

export async function fileSyncScenario(browser: Browser, data: string, shots?: string) {
  mkdirSync(data, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  const m = await machines(["alice", "bob"]);
  const connectOf = (host: Host) => async (name: string, kind: string, token: string) => {
    const p = (await host.connectWith(token, name, kind as "runtime")) as MessagePort;
    return { port: p, close: () => p.close() };
  };
  const alice = m.hosts.alice as Host;
  const bob = m.hosts.bob as Host;
  const servers = [
    await servePage(app, ALICE_PORT, alice.fetch, connectOf(alice)),
    await servePage(app, BOB_PORT, bob.fetch, connectOf(bob)),
  ];
  try {
    const scale = shots ? 2 : 1;
    console.log("\nAlice shares a folder from her Sync view");
    await write(alice, "alice", "resource://notes/trip/.project/manifest.json", '{"name":"Trip"}');
    await write(alice, "alice", "resource://notes/trip/plan.md", "# Trip\n\n- tickets\n");
    const a = await pageOf(browser, ALICE_PORT, "alice", scale);
    await a.getByText("This device: peer-alice").first().waitFor();
    await field(a, "Folder (resource://…)").fill("resource://notes/trip");
    await field(a, "Peer id").fill("peer-bob");
    // Mode is a choice of two, Write picked (#371)
    const mode = a.getByRole("radiogroup", { name: "Mode" }).first();
    if ((await mode.getByRole("radio").count()) !== 2)
      throw new Error("Mode is not a choice of two");
    await mode.getByRole("radio", { name: /^Write/ }).check();
    await press(a, "Share");
    const made = a.getByText(/^httpeers:\/\/peer-alice\//).first();
    await made.waitFor();
    const link = (await made.textContent())?.trim() ?? "";
    console.log("   the link shows once on her view");
    // the link wraps inside its panel and copies with one press; the outcome sits by the share
    // form, not under the join form (#370, #371)
    const [box, panel] = await Promise.all([
      made.boundingBox(),
      a.locator("[data-panel]").filter({ has: made }).first().boundingBox(),
    ]);
    if (!box || !panel || box.x + box.width > panel.x + panel.width + 1)
      throw new Error("the share link runs past its panel");
    await a.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await a.getByRole("button", { name: "Copy Share link" }).click();
    await a.getByRole("button", { name: "Copied" }).waitFor();
    if ((await a.evaluate(() => navigator.clipboard.readText())) !== link)
      throw new Error("Copy did not put the link on the clipboard");
    const outcome = a.getByText("resource://notes/trip → peer-bob", { exact: true }).first();
    const join = await field(a, "Share link").boundingBox();
    const at = await outcome.boundingBox();
    if (!at || !join || at.y > join.y) throw new Error("the Share's outcome is not by its form");
    console.log("   Mode a choice, the link wrapped with a Copy button, the outcome by the share");
    await a.screenshot({ path: `${data}/file-sync-alice-shared.png` });
    if (shots) await a.screenshot({ path: `${shots}/2-alice-shared.png` });

    console.log("Bob joins it from his Sync view");
    const b = await pageOf(browser, BOB_PORT, "bob", scale);
    await field(b, "Share link").fill(link);
    await field(b, "Into folder (resource://…)").fill("resource://notes/trip");
    await press(b, "Join");
    await b.getByText("resource://notes/trip ← peer-alice").first().waitFor();
    await seen(b, "plan.md");
    console.log("   Alice's files are in his explorer");

    console.log("Bob changes a file and syncs; Alice sees it");
    await write(bob, "bob", "resource://notes/trip/hotel.md", "# Hotel\n");
    await press(b, "Sync");
    await b.getByText("In sync.").first().waitFor();
    await seen(a, "hotel.md");
    console.log("   hotel.md is in Alice's explorer");

    console.log("Alice changes a file; Bob's next sync brings it");
    await write(alice, "alice", "resource://notes/trip/budget.md", "# Budget\n");
    await press(b, "Sync");
    await seen(b, "budget.md");
    console.log("   budget.md is in Bob's explorer");
    await b.screenshot({ path: `${data}/file-sync-bob-synced.png` });
    if (shots) await b.screenshot({ path: `${shots}/3-bob-synced.png` });
  } finally {
    for (const s of servers) s.close();
    await m.stop();
  }
}
