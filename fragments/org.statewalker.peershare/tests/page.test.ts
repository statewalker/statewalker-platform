// What the page holds for the two views, on a real mesh on Node: the Sharer page serves the
// Services the runtime gives it and starts its hub; the Guest page joins its Invite, reads the
// catalog, and opens each Service in a session whose every request goes over the mesh.

import { createServer } from "node:http";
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
    res.writeHead(200, { "content-type": "text/html" }).end(`<html><head></head>${req.url}</html>`),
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

  // Dirk sees Claudia; Close session ends her sessions and leaves
  await expect.poll(() => sharer.getSnapshot().guests.length).toBe(1);
  await guest.close();
  expect(guest.getSnapshot()).toMatchObject({ guest: { stage: "no-link" }, sessions: {} });
  await expect.poll(() => sharer.getSnapshot().guests[0]?.status).toBe("left");
}, 90_000);
