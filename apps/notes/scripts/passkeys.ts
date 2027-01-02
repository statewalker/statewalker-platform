// A person's passkey in a real browser (statewalker/statewalker-platform#1074): added in the
// settings, or while taking an invite (statewalker/statewalker-root#1334), it lets a new browser in as
// the same person; a browser that is the only way into the
// name says so once; and once the passkey is removed, it opens nothing. Chromium's virtual
// authenticator answers in place of the person's phone.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import { inviteLink } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite } from "@statewalker/core.sdk/access/tokens";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";
import { app } from "./build.ts";

type Browser = Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>;

export async function passkeyCheck(browser: Browser) {
  console.log("\nA passkey signs a person in on a new browser (platform#1074)");
  const h = localHost(catalog, {
    data: mkdtempSync(`${tmpdir()}/notes-passkeys-`),
    env: { AUTH_DEV: "0" },
  });
  const server = await servePage(app, 0, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const blank = localHost(catalog, {
    data: mkdtempSync(`${tmpdir()}/notes-setup-`),
    env: { AUTH_DEV: "0", AUTH_SETUP: "1", AUTH_OPEN: "1" },
  });
  const newServer = await servePage(app, 0, blank.fetch, async (name, kind, token) => {
    const port = (await blank.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const contexts: { close(): Promise<void> }[] = [];
  /** A browser of its own, with an authenticator; what the page answers it with is `page`. */
  const person = async () => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    contexts.push(context);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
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
    return { page, cdp, authenticatorId };
  };
  type Page = Awaited<ReturnType<typeof person>>["page"];
  const shot = async (page: Page, name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  try {
    // a passkey belongs to a name: localhost, not 127.0.0.1
    const origin = `http://localhost:${(server.address() as AddressInfo).port}/`;
    const laptop = await person();
    const invite = issueInvite(h.env.AUTH_SECRET_KEY as string, "ann");
    await laptop.page.goto(inviteLink(origin, "ann", invite));
    await laptop.page.getByRole("button", { name: "Continue without a Passkey" }).click();
    const told = laptop.page.getByText(/Only this browser opens your name here\. Add/);
    await told.waitFor();
    await shot(laptop.page, "only-key");
    await laptop.page.getByRole("button", { name: "Add One…" }).click();
    await laptop.page.getByText(/Link a second device or add a passkey/).waitFor();
    await laptop.page.getByRole("button", { name: "Add a Passkey…" }).click();
    await laptop.page.getByText(/^Added in /).waitFor();
    assert.equal(await laptop.page.getByText(/Link a second device or add/).count(), 0);
    await shot(laptop.page, "you");
    console.log("   told that this browser is the only way in, then a passkey added");

    // the phone holds the passkey: the new browser asks it
    const { credentials } = await laptop.cdp.send("WebAuthn.getCredentials", {
      authenticatorId: laptop.authenticatorId,
    });
    assert.equal(credentials.length, 1);
    const withPasskey = async (held = credentials) => {
      const fresh = await person();
      for (const credential of held)
        await fresh.cdp.send("WebAuthn.addCredential", {
          authenticatorId: fresh.authenticatorId,
          credential,
        });
      await fresh.page.goto(origin);
      const button = fresh.page.getByRole("button", { name: "Sign In with a Passkey" });
      await button.waitFor();
      return { ...fresh, button };
    };
    const fresh = await withPasskey();
    await shot(fresh.page, "sign-in");
    await fresh.button.click();
    await fresh.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    await fresh.page.reload(); // its own key signs it in now
    await fresh.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    assert.equal(await fresh.page.getByText(/Only this browser opens/).count(), 0);
    console.log("   a new browser signed in with it, and by its own key from then on");

    await laptop.page.getByRole("button", { name: /^Remove the passkey/ }).click();
    await laptop.page.getByRole("button", { name: "Remove the Passkey", exact: true }).click();
    await laptop.page.getByText(/^Added in /).waitFor({ state: "detached" });
    const late = await withPasskey();
    await late.button.click();
    await late.page.getByText("This passkey does not open that name here").waitFor();
    console.log("   once removed, it opens nothing");

    // an invited person makes theirs as they come in
    const bob = await person();
    const bobs = issueInvite(h.env.AUTH_SECRET_KEY as string, "bob");
    await bob.page.goto(inviteLink(origin, "bob", bobs));
    const create = bob.page.getByRole("button", { name: "Create a Passkey" });
    await create.waitFor();
    await shot(bob.page, "invited");
    await create.click();
    await bob.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    const made = await bob.cdp.send("WebAuthn.getCredentials", {
      authenticatorId: bob.authenticatorId,
    });
    assert.equal(made.credentials.length, 1);
    const phone = await withPasskey(made.credentials);
    await phone.button.click();
    await phone.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    console.log("   an invited person made one on arrival, and it opens their name elsewhere");

    // a new server: its first visitor keeps it, and invites the next one from the settings
    const there = `http://localhost:${(newServer.address() as AddressInfo).port}/`;
    const first = await person();
    await first.page.goto(there);
    await first.page.getByLabel("Your name").fill("cleo");
    await shot(first.page, "set-up");
    await first.page.getByRole("button", { name: "Create a Passkey" }).click();
    await first.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    const second = await person();
    await second.page.goto(there);
    await second.page.getByRole("button", { name: "I Have an Invite Link" }).click();
    await second.page.getByLabel("Invite link").waitFor();
    assert.equal(await second.page.getByLabel("Your name").count(), 0);
    await first.page.keyboard.press("Control+,");
    await first.page.getByRole("button", { name: "People" }).first().click();
    await first.page.getByLabel("Invite somebody").fill("dan");
    await first.page.getByRole("button", { name: "Make an Invite Link" }).click();
    await first.page.getByText(/Send this link to dan/).waitFor();
    const given = /http[^\s"<]+#invite=dan\.[\w%=-]+/.exec(
      await first.page.locator("body").innerHTML(),
    )?.[0];
    assert.ok(given, "the link is shown");
    await shot(first.page, "people");
    await second.page.goto("about:blank");
    await second.page.goto(given);
    await second.page.getByText("cleo invites you.").waitFor();
    await second.page.getByRole("button", { name: "Create a Passkey" }).click();
    await second.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    console.log("   the first visitor of a new server keeps it, and invites the next one");

    // it is open (statewalker/statewalker-root#1359): whoever comes starts, and is trusted later
    const visitor = await person();
    await visitor.page.goto(there);
    const begin = visitor.page.getByRole("button", { name: "Start on This Server" });
    await begin.waitFor();
    await shot(visitor.page, "start");
    await begin.click();
    await visitor.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    await visitor.page.reload();
    await visitor.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    await first.page.reload();
    await first.page.getByRole("menuitem", { name: "Menu", exact: true }).waitFor();
    await first.page.keyboard.press("Control+,");
    await first.page.getByRole("button", { name: "People" }).first().click();
    await first.page.getByText("came without an invite").waitFor();
    await first.page.getByRole("button", { name: /^Trust / }).click();
    await shot(first.page, "trust");
    await first.page.getByRole("button", { name: /^Trust [a-z]+-[a-z]+-[a-z0-9]{6}$/ }).click();
    await first.page.getByText("came without an invite").waitFor({ state: "detached" });
    console.log("   somebody without an invite starts there, and its keeper trusts them");
  } finally {
    for (const context of contexts) await context.close();
    server.close();
    newServer.close();
    await h.close();
    await blank.close();
  }
}
