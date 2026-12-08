// The files fragment's mount registry (fragments/files/client/mounts.ts): the `mount-types`
// extensions' sources resolved, their mounts followed live (appear, change, disappear), ids
// checked and clashes refused, and a composite that copies and moves across two FilesApis.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, it } from "vitest";
import type { MountDescriptor, MountSource } from "../fragments/files/client/mount-types.js";
import {
  composeFiles,
  MountRegistry,
  type MountTypeExtension,
} from "../fragments/files/client/mounts.js";

/** A mount source the test drives: `set` replaces its mounts and tells the listeners. */
function testSource(initial: MountDescriptor[] = []) {
  let current = initial;
  const listeners = new Set<() => void>();
  let disposed = false;
  const source: MountSource = {
    mounts: async () => current,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
    },
  };
  return {
    source,
    set(next: MountDescriptor[]) {
      current = next;
      for (const l of [...listeners]) l();
    },
    listeners: () => listeners.size,
    disposed: () => disposed,
  };
}

function extension(
  id: string,
  source: MountSource,
  contributor = "org.example.test",
): {
  ext: MountTypeExtension;
  calls: unknown[];
} {
  const calls: unknown[] = [];
  return {
    calls,
    ext: {
      id,
      contributor,
      data: { id, title: id, reference: { module: "./index.js", export: "mounts" } },
      call: async (...args: unknown[]) => {
        calls.push(...args);
        return source as never;
      },
    },
  };
}

const ready = (id: string, title = id): MountDescriptor => ({
  id,
  title,
  status: "ready",
  files: new MemFilesApi(),
  backend: "test",
  icon: "cloud",
});

const ids = (registry: MountRegistry) => registry.mounts().map((m) => `${m.id}:${m.status}`);

