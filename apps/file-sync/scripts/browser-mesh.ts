// Two peers share a folder on the browser host (statewalker/statewalker-root#861's acceptance;
// statewalker/statewalker-platform#369): Alice's and Bob's runtimes each in their own tab (CellB
// in the tab's worker, two browser contexts), on one HTTPeers mesh through a real circuit relay on
// the loopback. This runner is the mesh's hub: it signs each tab's membership for the key it
// gives the tab, in the mesh configuration beside the build (`?mesh=mesh-<user>.json`, which the
// page passes on to its worker). Everything a person does goes through the pages: Alice shares a
// folder from her Sync view, Bob pastes the link into his and joins; each one's change reaches the
// other, seen in their explorer. Files are written through each tab's runtime as its user.

import { writeFileSync } from "node:fs";
import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { circuitRelayServer } from "@libp2p/circuit-relay-v2";
import { identify } from "@libp2p/identify";
import { webSockets } from "@libp2p/websockets";
import { servePage } from "@statewalker/devkit.app.node/hosts";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { encodeKey, generateKey, peerIdOf } from "@statewalker/httpeers-libp2p";
import { WriteFile } from "@statewalker/system.files/api";
import { createLibp2p } from "libp2p";
import type { Browser, Page } from "playwright-core";
import { app, root } from "./build.ts";
import { field, press, seen } from "./file-sync.ts";

const PORT = 8795;

/** A circuit relay on the loopback, over WebSockets: how two tabs reach each other. */
async function startRelay() {
  const node = await createLibp2p({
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

/** A tab's place on the mesh, written beside the build: its key, the relay, its membership. */
async function meshConfig(
  user: string,
  relay: string,
  hub: Awaited<ReturnType<typeof generateSigner>>,
) {
  const key = await generateKey();
  const peerId = peerIdOf(key);
  const membership = await mintToken({
    signer: hub,
    sub: peerId,
    roles: ["member"],
    ttlMs: 3_600_000,
  });
  const file = `mesh-${user}.json`;
  writeFileSync(
    `${root}web/build/${file}`,
    JSON.stringify({
      relayAddrs: [relay],
      privateKey: Buffer.from(encodeKey(key)).toString("base64"),
      issuer: hub.mesh,
      membership,
      dev: true,
    }),
  );
  return { peerId, file };
}

async function tab(browser: Browser, user: string, mesh: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`${user}: page error:`, e.message));
  await page.goto(`http://127.0.0.1:${PORT}/?host=browser&runtime=${user}/file-sync&mesh=${mesh}`);
  // biome-ignore lint/suspicious/noExplicitAny: the page's window
  await page.evaluate(() => (window as any).pm.booted);
  await page
    .locator(".dv-tab")
    .filter({ hasText: /^Sync with Another Server$/ })
    .first()
    .waitFor();
  return page;
}

/** Writes a file on the tab's runtime, as its user. */
const write = (page: Page, user: string, uri: string, text: string) =>
  page.evaluate(
    ([name, id, args]) =>
      // biome-ignore lint/suspicious/noExplicitAny: the page's window
      (window as any).pm.call("runtime", name, "run", id, args),
    [`${user}/file-sync`, WriteFile.id, { uri, text }] as const,
  );

export async function browserMeshScenario(browser: Browser, data: string) {
  await app.buildWeb();
  const relay = await startRelay();
  const hub = await generateSigner();
  const alice = await meshConfig("alice", relay.addr, hub);
  const bob = await meshConfig("bob", relay.addr, hub);
  const server = await servePage(app, PORT);
  try {
    console.log("\nTwo tabs, each with its runtime in its worker, on one mesh through a relay");
    const a = await tab(browser, "alice", alice.file);
    const b = await tab(browser, "bob", bob.file);
    await a.getByText(`This device: ${alice.peerId}`).first().waitFor();
    await b.getByText(`This device: ${bob.peerId}`).first().waitFor();
    console.log("   each tab's Sync view names its own peer");

    console.log("Alice shares a folder from her Sync view");
    await write(a, "alice", "resource://notes/trip/.project/manifest.json", '{"name":"Trip"}');
    await write(a, "alice", "resource://notes/trip/plan.md", "# Trip\n\n- tickets\n");
    await field(a, "Folder to share, such as /notes/docs").fill("/notes/trip");
    await field(a, "The other device's id").fill(bob.peerId);
    await press(a, "Share");
    const made = a.getByText(/^httpeers:\/\//).first();
    await made.waitFor();
    const link = (await made.textContent())?.trim() ?? "";

    console.log("Bob joins it from his Sync view, across the relay");
    await field(b, "Share link").fill(link);
    await field(b, "Into a new folder, such as /notes/shared").fill("/notes/trip");
    await press(b, "Join");
    await b.getByText(`/notes/trip ← ${alice.peerId}`).first().waitFor({ timeout: 60_000 });
    await seen(b, "plan.md");
    console.log("   Alice's files are in his explorer");

    console.log("Bob changes a file and syncs; Alice sees it");
    await write(b, "bob", "resource://notes/trip/hotel.md", "# Hotel\n");
    await press(b, "Sync");
    await b.getByText("In sync.").first().waitFor({ timeout: 60_000 });
    await seen(a, "hotel.md");
    console.log("   hotel.md is in Alice's explorer");

    console.log("Alice changes a file; Bob's next sync brings it");
    await write(a, "alice", "resource://notes/trip/budget.md", "# Budget\n");
    await press(b, "Sync");
    await seen(b, "budget.md");
    console.log("   budget.md is in Bob's explorer");
    await b.screenshot({ path: `${data}/file-sync-browser-bob.png` });
  } finally {
    server.close();
    await relay.stop();
  }
}
