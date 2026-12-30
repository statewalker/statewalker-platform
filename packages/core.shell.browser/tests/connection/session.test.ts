// A page open for longer than its session (statewalker-platform#599): it signs in again before the
// session's time is over, and its view hub connection moves to the new one; a call or a file refused
// for its token is sent again under another.

import { SESSION_TTL } from "@statewalker/core.sdk/access/tokens";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** A server whose tokens hold for `SESSION_TTL`, and the sockets opened to it. */
class Server {
  issued = new Map<string, number>();
  sockets: { url: URL; open: boolean }[] = [];
  /** The tokens of the requests it answered 200, and what those asked. */
  served: { path: string; token: string }[] = [];
  signIn = 200;
  /** People sign in with their keys, not by name. */
  keys = false;
  issue() {
    const token = `t${this.issued.size + 1}`;
    this.issued.set(token, Date.now());
    return token;
  }
  holds = (token: string) => (this.issued.get(token) ?? -Infinity) + SESSION_TTL > Date.now();
  get last() {
    return [...this.issued.keys()].at(-1) as string;
  }
  /** The tokens of the open sockets of a kind. */
  open = (kind: string) =>
    this.sockets
      .filter((s) => s.open && s.url.pathname.includes(kind))
      .map((s) => s.url.searchParams.get("token"));
}

let server: Server;
let platform: typeof import("../../src/connection/platform.js");
beforeEach(async () => {
  vi.useFakeTimers();
  server = new Server();
  const its = server;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/.well-known/host.json")
      return Response.json({
        auth: its.keys ? { signIn: "/auth/sign-in" } : { devLogin: "/auth/dev-login" },
      });
    if (path === "/auth/dev-login") {
      if (its.signIn !== 200)
        return Response.json({ error: { code: "x", message: "no" } }, { status: its.signIn });
      return Response.json({ token: its.issue() });
    }
    const token = (init.headers as Record<string, string>).authorization?.slice(7) ?? "";
    if (!its.holds(token))
      return Response.json({ error: { code: "unauthenticated", message: "x" } }, { status: 401 });
    its.served.push({ path, token });
    return /content|fragments/.test(path) ? new Response("bytes") : Response.json({ value: "ok" });
  });
  vi.stubGlobal(
    "WebSocket",
    class {
      onopen?: () => void;
      onerror?: () => void;
      onclose?: () => void;
      its: { url: URL; open: boolean };
      addEventListener() {}
      constructor(url: URL) {
        this.its = { url, open: its.holds(url.searchParams.get("token") ?? "") };
        its.sockets.push(this.its);
        queueMicrotask(() => (this.its.open ? this.onopen?.() : this.onerror?.()));
      }
      close() {
        this.its.open = false;
        this.onclose?.();
      }
    },
  );
  vi.resetModules();
  platform = await import("../../src/connection/platform.js");
  platform.configurePage({ base: new URL("http://x/"), runtime: "alice/app", application: "a" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The page's connection of a kind, opened again when it closes. */
async function keep(kind: "runtime" | "events") {
  const closed: (boolean | undefined)[] = [];
  const open = async (): Promise<void> => {
    await platform.connect(
      "alice/app",
      (moved) => {
        closed.push(moved);
        void open();
      },
      kind,
    );
  };
  await open();
  return closed;
}

it("signs in again before the session ends; the views' connection moves, the others stay", async () => {
  const views = await keep("runtime");
  const events = await keep("events");
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.8);
  expect(server.issued.size).toBe(1);
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.1);
  expect(server.issued.size).toBe(2);
  expect(views).toEqual([true]);
  expect(events).toEqual([]);
  // never two sign-ins under one page's id
  expect(server.sockets.filter((s) => s.open)).toHaveLength(2);
  expect([...server.open("runtime"), ...server.open("events")]).toContain("t2");
  await platform.rt("describe");
  expect(server.served.at(-1)?.token).toBe("t2");
  // and so on, for as long as the page is open
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 5);
  await platform.rt("describe");
  expect(server.served.at(-1)?.token).toBe(server.last);
  expect(server.issued.size).toBeLessThan(9);
});

it("a run on the views' connection is answered before it moves, if it does not last", async () => {
  const views = await keep("runtime");
  let done = () => {};
  void platform.running(new Promise<void>((resolve) => (done = resolve)));
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.86);
  expect(server.issued.size).toBe(2);
  expect(views).toEqual([]);
  done();
  await vi.advanceTimersByTimeAsync(0);
  expect(views).toEqual([true]);
  // one that never ends holds it no longer than the old token
  void platform.running(new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(SESSION_TTL);
  expect(views).toEqual([true, true]);
});

