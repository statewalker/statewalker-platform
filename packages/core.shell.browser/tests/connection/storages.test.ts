// The page lends its storages to a runtime its person administers; for one that is only shared with
// them it asks for no such connection, which the runtime refuses, and starts all the same.

import { afterEach, expect, it, vi } from "vitest";
import { servePageStorages } from "../../src/connection/storages.js";

afterEach(() => void vi.unstubAllGlobals());

const page = (status: number) => {
  const opened: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/.well-known/host.json")
      return Response.json({ auth: { devLogin: "/auth/dev-login" } });
    if (path === "/auth/dev-login") return Response.json({ token: "t" });
    return status === 200
      ? Response.json({ value: [] })
      : Response.json({ error: { code: "x", message: "no" } }, { status });
  });
  vi.stubGlobal(
    "WebSocket",
    class {
      onopen?: () => void;
      addEventListener() {}
      send() {}
      constructor(url: URL) {
        opened.push(url.pathname);
        queueMicrotask(() => this.onopen?.());
      }
    },
  );
  return opened;
};

it("an administrator's page serves its storages", async () => {
  const opened = page(200);
  await servePageStorages("alice/app");
  expect(opened).toEqual(["/runtimes/alice/app/ws/storage"]);
});

it("a guest's page starts without", async () => {
  const opened = page(403);
  await servePageStorages("alice/app");
  expect(opened).toEqual([]);
});

it("a server that fails is not taken for a refusal", async () => {
  page(500);
  await expect(servePageStorages("alice/app")).rejects.toThrow();
});
