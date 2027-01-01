// What a fragment opens to visitors has a host name of its own (statewalker/statewalker-root#1166):
// nothing of the platform answers there, and a name stays its app runtime's.

import {
  type AnyFragment,
  newCatalog,
  PublicAddresses,
  provide,
  Visited,
  type VisitRequest,
} from "@statewalker/core.sdk";
import { afterEach, expect, test } from "vitest";
import { localHost } from "../src/index.js";

const ID = "test.sites";
const asked: VisitRequest[] = [];
/** What no longer answers. */
const closed = new Set<string>();
const sites = {
  id: ID,
  contributes: [
    provide(Visited, {
      level: "workspace",
      create: () => ({
        visit: async (name: string, key: string, request: VisitRequest) => {
          if (closed.has(key)) return undefined;
          if (key === "broken") throw new Error("a secret reason");
          asked.push(request);
          return {
            status: 200,
            headers: [
              ["set-cookie", "a=1; Domain=sites.example.org; Path=/"],
              ["set-cookie", "b=2"],
            ] as [string, string][],
            body: new TextEncoder().encode(`${name} ${key}`),
          };
        },
      }),
    }),
  ],
} as unknown as AnyFragment;
const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [ID] };

let host: ReturnType<typeof localHost>;
afterEach(async () => {
  asked.length = 0;
  closed.clear();
  await host.close();
});

async function start(env: Record<string, string> = {}) {
  host = localHost(newCatalog([app], [sites]), {
    debug: true,
    env: { PUBLIC_ORIGIN: "https://{name}.sites.example.org", ...env },
  });
  for (const user of ["ann", "bob"])
    await host.api("runtime", `${user}/home`, "create", {
      id: `${user}/home`,
      owner: user,
      application: app.id,
      mounts: ["w"],
    });
}
const names = (user: string, method: string, ...args: unknown[]) =>
  host.api("runtime", `${user}/home`, "call", "resource://w", PublicAddresses.id, method, args);
const visit = (at: string, init?: RequestInit) => host.fetch(new Request(at, init));

test("a visitor with no account gets the site, and nothing of the platform", async () => {
  await start();
  expect(await names("ann", "url", "tools")).toBe("https://tools.sites.example.org");
  expect(await names("ann", "take", ID, "one", "tools")).toBe(true);
  // a web server in front ended TLS
  const res = await visit("http://tools.sites.example.org/a?b=1", {
    method: "POST",
    headers: { authorization: "Basic eA==", cookie: "s=1" },
    body: "hi",
  });
  expect(await res.text()).toBe("tools one");
  expect(res.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2"]);
  expect(asked[0]).toMatchObject({ url: "https://tools.sites.example.org/a?b=1", method: "POST" });
  expect(Object.fromEntries(asked[0]?.headers ?? [])).toMatchObject({
    authorization: "Basic eA==",
    cookie: "s=1",
  });
  expect(new TextDecoder().decode(asked[0]?.body)).toBe("hi");

  // the platform's own paths are the site's there, with a token too
  const authorization = `Bearer ${await host.login("ann")}`;
  for (const path of [
    "/.well-known/host.json",
    "/runtimes/ann/home/api/describe",
    "/debug/runtime/dump",
    "/auth/dev-login",
  ]) {
    const init = { method: "POST", headers: { authorization }, body: '{"user":"ann"}' };
    expect(await (await visit(`http://tools.sites.example.org${path}`, init)).text()).toBe(
      "tools one",
    );
    expect((await visit(`http://nobody.sites.example.org${path}`, init)).status).toBe(404);
    expect((await visit(`http://a.tools.sites.example.org${path}`, init)).status).toBe(404);
  }
  // and what answers there is nowhere else
  expect((await visit("http://app.example.org/a")).status).toBe(404);
});

test("a site learns where a visitor connects from, not what they write of it", async () => {
  await start({ TRUSTED_PROXIES: "198.51.100.1" });
  await names("ann", "take", ID, "one", "tools");
  const from = async (clientIp: string) => {
    const request = new Request("http://tools.sites.example.org/", {
      headers: { "x-forwarded-for": "9.9.9.9" },
    });
    // as workerd tells it
    await host.fetch(Object.defineProperty(request, "cf", { value: { clientIp } }));
    return Object.fromEntries(asked.at(-1)?.headers ?? [])["x-forwarded-for"];
  };
  expect(await from("203.0.113.7:4433")).toBe("203.0.113.7");
  expect(await from("198.51.100.1:4433")).toBe("9.9.9.9");
  expect(await from("127.0.0.1:4433")).toBe("9.9.9.9");
});

test("a name stays its app runtime's, over restarts and when nothing answers there", async () => {
  await start();
  const at = "http://tools.sites.example.org/";
  await names("ann", "take", ID, "one", "tools");
  expect(await names("bob", "take", ID, "his", "tools")).toBe(false);
  expect(await names("ann", "take", ID, "two", "tools")).toBe(false);
  await names("bob", "free", "tools");
  expect(await (await visit(at)).text()).toBe("tools one");
  host.sleep();
  expect(await (await visit(at)).text()).toBe("tools one");

  await names("ann", "free", "tools");
  closed.add("one");
  expect((await visit(at)).status).toBe(404);
  expect(await names("bob", "take", ID, "his", "tools")).toBe(false);
  expect(await names("ann", "take", ID, "two", "tools")).toBe(true);
  expect(await (await visit(at)).text()).toBe("tools two");
  // the edge knew it as "two": what it knew no longer answers, and it asks again
  await names("ann", "free", "tools");
  closed.add("two");
  await names("ann", "take", ID, "three", "tools");
  expect(await (await visit(at)).text()).toBe("tools three");
  for (const name of ["ps-a", "sbx-a", "xn--a", "a.b", "A", "-a", ""])
    expect(await names("ann", "take", ID, "k", name), name).toBe(false);
});

test("what fails or is gone tells a visitor nothing", async () => {
  await start({ RUNTIME_REMOVAL_DAYS: "0" });
  await names("ann", "take", ID, "broken", "broken");
  const res = await visit("http://broken.sites.example.org/");
  expect([res.status, await res.text()]).toEqual([500, "This page could not be shown"]);
  await names("ann", "take", ID, "gone", "gone");
  closed.add("gone");
  expect((await visit("http://gone.sites.example.org/")).status).toBe(404);
  const long = { method: "POST", body: new Uint8Array(10_000_001) };
  expect((await visit("http://gone.sites.example.org/", long)).status).toBe(413);

  await names("ann", "take", ID, "one", "tools");
  const token = await host.login("ann");
  const call = (method: string) =>
    visit(`http://app.example.org/runtimes/ann/home/api/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "{}",
    });
  expect((await call("removeRuntime")).status).toBe(200);
  expect((await visit("http://tools.sites.example.org/")).status).toBe(404);
  // its window closed: another may have the name
  await host.runAlarms();
  expect(await names("bob", "take", ID, "his", "tools")).toBe(true);
});

test("a host without them has none; the workbench's own host is never one", async () => {
  await start({ PUBLIC_ORIGIN: "" });
  expect(await names("ann", "url", "tools")).toBeUndefined();
  await host.close();
  await start({ PUBLIC_ORIGIN: "https://{name}.example.org", AUTH_HOST: "app.example.org" });
  await names("ann", "take", ID, "one", "app");
  const res = await visit("https://app.example.org/.well-known/host.json");
  expect(await res.json()).toMatchObject({ platform: "statewalker" });
});