describe("the mount registry", () => {
  it("builds each source with the contributor's context and follows its mounts live", async () => {
    const warnings: string[] = [];
    const registry = new MountRegistry({
      reserved: ["browser", "temp"],
      warn: (m) => warnings.push(m),
    });
    const changes: number[] = [];
    registry.onChange(() => changes.push(registry.mounts().length));
    const driven = testSource([ready("alpha")]);
    const { ext, calls } = extension("t", driven.source, "org.example.mounts");
    registry.update([ext]);
    await registry.settled();
    expect(calls).toEqual([{ fragment: "org.example.mounts" }]);
    expect(ids(registry)).toEqual(["alpha:ready"]);
    expect(registry.mounts()[0]).toMatchObject({ type: "t", contributor: "org.example.mounts" });

    // Appear, become unavailable, disappear.
    driven.set([ready("alpha"), ready("beta")]);
    await registry.settled();
    expect(ids(registry)).toEqual(["alpha:ready", "beta:ready"]);
    driven.set([
      { id: "alpha", title: "A", status: "unavailable", reason: "locked" },
      ready("beta"),
    ]);
    await registry.settled();
    expect(registry.mounts()[0]).toMatchObject({ status: "unavailable", reason: "locked" });
    expect(registry.mounts()[0]?.files).toBeUndefined();
    driven.set([]);
    await registry.settled();
    expect(ids(registry)).toEqual([]);
    expect(changes.length).toBeGreaterThanOrEqual(4);
    expect(warnings).toEqual([]);
  });

  it("drops a mount type's mounts and disposes its source when the extension goes", async () => {
    const registry = new MountRegistry({ reserved: [] });
    const driven = testSource([ready("alpha")]);
    const { ext } = extension("t", driven.source);
    registry.update([ext]);
    await registry.settled();
    expect(driven.listeners()).toBe(1);
    registry.update([]);
    await registry.settled();
    expect(ids(registry)).toEqual([]);
    expect(driven.listeners()).toBe(0);
    expect(driven.disposed()).toBe(true);
    // A late change of the gone source changes nothing.
    driven.set([ready("zeta")]);
    await registry.settled();
    expect(ids(registry)).toEqual([]);
  });

  it("refuses bad ids, reserved ids and clashes with a warning, the first mount winning", async () => {
    const warnings: string[] = [];
    const registry = new MountRegistry({
      reserved: ["browser", "temp"],
      warn: (m) => warnings.push(m),
    });
    const one = testSource([ready("browser"), ready("Bad_Id"), ready("shared"), ready("ok")]);
    const two = testSource([ready("shared"), ready("own")]);
    registry.update([extension("one", one.source).ext, extension("two", two.source).ext]);
    await registry.settled();
    expect(ids(registry)).toEqual(["shared:ready", "ok:ready", "own:ready"]);
    expect(registry.mounts().find((m) => m.id === "shared")?.type).toBe("one");
    expect(warnings).toHaveLength(3);
    expect(warnings.join("\n")).toMatch(/browser/);
    expect(warnings.join("\n")).toMatch(/Bad_Id/);
    expect(warnings.join("\n")).toMatch(/shared/);
  });

  it("keeps the other mount types when one fails to resolve or to list", async () => {
    const warnings: string[] = [];
    const registry = new MountRegistry({ reserved: [], warn: (m) => warnings.push(m) });
    const good = testSource([ready("good")]);
    const broken: MountTypeExtension = {
      id: "broken",
      contributor: "org.example.broken",
      data: { id: "broken", title: "Broken", reference: { module: "./index.js", export: "x" } },
      call: async () => {
        throw new Error("no module");
      },
    };
    const failing: MountSource = {
      mounts: () => Promise.reject(new Error("offline")),
      onChange: () => () => {},
    };
    registry.update([
      broken,
      extension("failing", failing).ext,
      extension("good", good.source).ext,
    ]);
    await registry.settled();
    expect(ids(registry)).toEqual(["good:ready"]);
    expect(warnings.join("\n")).toMatch(/no module/);
    expect(warnings.join("\n")).toMatch(/offline/);
  });

  it("treats a ready mount without files as unavailable", async () => {
    const registry = new MountRegistry({ reserved: [] });
    const driven = testSource([{ id: "x", title: "X", status: "ready" }]);
    registry.update([extension("t", driven.source).ext]);
    await registry.settled();
    expect(registry.mounts()[0]?.status).toBe("unavailable");
  });
});

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
async function read(files: { read(path: string): AsyncIterable<Uint8Array> }, path: string) {
  const chunks: Uint8Array[] = [];
  for await (const chunk of files.read(path)) chunks.push(chunk);
  return text(Buffer.concat(chunks));
}
const write = (files: MemFilesApi, path: string, content: string) =>
  files.write(path, [new TextEncoder().encode(content)]);

describe("files across mounts", () => {
  it("copies and moves files and folders between two FilesApis, streaming the bytes", async () => {
    const left = new MemFilesApi();
    const right = new MemFilesApi();
    await write(left, "/docs/a.md", "alpha");
    await write(left, "/docs/sub/b.txt", "beta");
    const files = composeFiles([
      { id: "left", files: left },
      { id: "right", files: right },
    ]);
    expect(await files.copy("/left/docs", "/right/copied")).toBe(true);
    expect(await read(right, "/copied/a.md")).toBe("alpha");
    expect(await read(right, "/copied/sub/b.txt")).toBe("beta");
    expect(await files.move("/right/copied/sub", "/left/moved")).toBe(true);
    expect(await read(left, "/moved/b.txt")).toBe("beta");
    expect(await right.exists("/copied/sub")).toBe(false);
    // Within one mount the backend's own move.
    expect(await files.move("/left/moved", "/left/again")).toBe(true);
    expect(await read(left, "/again/b.txt")).toBe("beta");
  });

  it("copies a file of many chunks across mounts whole", async () => {
    const left = new MemFilesApi();
    const right = new MemFilesApi();
    await left.write(
      "/big.bin",
      Array.from({ length: 64 }, (_, i) => new Uint8Array(4096).fill(i)),
    );
    const files = composeFiles([
      { id: "left", files: left },
      { id: "right", files: right },
    ]);
    expect(await files.copy("/left/big.bin", "/right/big.bin")).toBe(true);
    expect(await right.stats("/big.bin")).toMatchObject({ kind: "file", size: 64 * 4096 });
  });
});
