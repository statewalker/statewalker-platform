import { describe, expect, it } from "vitest";
import { archiveHash, createMemoryRecords, fragmentRecordKey } from "../src/index.js";
import { archive, fragment, newKernel } from "./helpers.js";

const A = "org.example.a";

describe("the records", () => {
  it("records each installed fragment's version, archive and enabled state; a removal drops it", async () => {
    const records = createMemoryRecords();
    const { kernel } = newKernel({ records });
    const files = archive(fragment(A, { version: "1.2.0" }));
    const hash = await archiveHash(files);
    await kernel.install([files]);
    expect(await records.get(fragmentRecordKey(A))).toEqual({
      version: "1.2.0",
      archive: hash,
      enabled: false,
    });
    await kernel.enable(A);
    expect(await records.get(fragmentRecordKey(A))).toMatchObject({ enabled: true });
    await kernel.disable(A);
    expect(await records.get(fragmentRecordKey(A))).toMatchObject({ enabled: false });
    await kernel.remove(A);
    expect(await records.get(fragmentRecordKey(A))).toBeUndefined();
  });

  it("records the core fragments shipped with the platform too, enabled", async () => {
    const records = createMemoryRecords();
    const core = archive(fragment("system.example"));
    const { kernel } = newKernel({ records, core: [core] });
    await kernel.start();
    expect(await records.get(fragmentRecordKey("system.example"))).toEqual({
      version: "1.0.0",
      archive: await archiveHash(core),
      enabled: true,
    });
  });

  // statewalker/statewalker-platform#138: only non-core records are kept over an install; a core
  // fragment ships with the platform and is recorded as given, whatever its record says.
  it("records a core fragment as given, even over a record holding an upgrade", async () => {
    const records = createMemoryRecords();
    const old = archive(fragment("system.example", { version: "0.9.0" }));
    await records.set(fragmentRecordKey("system.example"), {
      version: "0.9.0",
      archive: await archiveHash(old),
      enabled: true,
      upgrade: { from: { version: "0.8.0", archive: "sha256:00" }, migrations: [] },
    });
    const core = archive(fragment("system.example"));
    const { kernel } = newKernel({ records, core: [core] });
    await kernel.start();
    expect(await records.get(fragmentRecordKey("system.example"))).toEqual({
      version: "1.0.0",
      archive: await archiveHash(core),
      enabled: true,
    });
  });
});
