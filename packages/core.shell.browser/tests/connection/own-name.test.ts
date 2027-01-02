// The name an application that starts in this browser goes under (platform.ts, nameOwnRuntime): the
// person's on the page's server, else the one of this browser's key, unless the one of the page's own address is here, or left by a move.

import { beforeEach, expect, test, vi } from "vitest";

vi.mock("../../src/connection/person.js", async (real) => ({
  ...(await real<object>()),
  personAt: () => ({ name: async () => signed, own: async () => signed ?? "quiet-harbour-k3f9x2" }),
}));
let signed: string | undefined;
/** The tab's worker: it has no application, and signs anybody in. */
class NoRuntime extends EventTarget {
  constructor() {
    super();
    queueMicrotask(() => this.#say({ ready: true }));
  }
  #say(data: object) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  postMessage({ id, path }: { id: number; path: string }) {
    const known = path.startsWith("/auth/");
    const body = JSON.stringify(known ? { token: "t" } : { error: { message: "none" } });
    queueMicrotask(() => this.#say({ id, status: known ? 200 : 404, body }));
  }
}

beforeEach(() => {
  signed = "alice";
  vi.resetModules();
  vi.stubGlobal("Worker", NoRuntime);
  history.replaceState(null, "", "/?host=browser");
  return () => void vi.unstubAllGlobals();
});
const named = async (moved: boolean, development = false) => {
  const platform = await import("../../src/connection/platform.js");
  platform.configurePage({
    base: new URL(location.href),
    runtime: "local/notes",
    application: "a",
  });
  await platform.nameThisBrowser(async () => development);
  await platform.nameOwnRuntime(async () => moved);
  return platform.RUNTIME;
};

test("an application this browser never had starts under its person's name", async () => {
  expect(await named(false)).toBe("alice/notes");
});

test("where nobody signed in, it starts under the name of this browser's key", async () => {
  signed = undefined;
  expect(await named(false)).toBe("quiet-harbour-k3f9x2/notes");
  const { newOwner } = await import("../../src/connection/platform.js");
  expect(newOwner()).toBe("quiet-harbour-k3f9x2");
  vi.resetModules();
  // but not beside a server that signs people in by name, for development
  expect(await named(false, true)).toBe("local/notes");
});

test("one that left this browser is not started anew under another name", async () => {
  expect(await named(true)).toBe("local/notes");
});
