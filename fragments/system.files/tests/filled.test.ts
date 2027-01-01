// A storage whose key is in the vault: a locked vault, which asks its person for the password,
// holds nobody up, and the storage is read again once it is open.

import { type FilesSpec, type Mount, Vault } from "@statewalker/core.sdk";
import { expect, test, vi } from "vitest";
import { filledSpec } from "../src/filled.js";

test("a locked vault is waited for once and briefly; its mount changes when it opens", async () => {
  vi.useFakeTimers();
  try {
    const open: ((spec: FilesSpec) => void)[] = [];
    const changed: string[] = [];
    const workspace = {
      require: (token: unknown) =>
        token === Vault && { fill: () => new Promise<FilesSpec>((done) => open.push(done)) },
      changed: (uri: string) => changed.push(uri),
    };
    const mount = { root: "resource://far", workspace } as unknown as Mount;
    const spec: FilesSpec = { backend: "s3", root: "a" };
    const of = (s = spec) => filledSpec(mount, s).catch((e: Error) => e.message);

    // an open vault answers, and nobody is told
    const first = of();
    open[0]?.({ ...spec, root: "filled" });
    expect(await first).toEqual({ ...spec, root: "filled" });
    expect(changed).toEqual([]);

    // a locked one: refused after a while, then at once, asked once
    const second = of();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await second).toMatch(/locked/);
    expect(await of()).toMatch(/locked/);
    expect(open).toHaveLength(2);
    // configured anew meanwhile, it is asked again
    void of({ ...spec, root: "b" });
    expect(open).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(2000);
    open[2]?.(spec);
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toEqual(["resource://far"]);
    const last = of();
    open[3]?.(spec);
    expect(await last).toEqual(spec);
  } finally {
    vi.useRealTimers();
  }
});
