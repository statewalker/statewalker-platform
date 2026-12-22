// The PeerShare application in Chromium (statewalker/statewalker-platform#326; sandclaw's
// peershare.app e2e-browser scenario, on the platform). Dirk and Claudia are two browser contexts,
// each with their own runtime on this process's server. Everything around them is real: a relay,
// Dirk's local proxy and app (with a WebSocket), and the session shell on `ps-<name>.localhost`.
// Dirk shares his app from the Sharer view and invites Claudia. She opens the Invite while he is
// away and is told so; once he is back she joins it, and his app shows in a session origin of its own; its WebSocket comes back over the mesh.
// Dirk sees her, revokes her, and she is told.

import { createServer } from "node:http";
import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { circuitRelayServer } from "@libp2p/circuit-relay-v2";
import { generateKeyPair } from "@libp2p/crypto/keys";
import { identify } from "@libp2p/identify";
import { webSockets } from "@libp2p/websockets";
import { createBridge, listenLoopback } from "@statewalker/httpeers-share/bridge";
import { createLibp2p } from "libp2p";
import type { Browser, Page } from "playwright-core";
import { WebSocketServer } from "ws";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

const expect = (what: string, value: unknown, ok: boolean) => {
  if (!ok) throw new Error(`${what}: ${JSON.stringify(value)}`);
};

const APP = "org.statewalker.app.peershare";
const PEERSHARE = "org.statewalker.peershare";

/** A circuit relay on the loopback, over WebSockets: what every peer reaches the mesh through. */
async function startRelay() {
  const node = await createLibp2p({
    privateKey: await generateKeyPair("Ed25519"),
    addresses: { listen: ["/ip4/127.0.0.1/tcp/0/ws"] },
    transports: [webSockets()],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()],
    services: { identify: identify(), relay: circuitRelayServer() },
  });
  const addr = node
    .getMultiaddrs()
    .map(String)
    .find((a) => a.includes("/ws/"));
  if (!addr) throw new Error("the relay has no ws address");
  return { addr, stop: () => node.stop() };
}

/** Dirk's app: a page whose script opens a WebSocket to its own host and shows what it says. */
async function startApp() {
  let down = false;
  const server = createServer((_req, res) => {
    if (down) return void res.destroy();
    res
      .writeHead(200, { "content-type": "text/html" })
      .end(
        `<!doctype html><html><head><title>Dirk's app</title></head><body><h1>Dirk's app</h1>` +
          `<p id="live">waiting</p><script>const ws = new WebSocket("ws://" + location.host + "/live");` +
          `ws.onmessage = (e) => { document.getElementById("live").textContent = e.data; };</script></body></html>`,
      );
  });
  const wss = new WebSocketServer({ server });
  wss.on("connection", (socket, req) => socket.send(`live ${req.url}`));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return {
    origin: `http://127.0.0.1:${port}`,
    /** It hangs up on every request, as a crashed app does, until told otherwise. */
    down: (on: boolean) => {
      down = on;
    },
    close: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        server.close(() => r());
      }),
  };
}

const call = (tab: Page, runtime: string, command: string, args: object = {}) =>
  tab.evaluate(
    ([runtime, command, args]) =>
      (window as Json).pm.call("runtime", runtime, "run", command, args),
    [runtime, command, args] as const,
  );

/** Every Service row lays out the same way: its actions below its name, target and health, at the
 * row's left, whether or not it has Make default (statewalker-platform#349). */
async function servicesAligned(sharer: ReturnType<Page["getByTestId"]>) {
  const rows = sharer.locator("li").filter({ has: sharer.page().getByTestId("service-health") });
  await rows.nth(1).waitFor();
  const boxes = [];
  for (const row of await rows.all()) {
    const [info, actions] = await Promise.all([
      row.locator(":scope > div").nth(0).boundingBox(),
      row.locator(":scope > div").nth(1).boundingBox(),
    ]);
    if (!info || !actions) throw new Error("a Service row is not drawn");
    boxes.push({ info, actions });
  }
  for (const { info, actions } of boxes) {
    expect(
      "a Service's actions below its details",
      actions.y,
      actions.y >= info.y + info.height - 1,
    );
    expect("a Service's actions at its left", actions.x, Math.abs(actions.x - info.x) <= 1);
  }
}

