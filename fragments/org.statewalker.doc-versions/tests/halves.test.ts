// The two halves of the fragment: the server part keeps the versions, the runtime half sends it
// only the parts it does not have, in calls of a bounded size, and carries no webrun-vcs of its own.

import { fileURLToPath } from "node:url";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import type { Parts } from "../src/api.js";
import { partDiff } from "../src/diff.js";
import { MAX_DIFF, PART, type Sent, type VersionsServerApi } from "../src/halves.js";
import { blobId, storedOf } from "../src/parts.js";
import { repositoryOf } from "../src/repository.js";
import { server } from "../src/server.js";

const URI = "resource://p/report.docx";
const who = { name: "alice", email: "alice@example.com" };

/** Bytes that differ along their length. */
const bytes = (size: number, seed: number) => {
  const out = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = x >> 16;
  }
  return out;
};

/** A document's repository over the server part's own methods, and the calls made to them. */
function repository() {
  const files = new MemFilesApi();
  const calls: { method: string; bytes: number; ids: string[] }[] = [];
  const reached = Object.fromEntries(
    Object.entries(server).map(([method, fn]) => [
      method,
      async (...args: unknown[]) => {
        const answer = await (fn as (...a: unknown[]) => unknown)(
          { files: async () => files },
          ...args,
        );
        const carried = [method === "write" ? (args[1] as Sent[]).map((s) => s.bytes) : answer]
          .flat()
          .filter((x) => x instanceof Uint8Array);
        const ids = method === "write" ? (args[1] as Sent[]).map((s) => s.id) : [];
        calls.push({ method, bytes: carried.reduce((n, b) => n + b.length, 0), ids });
        return answer;
      },
    ]),
  ) as unknown as VersionsServerApi;
  return { repo: repositoryOf(reached, URI), calls };
}

test("a version sends only the parts the repository does not have", async () => {
  const { repo, calls } = repository();
  const parts: Parts = { "a.xml": bytes(1000, 1), "media/b.png": bytes(5000, 2) };
  expect(await repo.exists()).toBe(false);
  await repo.save(parts, "one", who, { keep: 0 });
  calls.length = 0;
  const changed = { ...parts, "a.xml": bytes(1000, 3) };
  expect(await repo.save(changed, "two", who, { keep: 0 })).toMatchObject({ number: 2 });
  expect(calls.map((c) => c.method)).toEqual(["save", "write", "save"]);
  expect(calls[1]?.ids).toEqual([await blobId(changed["a.xml"])]);
  calls.length = 0;
  expect(await repo.save(changed, "same", who, { keep: 0 })).toMatchObject({ taken: false });
  expect(calls.map((c) => c.method)).toEqual(["save"]);
});

test("large parts go and come in calls of a bounded size", async () => {
  const { repo, calls } = repository();
  const parts: Parts = {
    "empty.xml": new Uint8Array(),
    "small.xml": bytes(100, 1),
    "exact.bin": bytes(PART, 2),
    "large.bin": bytes(2 * PART + 77, 3),
    "twice.bin": bytes(100, 1),
  };
  const { id } = await repo.save(parts, "large", who, { keep: 0 });
  const version = await repo.parts(id);
  expect(version?.number).toBe(1);
  expect(version?.parts).toEqual(new Map([...(await storedOf(parts))].sort()));
  const read = await repo.read(version?.parts ?? new Map());
  expect(Object.keys(read).sort()).toEqual(Object.keys(parts).sort());
  for (const [path, b] of Object.entries(parts))
    expect(Buffer.compare(read[path] as Uint8Array, b), path).toBe(0);
  expect(calls.filter((c) => c.method === "write")).toHaveLength(4);
  expect(Math.max(...calls.map((c) => c.bytes))).toBe(PART);
}, 30_000);

test("a part too large to be compared differs, as if its bytes had been given", async () => {
  const { repo } = repository();
  const big = bytes(MAX_DIFF + 1, 1);
  const { id } = await repo.save({ "a.bin": big }, "one", who, { keep: 0 });
  const older = (await repo.parts(id))?.parts.get("a.bin");
  const now = new Uint8Array(MAX_DIFF + 5).fill(97);
  const diff = await repo.diff("a.bin", older, { id: await blobId(now), size: now.length });
  expect(diff).toMatch(/^Binary files .* differ$/m);
  expect(diff).toBe(await partDiff(undefined as never, "a.bin", big, now));
});

test("no such version, and no repository", async () => {
  const { repo } = repository();
  expect(await repo.versions(10)).toBeNull();
  expect(await repo.parts("0".repeat(40))).toBeUndefined();
  await repo.save({ "a.xml": bytes(10, 1) }, "one", who, { keep: 0 });
  expect(await repo.parts("0".repeat(40))).toBeUndefined();
  expect((await repo.versions())?.saved).toEqual([]);
});

test("the runtime half carries none of webrun-vcs but its SHA-1", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/index.ts", import.meta.url)),
    external: (id) => /^@statewalker\/(?!vcs-|fragment\.compare\/archive)|^node:/.test(id),
    logLevel: "silent",
  });
  const { output } = await bundle.generate({ format: "esm" });
  await bundle.close();
  const vcs = output
    .flatMap((o) => (o.type === "chunk" ? Object.entries(o.modules) : []))
    .filter(([id, m]) => /\/(@statewalker\/)?vcs-/.test(id) && m.renderedLength > 0)
    .map(([id]) => id);
  expect(vcs.length).toBeGreaterThan(0);
  expect(vcs.every((id) => /vcs-utils\/dist\/(sha1|hash)/.test(id))).toBe(true);
});

test("a part of the file goes to be compared without the document it is a view on", async () => {
  let sent: Uint8Array | undefined;
  const reached = {
    diff: async (...args: Parameters<VersionsServerApi["diff"]>) => {
      sent = args[3]?.bytes;
      return "";
    },
  } as unknown as VersionsServerApi;
  const part = bytes(5000, 1).subarray(100, 200);
  const stored = (await storedOf({ part })).get("part") as { id: string; size: number };
  await repositoryOf(reached, URI).diff("part", undefined, { ...stored, bytes: part });
  expect(sent).toEqual(part.slice());
  expect(sent?.buffer.byteLength).toBe(100);
});
