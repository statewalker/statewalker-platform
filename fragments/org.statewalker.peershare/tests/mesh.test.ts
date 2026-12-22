// The mesh in the page (sandclaw's peershare.share M3–M9 tests): Dirk shares his app as the hub of
// his own mesh, Claudia joins with his Invite. Everything around them is real: a relay, the local
// proxy (httpeers-share's Bridge) and an app with a WebSocket, on Node.

import { createServer } from "node:http";
import { memoryStorage } from "@statewalker/httpeers-hub";
import type { TunnelSocket } from "@statewalker/httpeers-share";
import { createBridge, type Listening, listenLoopback } from "@statewalker/httpeers-share/bridge";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { GuestSession } from "../client/mesh/guest.js";
import { upstreamKinds } from "../client/mesh/kinds.js";
import { SharedServices } from "../client/mesh/services.js";
import { SharerHub } from "../client/mesh/sharing.js";
import type { MeshInit } from "../client/mesh/types.js";
import type { SharedService } from "../src/api.js";
import { memoryKeyStore, meshFor, startRelay } from "./support/mesh.js";

const TOKEN = "peershare-platform";
let relay: Awaited<ReturnType<typeof startRelay>>;
let bridge: Listening;
let app: { origin: string; close(): Promise<void> };
const stops: Array<() => Promise<unknown> | unknown> = [];

beforeAll(async () => {
  relay = await startRelay();
  bridge = await listenLoopback(
    createBridge({ token: TOKEN, allowedOrigins: ["http://localhost:8795"] }),
  );
  const server = createServer((req, res) => {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ app: "dirk", path: req.url }));
  });
  // Dirk's app has a live channel too (a dev server's hot reload, a chat).
  const wss = new WebSocketServer({ server, handleProtocols: (p) => [...p][0] ?? false });
  wss.on("connection", (socket, req) => {
    socket.send(`hello ${req.url} ${socket.protocol}`);
    socket.on("message", (data) => socket.send(`echo ${data}`));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("no address");
  app = {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((r) => {
        for (const c of wss.clients) c.terminate();
        server.close(() => r());
      }),
  };
}, 30_000);

afterAll(async () => {
  for (const stop of stops.reverse()) await Promise.resolve(stop()).catch(() => {});
  await relay?.stop();
  await bridge?.close();
  await app?.close();
});

const service = (id: string, target: string, isDefault = true): SharedService => ({
  id,
  name: id,
  kind: "bridged",
  target,
  enabled: true,
  isDefault,
});

/** Dirk's page: his Services and his hub, over `mesh` (his browser's stores). */
function sharer(mesh: MeshInit, services: SharedService[], name = "Dirk") {
  let changes = 0;
  const kinds = upstreamKinds(() => ({ base: bridge.origin, token: TOKEN }));
  const table = new SharedServices(
    kinds,
    () => name,
    () => changes++,
  );
  table.set(services);
  const hub = new SharerHub(
    mesh,
    table.mount(),
    () => name,
    () => changes++,
  );
  stops.push(() => hub.stop());
  return { table, hub, changes: () => changes };
}

/** A Guest's page: its own stores. */
function guest(mesh: MeshInit = meshFor(relay.addr)) {
  const states: string[] = [];
  const session: GuestSession = new GuestSession(mesh, () => {
    const step = session?.state().connecting;
    if (step && states.at(-1) !== step) states.push(step);
  });
  stops.push(() => session.leave());
  return { session, mesh, steps: states };
}

