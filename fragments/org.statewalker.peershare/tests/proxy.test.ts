// The local proxy's settings and check (sandclaw's peershare.app proxy-settings and
// bridge-diagnosis tests): kept in this browser, filled by a pairing link that names this machine
// only, and checked for what a Sharer can act on.

import { expect, test, vi } from "vitest";
import {
  asksLocalNetwork,
  checkProxy,
  DEFAULT_PROXY,
  loadProxySettings,
  proxySupported,
} from "../client/proxy.js";

function page(hash = "", stored?: string) {
  const items = new Map<string, string>(stored ? [["peershare:proxy", stored]] : []);
  const replaced: string[] = [];
  return {
    replaced,
    items,
    win: {
      localStorage: {
        getItem: (k: string) => items.get(k) ?? null,
        setItem: (k: string, v: string) => void items.set(k, v),
      },
      location: { pathname: "/", search: "?app=peershare", hash },
      history: { replaceState: (_s: unknown, _t: string, url: string) => void replaced.push(url) },
    },
  };
}

test("the default, a stored setting, and a pairing link that is then cleared", () => {
  expect(loadProxySettings(page().win)).toEqual(DEFAULT_PROXY);
  expect(
    loadProxySettings(page("", JSON.stringify({ url: "http://127.0.0.1:9091/", key: "k" })).win),
  ).toEqual({ url: "http://127.0.0.1:9091", key: "k" });
  const linked = page("#localUrl=http%3A%2F%2F127.0.0.1%3A9092&t=s3cret");
  expect(loadProxySettings(linked.win)).toEqual({ url: "http://127.0.0.1:9092", key: "s3cret" });
  expect(linked.replaced).toEqual(["/?app=peershare"]);
  expect(JSON.parse(linked.items.get("peershare:proxy") ?? "")).toMatchObject({ key: "s3cret" });
});

test("a pairing link naming another machine is ignored", () => {
  const evil = page("#localUrl=https%3A%2F%2Fevil.example&t=x");
  expect(loadProxySettings(evil.win)).toEqual(DEFAULT_PROXY);
  expect(evil.items.size).toBe(0);
});

test("the check: running, refusing the key, or not there", async () => {
  const answer = (res: Response | Error) =>
    (async () => {
      if (res instanceof Error) throw res;
      return res;
    }) as unknown as typeof fetch;
  expect(await checkProxy(DEFAULT_PROXY, answer(Response.json({ bridge: "peershare" })))).toBe(
    "ok",
  );
  expect(await checkProxy(DEFAULT_PROXY, answer(new Response("", { status: 401 })))).toBe(
    "token-rejected",
  );
  expect(await checkProxy(DEFAULT_PROXY, answer(Response.json({ other: 1 })))).toBe(
    "bridge-not-running",
  );
  expect(await checkProxy(DEFAULT_PROXY, answer(new TypeError("Failed to fetch")))).toBe(
    "bridge-not-running",
  );
});

test("Safari cannot reach a loopback proxy from a secure page; Chrome and Firefox can", () => {
  expect(proxySupported("Mozilla/5.0 (Macintosh) AppleWebKit/605 Version/18 Safari/605")).toBe(
    false,
  );
  expect(proxySupported("Mozilla/5.0 (X11) AppleWebKit/537 Chrome/140 Safari/537")).toBe(true);
  expect(proxySupported("Mozilla/5.0 (X11; rv:140) Gecko Firefox/140")).toBe(true);
});

test("the browser asks about the local network only while undecided, and never on this machine", async () => {
  const state = (value: string) =>
    vi.stubGlobal("navigator", { permissions: { query: async () => ({ state: value }) } });
  try {
    state("prompt");
    expect(await asksLocalNetwork("tools.example.org")).toBe(true);
    expect(await asksLocalNetwork("localhost")).toBe(false);
    state("granted");
    expect(await asksLocalNetwork("tools.example.org")).toBe(false);
    // a browser without this permission does not ask
    vi.stubGlobal("navigator", {});
    expect(await asksLocalNetwork("tools.example.org")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
