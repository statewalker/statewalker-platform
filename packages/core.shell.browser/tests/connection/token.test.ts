// A connection the server refuses may be refused for its token (it expired, or the server has new
// keys): the next one signs in again, and one that opens keeps its token.

import { afterEach, expect, it, vi } from "vitest";
import { connect } from "../../src/connection/platform.js";

afterEach(() => void vi.unstubAllGlobals());

it("signs in again after a refused connection", async () => {
  let valid = "first";
  let signedIn = 0;
  vi.stubGlobal("fetch", async () => {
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
        const ok = url.searchParams.get("token") === valid;
        queueMicrotask(() => (ok ? this.onopen?.() : this.onerror?.()));
      }
    },
  );
  await connect("alice/app");
  await connect("alice/app");
  expect(signedIn).toBe(1);
  valid = "second"; // the server restarted with other keys
  await expect(connect("alice/app")).rejects.toThrow("no connection to alice/app");
  await connect("alice/app");
  expect(signedIn).toBe(2);
});