describe("Dirk shares, Claudia joins", () => {
  let dirk: ReturnType<typeof sharer>;
  beforeAll(async () => {
    dirk = sharer(meshFor(relay.addr), [service("app", app.origin)]);
    expect(await dirk.hub.start()).toMatchObject({ sharing: true });
  }, 60_000);

  const newestGuest = () =>
    dirk.hub
      .guests()
      .filter((g) => g.status === "online" || g.status === "away")
      .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0))
      .at(-1)?.peerId as string;
  const statusOf = (peerId: string) => dirk.hub.guests().find((g) => g.peerId === peerId)?.status;

  it("the page tests each Service through the upstream Guests use", async () => {
    await expect.poll(() => dirk.table.healthOf("app")?.health).toBe("ok");
    const broken = sharer(meshFor(relay.addr), [service("gone", "http://127.0.0.1:1")]);
    await expect.poll(() => broken.table.healthOf("gone")?.health).toBe("down");
    expect(broken.table.healthOf("gone")?.cause).toBe("service-down");
    // without the local proxy's settings, the proxy is what is down
    const kinds = upstreamKinds(() => undefined);
    const unset = new SharedServices(kinds, () => "Dirk");
    unset.set([service("app", app.origin)]);
    await expect.poll(() => unset.healthOf("app")?.cause).toBe("bridge-down");
    broken.table.set([{ ...service("gone", "http://127.0.0.1:1"), enabled: false }]);
    await expect.poll(() => broken.table.healthOf("gone")?.health).toBe("disabled");
  });

  it("Claudia joins with Dirk's link, sees his Services and reaches his app through the mesh and the proxy", async () => {
    const { url, expiresAt } = await dirk.hub.invite();
    expect(url.startsWith("http://localhost:8795/#")).toBe(true);
    expect(expiresAt).toBeGreaterThan(Date.now());
    const claudia = guest();
    expect(await claudia.session.join(url)).toMatchObject({ stage: "joined", sharerName: "Dirk" });
    // while it joined, its state said where it was
    expect(claudia.steps).toEqual(["relay", "direct", "joining"]);
    expect(claudia.session.state().connecting).toBeUndefined();
    expect(await claudia.session.catalog()).toEqual([
      { id: "app", name: "app", isDefault: true, paused: false },
    ]);
    const res = await claudia.session.fetchService("app", new Request("http://service/hello?x=1"));
    expect(await res.json()).toEqual({ app: "dirk", path: "/hello?x=1" });
    // Dirk sees her, without asking
    await expect.poll(() => dirk.hub.guests().length).toBeGreaterThan(0);
  }, 60_000);

  it("the same link a second time: invite-used", async () => {
    const { url } = await dirk.hub.invite();
    await guest().session.join(url);
    expect(await guest().session.join(url)).toMatchObject({ stage: "invite-used" });
  }, 60_000);

  it("Revoke: her next request is refused, and she is told within a heartbeat; her identity is forgotten", async () => {
    const claudia = guest();
    await claudia.session.join((await dirk.hub.invite()).url);
    const fetchApp = () => claudia.session.fetchService("app", new Request("http://service/"));
    expect((await fetchApp()).status).toBe(200);
    const peerId = newestGuest();
    dirk.hub.revoke(peerId);
    expect(statusOf(peerId)).toBe("revoked");
    await expect
      .poll(() => claudia.session.state().stage, { timeout: 15_000, interval: 250 })
      .toBe("revoked");
    expect(await claudia.mesh.guestStore.load()).toBeUndefined();
  }, 60_000);

  it("closing the tab keeps her identity: a new page resumes without the Invite", async () => {
    const mesh = meshFor(relay.addr);
    const tab = guest(mesh);
    await tab.session.join((await dirk.hub.invite()).url);
    await tab.session.leave();
    const again = guest(mesh);
    expect(await again.session.resume()).toMatchObject({ stage: "joined", sharerName: "Dirk" });
    expect(await again.session.catalog()).toHaveLength(1);
  }, 60_000);

  it("Close session forgets her: nothing to resume, Dirk sees she left, and the link is spent", async () => {
    const tab = guest();
    const { url } = await dirk.hub.invite();
    const before = new Set(dirk.hub.guests().map((g) => g.peerId));
    await tab.session.join(url);
    const peerId = dirk.hub.guests().find((g) => !before.has(g.peerId))?.peerId as string;
    expect(peerId).toBeDefined();
    expect(await tab.session.closeSession()).toEqual({ stage: "no-link" });
    expect(statusOf(peerId)).toBe("left");
    expect(await tab.session.resume()).toEqual({ stage: "no-link" });
    expect(await tab.session.join(url)).toMatchObject({ stage: "invite-used" });
  }, 60_000);

  it("her WebSocket reaches Dirk's app through the mesh, Dirk's page and the proxy; Revoke ends it", async () => {
    const claudia = guest();
    const before = new Set(dirk.hub.guests().map((g) => g.peerId));
    await claudia.session.join((await dirk.hub.invite()).url);
    const peerId = dirk.hub.guests().find((g) => !before.has(g.peerId))?.peerId as string;
    const socket = claudia.session.openSocket("app", "/live?x=1", ["vite-hmr"]);
    const next = (s: TunnelSocket) =>
      new Promise<unknown>((r) => {
        s.onmessage = (e) => r(e.data);
      });
    expect(await next(socket)).toBe("hello /live?x=1 vite-hmr");
    const reply = next(socket);
    socket.send("ping");
    expect(await reply).toBe("echo ping");
    expect(socket.protocol).toBe("vite-hmr");
    const closed = new Promise<unknown>((r) => {
      socket.onclose = r;
    });
    dirk.hub.revoke(peerId);
    await expect(
      Promise.race([closed, new Promise((_, no) => setTimeout(no, 10_000, "still open"))]),
    ).resolves.toBeDefined();
  }, 60_000);
});

describe("Dirk stops, and comes back after a reload", () => {
  it("Claudia sees machine-offline without a request of hers, then is back in with no new Invite, and sees what is new", async () => {
    const mesh: MeshInit = {
      ...meshFor(relay.addr),
      sharerKey: memoryKeyStore(),
      hubStorage: memoryStorage(),
    };
    const before = sharer(mesh, [service("app", app.origin)]);
    await before.hub.start();
    const claudia = guest();
    await claudia.session.join((await before.hub.invite()).url);
    const stage = () => claudia.session.state().stage;
    const poll = { timeout: 20_000, interval: 250 };

    await before.hub.stop();
    await expect.poll(stage, poll).toBe("machine-offline");

    // the page opens again: the same key and hub storage, the same mesh
    const after = sharer(mesh, [service("app", app.origin)]);
    await after.hub.start();
    await expect.poll(stage, poll).toBe("joined");

    const version = claudia.session.state().catalogVersion ?? 0;
    after.table.set([service("app", app.origin), service("wiki", app.origin, false)]);
    await expect
      .poll(() => claudia.session.state().catalogVersion ?? 0, poll)
      .toBeGreaterThan(version);
    expect((await claudia.session.catalog()).map((s) => s.name)).toEqual(["app", "wiki"]);
  }, 90_000);
});
