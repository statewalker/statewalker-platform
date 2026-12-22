// What the page holds for the two views, on a real mesh on Node: the Sharer page serves the
// Services the runtime gives it and starts its hub; the Guest page joins its Invite, reads the
// catalog, and opens each Service in a session whose every request goes over the mesh.

import { createServer } from "node:http";
import { decodeInvite } from "@statewalker/httpeers-share";
import { createBridge, type Listening, listenLoopback } from "@statewalker/httpeers-share/bridge";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GuestPage, type MeshFactory, SharerPage } from "../client/page.js";
import type { SharedService } from "../src/api.js";
import { meshFor, startRelay } from "./support/mesh.js";

let relay: Awaited<ReturnType<typeof startRelay>>;
let site: { origin: string; close(): Promise<void> };
let bridge: Listening;
const stops: Array<() => Promise<unknown>> = [];

beforeAll(async () => {
  relay = await startRelay();
  // the local proxy, and an app on this machine it reaches
  bridge = await listenLoopback(
    createBridge({ token: "k", allowedOrigins: ["http://localhost:8795"] }),
  );
  const server = createServer((req, res) =>
    req.url === "/gone"
      ? res.destroy()
      : res
          .writeHead(200, { "content-type": "text/html" })
          .end(`<html><head></head>${req.url}</html>`),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address() as { port: number };
  site = {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}, 30_000);

afterAll(async () => {
  for (const stop of stops.reverse()) await stop().catch(() => {});
  await relay?.stop();
  await site?.close();
  await bridge?.close();
});

const meshes = new Map<string, ReturnType<typeof meshFor>>();
const makeMesh: MeshFactory = (user, settings) => {
  let mesh = meshes.get(user);
  if (!mesh) {
    mesh = { ...meshFor(settings.relayAddrs[0] as string), invitePage: "http://localhost:8795/" };
    meshes.set(user, mesh);
  }
  return mesh;
};
const win = {
  localStorage: { getItem: () => null, setItem: () => {} },
  location: { pathname: "/", search: "", hash: "" },
  history: { replaceState: () => {} },
};

const app = (target: string): SharedService => ({
  id: "app",
  name: "App",
  kind: "bridged",
  target,
  enabled: true,
  isDefault: true,
});

test("without a relay nothing starts; with one, the Sharer shares the runtime's Services", async () => {
  const sharer = new SharerPage("dirk", makeMesh, win, { url: bridge.origin, key: "k" });
  stops.push(() => sharer.stop());
  sharer.update([app(site.origin)], "Dirk", { relayAddrs: [], invitePage: "" });
  expect(sharer.ready).toBe(false);
  await sharer.start();
  expect(sharer.getSnapshot().sharing.sharing).toBe(false);

  sharer.update([app(site.origin)], "Dirk", { relayAddrs: [relay.addr], invitePage: "" });
  await sharer.start();
  expect(sharer.getSnapshot()).toMatchObject({ sharing: { sharing: true }, starting: false });
  // the first request through the proxy checked it
  await expect.poll(() => sharer.getSnapshot().proxyStatus).toBe("ok");
  await sharer.invite();
  const invite = sharer.getSnapshot().invite?.url ?? "";
  expect(invite).toMatch(/^http:\/\/localhost:8795\/#join=/);

  // Claudia's page
  const opened: string[] = [];
  let handler: ((r: Request) => Promise<Response>) | undefined;
  const guest = new GuestPage("claudia", makeMesh, async (serviceId, h) => {
    opened.push(serviceId);
    handler = h;
    return { url: () => `http://ps-${serviceId}.localhost:8795/`, close: async () => {} };
  });
  stops.push(() => guest.close());
  guest.update({ relayAddrs: [], invitePage: "" });
  await guest.join(invite);
  expect(guest.getSnapshot()).toMatchObject({
    guest: { stage: "joined", sharerName: "Dirk" },
    services: [{ id: "app", name: "App", isDefault: true, paused: false }],
  });
  guest.open("app");
  await expect.poll(() => guest.getSnapshot().sessions.app).toBe("http://ps-app.localhost:8795/");
  expect(opened).toEqual(["app"]);
  // the session's requests go over the mesh to Dirk's page, through the proxy, to the site
  const res = await (handler as (r: Request) => Promise<Response>)(
    new Request("http://ps-app.localhost:8795/hello"),
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("<html><head></head>/hello</html>");
  expect(sharer.getSnapshot().health.app?.health).toBe("ok");

  // the app hangs up: a page that does not come says the Service is down, not that Dirk is away
  const ask = (accept: string) =>
    (handler as (r: Request) => Promise<Response>)(
      new Request("http://ps-app.localhost:8795/gone", { headers: { accept } }),
    );
  await ask("image/png");
  expect(guest.getSnapshot().down).toEqual([]);
  await ask("text/html");
  expect(guest.getSnapshot()).toMatchObject({ down: ["app"], guest: { stage: "joined" } });
  guest.tryAgain("app");
  expect(guest.getSnapshot().down).toEqual([]);

  // down, then paused and resumed: the Service is asked again, not taken for down
  await ask("text/html");
  expect(guest.getSnapshot().down).toEqual(["app"]);
  const settings = { relayAddrs: [relay.addr], invitePage: "" };
  sharer.update([{ ...app(site.origin), enabled: false }], "Dirk", settings);
  await expect.poll(() => guest.getSnapshot().services[0]?.paused, { timeout: 20_000 }).toBe(true);
  expect(guest.getSnapshot().down).toEqual([]);
  sharer.update([app(site.origin)], "Dirk", settings);
  await expect.poll(() => guest.getSnapshot().services[0]?.paused, { timeout: 20_000 }).toBe(false);
  expect(guest.getSnapshot().down).toEqual([]);

  // down, then Dirk is away and back: asked again too
  await ask("text/html");
  expect(guest.getSnapshot().down).toEqual(["app"]);
  await sharer.stop();
  const stage = () => guest.getSnapshot().guest.stage;
  await expect.poll(stage, { timeout: 40_000 }).toBe("machine-offline");
  await sharer.start();
  await expect.poll(stage, { timeout: 40_000 }).toBe("joined");
  expect(guest.getSnapshot().down).toEqual([]);

  // Dirk sees Claudia; Close session ends her sessions and leaves
  await expect.poll(() => sharer.getSnapshot().guests.length).toBe(1);
  await guest.close();
  expect(guest.getSnapshot()).toMatchObject({ guest: { stage: "no-link" }, sessions: {} });
  await expect.poll(() => sharer.getSnapshot().guests[0]?.status).toBe("left");
}, 90_000);

test("an Invite is joined only when the Guest says so; an absent Sharer is not a joined one", async () => {
  const settings = { relayAddrs: [relay.addr], invitePage: "" };
  const sharer = new SharerPage("dora", makeMesh, win, { url: bridge.origin, key: "k" });
  stops.push(() => sharer.stop());
  sharer.update([app(site.origin)], "Dora", settings);
  await sharer.start();
  await sharer.invite();
  const link = sharer.getSnapshot().invite?.url ?? "";
  const guest = new GuestPage("eve", makeMesh, () => Promise.reject(new Error("not opened")));
  stops.push(() => guest.close());
  guest.update(settings);

  // opened: Eve sees who invites her, and Dora sees nobody
  await guest.offer(link);
  expect(guest.getSnapshot()).toMatchObject({
    guest: { stage: "invite", sharerName: "Dora" },
    entry: { link, sharerName: "Dora", returning: false },
    busy: false,
  });
  expect(sharer.getSnapshot().guests).toEqual([]);

  // declined: nothing is kept, and the Invite is still good
  guest.decline();
  expect(guest.getSnapshot().guest).toEqual({ stage: "declined", sharerName: "Dora" });
  expect(guest.getSnapshot().entry).toBeUndefined();
  expect(await meshes.get("eve")?.guestStore.load()).toBeUndefined();

  // Dora is away: Eve did not get in, and keeps the Invite to try again
  await sharer.stop();
  await guest.offer(link);
  await guest.enter();
  expect(guest.getSnapshot()).toMatchObject({ guest: { stage: "unreachable" }, entry: { link } });
  await sharer.start();
  await guest.enter();
  expect(guest.getSnapshot().guest).toMatchObject({ stage: "joined", sharerName: "Dora" });
  expect(guest.getSnapshot().entry).toBeUndefined();

  // the page opens again while Dora is away: the saved session is what she tries again
  await sharer.stop();
  const again = new GuestPage("eve", makeMesh, () => Promise.reject(new Error("not opened")));
  stops.push(() => again.close());
  again.update(settings);
  await again.resume();
  expect(again.getSnapshot()).toMatchObject({
    guest: { stage: "unreachable" },
    entry: { sharerName: "Dora", returning: true },
  });
  await sharer.start();
  // the link opened once more lets her straight back in, though it is spent
  await again.offer(link);
  expect(again.getSnapshot().guest.stage).toBe("joined");
}, 90_000);

test("a Guest carries the name its Invite was made for, in every page the Sharer opens", async () => {
  const settings = { relayAddrs: [relay.addr], invitePage: "" };
  const sharer = new SharerPage("gina", makeMesh, win, { url: bridge.origin, key: "k" });
  stops.push(() => sharer.stop());
  sharer.update([app(site.origin)], "Gina", settings);
  await sharer.start();

  // two Invites at once: making the second leaves the first good
  await sharer.invite("Hugo");
  const first = sharer.getSnapshot().invite;
  expect(first).toMatchObject({ guestName: "Hugo", used: false });
  sharer.dismissInvite();
  expect(sharer.getSnapshot().invite).toBeUndefined();
  await sharer.invite("Ines");
  const second = sharer.getSnapshot().invite;
  // the link says nothing of whom it is for
  expect(JSON.stringify(decodeInvite(second?.url ?? ""))).not.toContain("Ines");

  const join = async (user: string, url = "") => {
    const guest = new GuestPage(user, makeMesh, () => Promise.reject(new Error("not opened")));
    stops.push(() => guest.close());
    guest.update(settings);
    await guest.join(url);
    expect(guest.getSnapshot().guest.stage).toBe("joined");
    return guest;
  };
  const names = () =>
    sharer
      .getSnapshot()
      .guests.map((g) => `${g.name}: ${g.status}`)
      .sort();
  await join("hugo", first?.url);
  await expect.poll(names).toEqual(["Hugo: online"]);
  expect(sharer.getSnapshot().invite?.used).toBe(false); // the dialog shows Ines's
  const ines = await join("ines", second?.url);
  await expect.poll(names).toEqual(["Hugo: online", "Ines: online"]);
  expect(sharer.getSnapshot().invite?.used).toBe(true);

  const joined = () => sharer.getSnapshot().guests.find((g) => g.name === "Hugo")?.joinedAt;
  const joinedAt = joined();
  expect(Date.now() - (joinedAt ?? 0)).toBeLessThan(60_000);

  // Ines leaves: she is still named. Sharing again names Hugo as before.
  await ines.close();
  await expect.poll(names).toEqual(["Hugo: online", "Ines: left"]);
  await sharer.stop();
  // off: the Guests are still there, and none is online
  expect(names()).toEqual(["Hugo: away", "Ines: left"]);
  await sharer.start();
  expect(sharer.getSnapshot().guests.map((g) => g.name)).toEqual(["Hugo"]);
  // and he joined when he did, not when the sharing started again
  expect(joined()).toBe(joinedAt);
}, 90_000);

test("this machine is not reached before the Sharer knows why the browser asks", async () => {
  let calls = 0;
  const fetcher: typeof fetch = (...a) => {
    calls++;
    return fetch(...a);
  };
  const proxy = { url: bridge.origin, key: "k" };
  const sharer = new SharerPage("lena", makeMesh, win, proxy, fetcher, async () => true);
  sharer.update([app(site.origin)], "Lena", { relayAddrs: [], invitePage: "" });
  await expect.poll(() => sharer.getSnapshot().asksLocalNetwork).toBe(true);
  await new Promise((r) => setTimeout(r, 100));
  // nothing asked, and nothing said to be out of reach
  expect(calls).toBe(0);
  expect(sharer.getSnapshot()).toMatchObject({ proxyStatus: "unchecked", health: {} });

  sharer.connectProxy();
  expect(sharer.getSnapshot().asksLocalNetwork).toBe(false);
  await expect.poll(() => sharer.getSnapshot().proxyStatus).toBe("ok");
  await expect.poll(() => sharer.getSnapshot().health.app?.health).toBe("ok");
});

test("a link that is no Invite is said so, and offers nothing to join", async () => {
  const guest = new GuestPage("mallory", makeMesh, () => Promise.reject(new Error("not opened")));
  guest.update({ relayAddrs: [relay.addr], invitePage: "" });
  await guest.offer("http://localhost:8795/#nothing");
  expect(guest.getSnapshot().error).toMatch(/not a PeerShare invite/);
  expect(guest.getSnapshot().entry).toBeUndefined();
});
