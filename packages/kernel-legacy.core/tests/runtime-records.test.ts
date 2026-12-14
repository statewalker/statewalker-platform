import { describe, expect, it } from "vitest";
import {
  archiveHash,
  createAppRuntime,
  createMemoryRuntimeStorage,
  createRuntimeRecords,
  loadRuntimeConfiguration,
} from "../src/index.js";
import { archive, fragment, newKernel } from "./helpers.js";

const A = "org.example.a";
const B = "org.example.b";

const WRANGLER_V1 = JSON.stringify({
  name: "org-example-a",
  migrations: [{ tag: "v1", new_sqlite_classes: ["A"] }],
});

async function createdRuntime() {
  const storage = createMemoryRuntimeStorage();
  await createAppRuntime(storage, {
    id: "john-smith/notes",
    catalog: { features: [], fragments: [] },
  });
  return storage;
}

describe("the installed set of an app runtime", () => {
  it("is kept in its runtime configuration's resolved section", async () => {
    const storage = await createdRuntime();
    const { kernel } = newKernel({ records: createRuntimeRecords(storage) });
    const a = archive(fragment(A));
    await kernel.install([a, archive(fragment(B))]);
    await kernel.enable(A);

    const { resolved } = (await loadRuntimeConfiguration(storage)) ?? {};
    expect(resolved?.installed).toEqual({
      [A]: { version: "1.0.0", archive: await archiveHash(a), enabled: true },
      [B]: expect.objectContaining({ version: "1.0.0", enabled: false }),
    });

    await kernel.remove(B);
    expect(
      Object.keys((await loadRuntimeConfiguration(storage))?.resolved.installed ?? {}),
    ).toEqual([A]);
  });

  it("keeps the migrations applied to a fragment's data beside it", async () => {
    const storage = await createdRuntime();
    const { kernel } = newKernel({ records: createRuntimeRecords(storage) });
    await kernel.install([
      archive(fragment(A, { aspects: { server: {} } }), { "wrangler.jsonc": WRANGLER_V1 }),
    ]);
    const { resolved } = (await loadRuntimeConfiguration(storage)) ?? {};
    expect(resolved?.migrations).toEqual({ [A]: { applied: ["v1"] } });
  });

  it("is read back by a kernel started later on the same app runtime", async () => {
    const storage = await createdRuntime();
    const first = newKernel({ records: createRuntimeRecords(storage) }).kernel;
    await first.install([archive(fragment(A))]);
    await first.enable(A);
    await first.disable(A);

    const records = createRuntimeRecords(storage);
    expect(await records.get(`fragments/${A}`)).toMatchObject({ enabled: false });
  });

  it("needs a created app runtime", async () => {
    const records = createRuntimeRecords(createMemoryRuntimeStorage());
    await expect(records.set(`fragments/${A}`, {})).rejects.toThrow(/no runtime configuration/);
  });
});
