// The name an application that starts in this browser goes under (platform.ts, nameOwnRuntime): the
// person's, unless the one of the page's own address is here, or left by a move.

import { beforeEach, expect, test, vi } from "vitest";

vi.mock("../../src/connection/person.js", async (real) => ({
  ...(await real<object>()),
  browserPerson: { get: async () => ({ name: "alice" }) },
}));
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
  vi.resetModules();
  vi.stubGlobal("Worker", NoRuntime);
  history.replaceState(null, "", "/?host=browser");
  return () => void vi.unstubAllGlobals();
});
const named = async (moved: boolean) => {
  const platform = await import("../../src/connection/platform.js");
  platform.configurePage({
    base: new URL(location.href),
    runtime: "local/notes",
    application: "a",
  });
  await platform.nameOwnRuntime(async () => moved);
  return platform.RUNTIME;
};

test("an application this browser never had starts under its person's name", async () => {
  expect(await named(false)).toBe("alice/notes");
});

test("one that left this browser is not started anew under another name", async () => {
  expect(await named(true)).toBe("local/notes");
});
