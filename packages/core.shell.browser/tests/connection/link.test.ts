// The page's connections: one that closes is opened again until it answers, however long that takes,
// and the page is told how they stand.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageLink } from "../../src/connection/link.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A server that can be away, and one connection to it kept by `link`. */
async function kept(link: PageLink) {
  const server = { up: true, opened: [] as boolean[], close: () => {} };
  await link.keep(async (closed, again) => {
    if (!server.up) throw new Error("no connection");
    server.opened.push(again);
    server.close = closed;
  });
  return server;
}

it("connects again after the server was away for a while", async () => {
  const link = new PageLink();
  const seen: string[] = [];
  link.subscribe(() => seen.push(link.getSnapshot()));
  const server = await kept(link);
  expect(link.getSnapshot()).toBe("connected");
  server.up = false;
  server.close();
  expect(link.getSnapshot()).toBe("connecting");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(link.getSnapshot()).toBe("offline");
  server.up = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(seen).toEqual(["connecting", "offline", "connected"]);
  expect(server.opened).toEqual([false, true]);
});

it("Retry does not wait for the next try, and tries once", async () => {
  const link = new PageLink();
  const server = await kept(link);
  server.up = false;
  server.close();
  await vi.advanceTimersByTimeAsync(30_000);
  server.up = true;
  link.retry();
  link.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(link.getSnapshot()).toBe("connected");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(server.opened).toEqual([false, true]);
});

it("one connection away is the page away", async () => {
  const link = new PageLink();
  const views = await kept(link);
  const storages = await kept(link);
  storages.up = false;
  storages.close();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(link.getSnapshot()).toBe("offline");
  views.close();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(link.getSnapshot()).toBe("offline");
  storages.up = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(link.getSnapshot()).toBe("connected");
});

it("a first connection that fails is the caller's to tell", async () => {
  const link = new PageLink();
  await expect(link.keep(() => Promise.reject(new Error("no connection")))).rejects.toThrow();
  expect(link.getSnapshot()).toBe("connected");
});

it("stops trying once the server says the person has no access", async () => {
  const link = new PageLink();
  let close = () => {};
  const refused = Object.assign(new Error("no access"), { status: 403 });
  const open = vi.fn(async (closed: () => void, again: boolean) => {
    close = closed;
    if (again) throw refused;
  });
  await link.keep(open);
  close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(link.getSnapshot()).toBe("ended");
  expect(open).toHaveBeenCalledTimes(2);
});

it("a connection the page moves to its new session opens at once, and nobody is told", async () => {
  const link = new PageLink();
  const seen: string[] = [];
  link.subscribe(() => seen.push(link.getSnapshot()));
  let close: (moved?: boolean) => void = () => {};
  const open = vi.fn(async (closed: (moved?: boolean) => void) => {
    close = closed;
  });
  await link.keep(open);
  close(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(open).toHaveBeenCalledTimes(2);
  expect(seen).toEqual([]);
});
