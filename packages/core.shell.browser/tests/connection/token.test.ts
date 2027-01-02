// A connection the server refuses for its token (it expired, or the server has new keys): the next
// one signs in again. One that opens keeps its token, and so does one whose server is away.

import { afterEach, expect, it, vi } from "vitest";
import { connect } from "../../src/connection/platform.js";

afterEach(() => void vi.unstubAllGlobals());

it("signs in again after a refused connection", async () => {
  let valid = "first";
  let signedIn = 0;
  let away = false;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (away) throw new TypeError("Failed to fetch");
    if (path === "/.well-known/host.json")
      return Response.json({ auth: { scheme: "bearer", devLogin: "/auth/dev-login" } });
    if (!path.endsWith("/auth/dev-login")) {
      const { authorization } = init.headers as Record<string, string>;
      return Response.json({}, { status: authorization === `Bearer ${valid}` ? 200 : 401 });
    }
    signedIn++;
    return new Response(JSON.stringify({ token: valid }));
  });
  vi.stubGlobal(
    "WebSocket",
    class {
      onopen?: () => void;
      onerror?: () => void;
      onclose?: () => void;
      addEventListener() {}
      close() {
        this.onclose?.();
      }
      constructor(url: URL) {
        const ok = !away && url.searchParams.get("token") === valid;
        queueMicrotask(() => (ok ? this.onopen?.() : this.onerror?.()));
      }
    },
  );
  await connect("alice/app");
  await connect("alice/app");
  expect(signedIn).toBe(1);
  // the network left: the token is as good as before
  away = true;
  await expect(connect("alice/app")).rejects.toThrow("no connection to alice/app");
  away = false;
  await connect("alice/app");
  expect(signedIn).toBe(1);
  valid = "second"; // the server restarted with other keys
  await expect(connect("alice/app")).rejects.toThrow("no connection to alice/app");
  await connect("alice/app");
  expect(signedIn).toBe(2);
});

it.each<[number, number | undefined, object?]>([
  [403, 403],
  [401, undefined],
  [404, undefined],
  [404, 403, { error: { message: "No app runtime carol/app" } }],
  [500, undefined],
])(
  "a connection refused while the server answers %s: ended is %s",
  async (answer, status, body = {}) => {
    vi.stubGlobal("fetch", async (path: string) => {
      if (path === "/.well-known/host.json")
        return Response.json({ auth: { devLogin: "/auth/dev-login" } });
      if (path === "/auth/dev-login") return Response.json({ token: "t" });
      return Response.json(body, { status: answer });
    });
    vi.stubGlobal(
      "WebSocket",
      class {
        onerror?: () => void;
        addEventListener() {}
        constructor() {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const refused = await connect("carol/app").catch((e) => e);
    expect(refused.message).toContain("no connection");
    expect(refused.status).toBe(status);
  },
);
