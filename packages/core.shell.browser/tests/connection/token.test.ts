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
      addEventListener() {}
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
