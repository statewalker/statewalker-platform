// A step of the job over storages that fail, or files that are gone (the workspace and the server
// part are stand-ins): a file whose storage fails is put off and never forgotten.

import { Jobs, type Workspace } from "@statewalker/core.sdk";
import { expect, test, vi } from "vitest";
import { part, resume, type Turn } from "../src/background.js";
import { waiting } from "../src/recognition.js";
import type { RecognizerApi } from "../src/server.js";

const BYTES = new TextEncoder().encode("abc");
/** The SHA-256 of `BYTES`. */
const KEY = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:picture:eng:1";

type Files = Record<string, () => Promise<Uint8Array | undefined>>;
/** `ready`: whether the chain can be told. */
function standIns(turn: Partial<Turn>, files: Files, ready: () => Promise<void>) {
  const turns: (Turn | null)[] = [
    { key: KEY, uris: Object.keys(files), read: false, left: 1, ...turn },
    null,
  ];
  const server = {
    start: vi.fn(async () => null),
    waits: vi.fn(async (): Promise<{ job?: string } | null> => null),
    turn: vi.fn(async () => turns.shift() ?? null),
    read: vi.fn(async (): Promise<number | "away"> => 1),
    told: vi.fn(async () => null),
    later: vi.fn(async () => null),
    forget: vi.fn(async () => null),
  };
  const ws = {
    registry: { has: (id: string) => id === Jobs.id },
    getFor: () => ({ ready }),
    resource(uri: string) {
      const bytes = files[uri];
      if (!bytes) throw new Error("No mount");
      const stats = async () => {
        const its = await bytes();
        return its && { kind: "file", size: its.length, lastModified: 0 };
      };
      return {
        get: () => ({ bytes, files: { stats }, path: uri }),
        mount: { root: "resource://m" },
      };
    },
  };
  return { ws: ws as unknown as Workspace, server };
}
const fails = () => Promise.reject(new Error("the storage is away"));
function step(turn: Partial<Turn>, files: Files, read: number | "away" = 1) {
  const { ws, server } = standIns(turn, files, fails);
  server.read.mockResolvedValue(read);
  return { server, part: part(ws, waiting(ws, server as unknown as RecognizerApi)) };
}

test("a file whose storage fails is put off, and stays", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const its = step({}, { "resource://m/a.png": fails });
  expect(await its.part).toEqual({ done: false, count: 0, left: 1, away: true });
  expect(its.server.later).toHaveBeenCalledWith(KEY);
  expect(its.server.forget).not.toHaveBeenCalled();
});

test("so is one whose storage fails while its ranges are read", async () => {
  const its = step({}, { "resource://m/a.png": async () => BYTES }, "away");
  expect(await its.part).toMatchObject({ count: 0, away: true });
  expect(its.server.later).toHaveBeenCalledWith(KEY);
  expect(its.server.forget).not.toHaveBeenCalled();
});

test("so is one that was read, when the chain can't be told of it", async () => {
  const its = step({ read: true }, { "resource://m/a.png": async () => BYTES });
  expect(await its.part).toMatchObject({ away: true });
  expect(its.server.later).toHaveBeenCalledWith(KEY);
  expect(its.server.told).not.toHaveBeenCalled();
});

test("a copy elsewhere is read instead", async () => {
  const its = step({}, { "resource://m/a.png": fails, "resource://m/b.png": async () => BYTES });
  expect(await its.part).toEqual({ done: false, count: 1, left: 0, uri: "resource://m/b.png" });
});

test("once the runtime wakes, what was read and not told of is told without the job", async () => {
  const files = { "resource://m/a.png": async () => BYTES };
  const { ws, server } = standIns({ read: true }, files, async () => {});
  server.waits.mockResolvedValueOnce({}).mockResolvedValueOnce({});
  await resume(ws, waiting(ws, server as unknown as RecognizerApi));
  expect(server.start).toHaveBeenCalled();
  expect(server.told).toHaveBeenCalledWith(KEY);
  expect(server.turn).toHaveBeenCalledTimes(1);
});

test("a file that is gone, or another one now, is forgotten", async () => {
  const its = step(
    {},
    {
      "resource://m/gone.png": async () => undefined,
      "resource://m/other.png": async () => new Uint8Array(3),
    },
  );
  expect(await its.part).toEqual({ done: true, count: 0, left: 0 });
  expect(its.server.forget).toHaveBeenCalledTimes(2);
  expect(its.server.later).not.toHaveBeenCalled();
});