it("a run that starts while the connection waits for another is answered first too", async () => {
  const views = await keep("runtime");
  const end: (() => void)[] = [];
  const start = () => void platform.running(new Promise<void>((resolve) => end.push(resolve)));
  start();
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.86);
  start();
  end[0]?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(views).toEqual([]);
  end[1]?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(views).toEqual([true]);
});

it("after a sleep, calls and files refused for their token are sent again under another", async () => {
  const views = await keep("runtime");
  vi.setSystemTime(Date.now() + 5 * SESSION_TTL); // no timer ran
  const [value, bytes] = await Promise.all([
    platform.rt("describe"),
    platform.content.read("resource://a/b"),
  ]);
  expect(value).toBe("ok");
  expect(new TextDecoder().decode(bytes)).toBe("bytes");
  expect(server.issued.size).toBe(2); // once for both
  expect(views).toEqual([true]);
  await platform.content.write("resource://a/b", new Uint8Array(1));
  expect(server.issued.size).toBe(2);
});

it("a session that cannot be renewed is told as the refusal, and is tried again", async () => {
  const views = await keep("runtime");
  server.signIn = 500;
  vi.setSystemTime(Date.now() + 5 * SESSION_TTL);
  await expect(platform.rt("describe")).rejects.toMatchObject({ status: 401 });
  expect(views).toEqual([]);
  server.signIn = 200;
  await expect(platform.rt("describe")).resolves.toBe("ok");
});

it("a person the host does not know any more has no access", async () => {
  await platform.connect("alice/app");
  vi.setSystemTime(Date.now() + 5 * SESSION_TTL);
  server.signIn = 401;
  await expect(platform.connect("alice/app")).rejects.toMatchObject({ status: 403 });
});

it("a page whose person is removed while it is connected is told, once its session is over", async () => {
  const link = new (await import("../../src/connection/link.js")).PageLink();
  await link.keep((closed) => platform.connect("alice/app", closed).then(() => undefined));
  server.signIn = 401;
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.95);
  expect(link.getSnapshot()).toBe("connected"); // the old session still holds
  await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.1);
  expect(link.getSnapshot()).toBe("ended");
});

it("a call refused for good tells the page too", async () => {
  const link = new (await import("../../src/connection/link.js")).PageLink();
  await link.keep((closed) => platform.connect("alice/app", closed).then(() => undefined));
  server.signIn = 403;
  vi.setSystemTime(Date.now() + 5 * SESSION_TTL);
  await expect(platform.rt("describe")).rejects.toMatchObject({ status: 401 });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(link.getSnapshot()).toBe("ended");
});

it("a page never goes on as another person who signed in in this browser: it starts again", async () => {
  let name = "alice";
  vi.doMock("../../src/connection/person.js", () => ({
    personAt: () => ({ signIn: async () => ({ name, token: server.issue() }) }),
  }));
  try {
    vi.resetModules();
    const reload = vi.fn();
    vi.stubGlobal("location", { href: "http://x/", search: "", host: "x", reload });
    server.keys = true;
    platform = await import("../../src/connection/platform.js");
    platform.configurePage({ base: new URL("http://x/"), runtime: "alice/app", application: "a" });
    platform.signedInAs({ name, token: server.issue() });
    const views = await keep("runtime");
    await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.9);
    expect(views).toEqual([true]); // the same person: renewed
    expect(reload).not.toHaveBeenCalled();
    const alices = server.last;
    name = "bob";
    await vi.advanceTimersByTimeAsync(SESSION_TTL * 0.84);
    expect(reload).toHaveBeenCalled();
    expect(views).toEqual([true]);
    await platform.rt("describe");
    expect(server.served.at(-1)?.token).toBe(alices);
  } finally {
    vi.doUnmock("../../src/connection/person.js");
  }
});

it("a request to a fragment's route carries its own headers beside the page's token", async () => {
  const seen: RequestInit[] = [];
  const served = fetch;
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.includes("/fragments/")) seen.push(init);
    return served(path, init);
  });
  const answer = await platform.request("org.x", "page?a=1", {
    method: "POST",
    headers: { "x-own": "1" },
    body: new Uint8Array([1]),
  });
  expect(await answer.text()).toBe("bytes");
  expect(server.served.at(-1)?.path).toBe("/runtimes/alice/app/fragments/org.x/page?a=1");
  expect(seen).toMatchObject([
    { method: "POST", headers: { "x-own": "1", authorization: `Bearer ${server.last}` } },
  ]);
});
