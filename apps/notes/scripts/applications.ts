// A person's applications in a real browser (statewalker/statewalker-root#1360): the address gets
// the ID of the one that opens, a new one is made and named, the menu switches between them, and
// the address opens it again, here and nowhere for somebody it is not shared with.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";
import { app } from "./build.ts";

type Browser = Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

const ID = /#app=([a-z0-9]{12})$/;
const ready = async (page: Page) => {
  await page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
  return ID.exec(page.url())?.[1];
};
const menu = (page: Page) => page.getByRole("button", { name: /^Application / });

/** Chromium's virtual authenticator, in place of the person's phone. */
async function authenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  type Credential = Parameters<typeof cdp.send<"WebAuthn.addCredential">>[1];
  return {
    held: async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials,
    add: (credential: NonNullable<Credential>["credential"]) =>
      cdp.send("WebAuthn.addCredential", { authenticatorId, credential }),
  };
}

export async function applicationsCheck(browser: Browser) {
  console.log("\nA person's applications, by their ID in the address (statewalker-root#1360)");
  const h = localHost(catalog, {
    data: mkdtempSync(`${tmpdir()}/notes-applications-`),
    env: { AUTH_DEV: "0", AUTH_SETUP: "1", AUTH_OPEN: "1" },
  });
  const server = await servePage(app, 0, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const origin = `http://localhost:${(server.address() as AddressInfo).port}/`;
  const ann = await browser.newContext({ deviceScaleFactor: 2 });
  const bob = await browser.newContext();
  const shot = async (page: Page, name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  try {
    const page = await ann.newPage();
    await page.goto(origin);
    await page.getByLabel("Your name").fill("ann");
    await page
      .getByRole("button", { name: /^Continue without|^Start/ })
      .first()
      .click();
    const first = await ready(page);
    assert.ok(first, `the address has the application's ID: ${page.url()}`);

    await menu(page).click();
    await page.getByRole("menuitem", { name: /Open here/ }).waitFor();
    await shot(page, "applications");
    // the address changes first and the page loads again after it: wait for the page that comes
    await page.evaluate(() => Object.assign(window, { leaving: true }));
    await page.getByRole("menuitem", { name: "New Application" }).click();
    await page.waitForURL((url) => !!ID.exec(url.hash) && !url.hash.endsWith(first));
    await page.waitForFunction(() => !("leaving" in window));
    const second = await ready(page);
    assert.notEqual(second, first);

    await menu(page).click();
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Thesis");
    await shot(page, "rename");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await page.getByRole("button", { name: /^Application Thesis/ }).waitFor();
    console.log("   the address names it; a second one was made, and named");

    await menu(page).click();
    await page.locator(`[data-application="${first}"]`).click();
    await page.waitForURL((url) => url.hash === `#app=${first}`);
    await page.getByRole("button", { name: /^Application Thesis/ }).waitFor({ state: "detached" });
    assert.equal(await ready(page), first);
    await menu(page).click();
    await page.getByRole("menuitem", { name: /^Thesis/ }).waitFor();
    await shot(page, "two-applications");
    // what opened last opens again, without an ID too
    const later = await ann.newPage();
    await later.goto(origin);
    assert.equal(await ready(later), first);
    await later.goto(`${origin}#app=${second}`);
    await later.getByRole("button", { name: /^Application Thesis/ }).waitFor();
    console.log("   the menu and the address switch between them");

    const other = await bob.newPage();
    await other.goto(`${origin}#app=${second}`);
    await other.getByRole("button", { name: "Start on This Server" }).click();
    await other.getByText("You don't have access to this workspace").waitFor();
    await other.getByRole("button", { name: "Open My Own Workspace" }).click();
    assert.ok(![first, second].includes(await ready(other)));
    console.log("   somebody else's ID opens nothing of theirs");

    // `later` shows the second one, which its owner deletes here: to restore it, then for good
    await page.keyboard.press("Escape");
    await page.goto(`${origin}#app=${second}`);
    await page.getByRole("button", { name: /^Application Thesis/ }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await shot(page, "delete");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL((url) => url.hash === `#app=${first}`);
    await later
      .getByText(/access (ended|to this)/i)
      .first()
      .waitFor();
    await menu(page).click();
    await page.getByRole("menuitem", { name: /^Deleted Applications \(1\)/ }).click();
    await shot(page, "deleted");
    await page.getByRole("button", { name: "Restore" }).click();
    await page.getByRole("button", { name: /^Application Thesis/ }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.getByRole("button", { name: "Delete for Good" }).click();
    await page.waitForURL((url) => url.hash === `#app=${first}`);
    await ready(page);
    // the last one too: a new one opens in its place
    await menu(page).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL((url) => !!ID.exec(url.hash) && !url.hash.endsWith(first));
    await ready(page);
    console.log("   deleted, restored, deleted for good; and another one opens in its place");

    // the visitor turns out to be ann on another browser: a passkey of hers says so
    await page.bringToFront(); // a browser asks for a passkey in front only
    await page.keyboard.press("Escape");
    const made = await authenticator(page);
    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "You", exact: true }).first().click();
    await page.getByRole("button", { name: "Add a Passkey…" }).click();
    await page.getByText(/^Added in /).waitFor();
    await page.keyboard.press("Escape");
    const theirs = await menu(other).innerText();
    const phone = await authenticator(other);
    for (const credential of await made.held()) await phone.add(credential);
    await other.keyboard.press("Control+,");
    await other.getByRole("button", { name: "You", exact: true }).first().click();
    const signIn = other.getByRole("button", { name: "Sign In with a Passkey" });
    await signIn.waitFor();
    await shot(other, "visitor");
    await signIn.click();
    const added = other.getByRole("dialog", { name: "You are signed in" });
    await added.getByText(theirs.trim()).waitFor();
    await shot(other, "added");
    await added.getByRole("button", { name: "Close" }).first().click();
    await menu(other).click();
    assert.equal(await other.locator("[data-application]").count(), 2);
    await other.keyboard.press("Escape");
    console.log("   a visitor who signs in as her brings their application");

    // what the two used, in her settings
    await other.keyboard.press("Control+,");
    await other.getByRole("button", { name: "Storage and use", exact: true }).first().click();
    await other.getByRole("cell", { name: theirs.trim() }).waitFor();
    assert.match(await other.getByRole("dialog").innerText(), /Storage now\s+[\d.,]+ [kM]B/);
    await shot(other, "use");
    console.log("   her settings say what each application used");
  } finally {
    await ann.close();
    await bob.close();
    server.close();
    await h.close();
  }
}