export async function peershareChecks(
  browser: Browser,
  shots: string,
  serve: (port: number) => Promise<{
    close(): void;
    api(runtime: string, method: string, ...args: unknown[]): Promise<Json>;
  }>,
) {
  console.log(
    "\nThe PeerShare application: a Service shared over the mesh, in a session origin of its own (#326)",
  );
  const PORT = 8794;
  const origin = `http://127.0.0.1:${PORT}`;
  const TOKEN = "peershare-e2e";
  const relay = await startRelay();
  const bridge = await listenLoopback(createBridge({ token: TOKEN, allowedOrigins: [origin] }));
  const app = await startApp();
  const server = await serve(PORT);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    for (const [user, runtime] of [
      ["alice", "alice/peershare"],
      ["claudia", "claudia/peershare"],
    ] as const) {
      await server.api("runtime", runtime, "create", {
        id: runtime,
        owner: user,
        application: APP,
      });
      await server.api("runtime", runtime, "run", "system.workbench/set-setting", {
        key: `${PEERSHARE}/relay`,
        value: relay.addr,
      });
    }

    // Dirk: his local proxy's address and key in this browser, as a pairing link would leave them
    const [dirkContext, claudiaContext] = contexts as [(typeof contexts)[0], (typeof contexts)[0]];
    await dirkContext.addInitScript(
      ([url, key]) => localStorage.setItem("peershare:proxy", JSON.stringify({ url, key })),
      [bridge.origin, TOKEN],
    );
    const dirk = await dirkContext.newPage();
    dirk.on("pageerror", (e) => console.log("dirk's page error:", e.message));
    await dirk.goto(`${origin}/?host=server&runtime=alice/peershare&app=${APP}`);
    await dirk.evaluate(() => (window as Json).pm.booted);
    await call(dirk, "alice/peershare", `${PEERSHARE}/set-name`, { name: "Dirk" });
    await call(dirk, "alice/peershare", `${PEERSHARE}/add-service`, {
      name: "App",
      kind: "bridged",
      target: app.origin,
    });
    await call(dirk, "alice/peershare", `${PEERSHARE}/show`);
    const sharer = dirk.getByTestId("peershare-sharer");
    await sharer
      .getByTestId("sharing-state")
      .filter({ hasText: /^Sharing$/ })
      .waitFor({ timeout: 30_000 });
    await sharer
      .getByTestId("service-health")
      .filter({ hasText: "Working" })
      .waitFor({ timeout: 30_000 });
    console.log("   Dirk shares from his Sharer view; his app works through his local proxy");
    await call(dirk, "alice/peershare", `${PEERSHARE}/add-service`, {
      name: "Admin",
      kind: "bridged",
      target: "http://localhost:9",
    });
    await servicesAligned(sharer);
    console.log(
      "   each Service's actions sit in one place, below its name, Make default or not (#349)",
    );
    // the Service form: a mistake keeps it open, and where the Service is follows from its address
    await sharer.getByRole("button", { name: "Share a service" }).click();
    const form = dirk.getByRole("dialog");
    await form.getByLabel("Name").fill("App");
    await form.getByLabel("Address").fill("http://example.org");
    await form.getByRole("button", { name: "Save" }).click();
    await form.getByText("Another service already has this name.").waitFor();
    await form.getByText("A website's address must start with https://.").waitFor();
    await dirk.screenshot({ path: `${shots}/peershare-service-form.png` });
    await form.getByRole("button", { name: "Cancel" }).click();

    // the Invite dialog: whom it is for, then the link and its QR code
    await sharer.getByRole("button", { name: "Invite a guest" }).click();
    const dialog = dirk.getByRole("dialog");
    await dialog.getByLabel("Who is it for?").fill("Claudia");
    await dialog.getByRole("button", { name: "Make the link" }).click();
    const invite = (await dialog.locator("[data-slot=copy-text] code").textContent()) ?? "";
    await dialog.getByRole("img", { name: "QR code of the invite link" }).waitFor();
    await dirk.screenshot({ path: `${shots}/peershare-invite-dialog.png` });
    await dialog.getByRole("button", { name: "Done" }).click();
    expect(
      "the invite opens this page, without Dirk's runtime",
      invite,
      invite.startsWith(`${origin}/?host=server&app=${APP}#join=`),
    );

    // Claudia opens it in her own runtime: her Guest view shows it, and joins only when she says so
    const claudia = await claudiaContext.newPage();
    claudia.on("pageerror", (e) => console.log("claudia's page error:", e.message));
    const link = new URL(invite);
    link.searchParams.set("runtime", "claudia/peershare");
    await claudia.goto(link.href);
    await claudia.evaluate(() => (window as Json).pm.booted);
    expect("the Invite leaves the address bar", claudia.url(), !claudia.url().includes("join="));
    const guest = claudia.getByTestId("peershare-guest");
    await guest.getByText("Dirk invited you to see their services").waitFor({ timeout: 30_000 });
    await claudia.screenshot({ path: `${shots}/peershare-invite.png` });
    // Dirk is away: she is not in, and can try again
    await sharer.getByRole("button", { name: "Stop sharing" }).click();
    await sharer.getByTestId("sharing-state").filter({ hasText: "Sharing is off" }).waitFor();
    await guest.getByRole("button", { name: "Join Dirk" }).click();
    await guest.getByTestId("guest-unreachable").waitFor({ timeout: 60_000 });
    expect("not joined while Dirk is away", true, !(await guest.getByText("Joined Dirk").count()));
    await claudia.screenshot({ path: `${shots}/peershare-unreachable.png` });
    await sharer.getByRole("button", { name: "Start sharing" }).click();
    await sharer
      .getByTestId("sharing-state")
      .filter({ hasText: /^Sharing$/ })
      .waitFor({ timeout: 30_000 });
    await guest.getByRole("button", { name: "Try again" }).click();
    await guest.getByText("Joined Dirk").waitFor({ timeout: 60_000 });
    console.log("   Claudia sees the Invite, is told Dirk is away, and joins once he is back");
    const frame = guest.getByTestId("service-frame");
    await frame.waitFor({ timeout: 30_000 });
    const src = (await frame.getAttribute("src")) ?? "";
    expect(
      "the app's session origin",
      src,
      /^http:\/\/ps-[a-z2-7]{26}\.localhost:8794\/$/.test(src),
    );
    const inside = claudia.frameLocator('[data-testid="service-frame"]');
    await inside.getByRole("heading", { name: "Dirk's app" }).waitFor({ timeout: 30_000 });
    await inside.locator("#live").filter({ hasText: "live /live" }).waitFor({ timeout: 30_000 });
    // the session origin is not the page's: its storage and the page's are apart
    const shared = await frame.evaluate((f: HTMLIFrameElement) => {
      try {
        return Boolean(f.contentWindow?.document);
      } catch {
        return false;
      }
    });
    expect("the page cannot reach into the session", shared, shared === false);
    console.log(
      `   Claudia joins; Dirk's app shows on ${new URL(src).origin}, its WebSocket over the mesh`,
    );

    await dirk.screenshot({ path: `${shots}/peershare-sharer.png` });
    await claudia.screenshot({ path: `${shots}/peershare-guest.png` });

    // Dirk pauses his app: her tab stays and says so; then he shares it again
    await sharer.getByRole("button", { name: "Pause", exact: true }).first().click();
    await guest.getByText("Dirk paused App").waitFor({ timeout: 30_000 });
    await claudia.screenshot({ path: `${shots}/peershare-paused.png` });
    // it comes back while his app is down: she is told which of the two is missing, and tries again
    app.down(true);
    await sharer.getByRole("button", { name: "Resume", exact: true }).click();
    await guest.getByText("App isn't answering").waitFor({ timeout: 30_000 });
    await claudia.screenshot({ path: `${shots}/peershare-service-down.png` });
    app.down(false);
    await guest.getByRole("button", { name: "Try again" }).click();
    await inside.getByRole("heading", { name: "Dirk's app" }).waitFor({ timeout: 30_000 });
    // he stops sharing: she is told, and is back by herself when he starts again
    await sharer.getByRole("button", { name: "Stop sharing" }).click();
    await sharer.getByTestId("sharing-off").waitFor({ timeout: 10_000 });
    await sharer.getByTestId("guests").getByText("Away").waitFor({ timeout: 10_000 });
    await claudia.getByText(/reconnects by itself/).waitFor({ timeout: 60_000 });
    await claudia.waitForTimeout(500); // the toast slides in
    await claudia.screenshot({ path: `${shots}/peershare-offline.png` });
    await sharer.getByRole("button", { name: "Start sharing" }).click();
    await guest
      .getByTestId("guest-link")
      .filter({ hasText: "Connected" })
      .waitFor({ timeout: 90_000 });
    console.log(
      "   Claudia is told when the app is paused, when it is down and when Dirk is away, and is back after",
    );

    // Dirk sees her, and revokes her: she is told
    const guests = sharer.getByTestId("guests");
    await guests.getByText("Online").waitFor({ timeout: 30_000 });
    await guests.getByText("Claudia").waitFor({ timeout: 10_000 });
    await guests.scrollIntoViewIfNeeded();
    await dirk.screenshot({ path: `${shots}/peershare-guests.png` });
    await guests.getByRole("button", { name: "Revoke" }).click();
    await dirk
      .getByRole("alertdialog", { name: "Revoke Claudia?" })
      .getByRole("button", { name: "Revoke" })
      .click();
    await guests.getByText("Revoked by you").waitFor({ timeout: 10_000 });
    await guest
      .getByTestId("guest-stage")
      .filter({ hasText: "Dirk ended your access" })
      .waitFor({ timeout: 30_000 });
    console.log("   Dirk sees Claudia online, revokes her, and her page says so");
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    server.close();
    await app.close();
    await bridge.close();
    await relay.stop();
  }
}
