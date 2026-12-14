// The catalog of the notes app's ingress (runtime/catalog.js, statewalker/statewalker-root#735)
// names each fragment by the manifest its fragment.jsonc holds, and its application resolves.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAppRuntime,
  createMemoryRuntimeStorage,
  parseJsonc,
} from "@statewalker/kernel-legacy.core";
import { describe, expect, it } from "vitest";
import { APPLICATION, catalog, NOTES } from "../runtime/catalog.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");

describe("the notes app's runtime catalog", () => {
  it("holds each fragment's manifest as its fragment.jsonc declares it", () => {
    for (const { manifest } of catalog.fragments) {
      const dir = manifest.id === NOTES ? "notes" : manifest.id;
      const { value: declared } = parseJsonc(
        readFileSync(join(FRAGMENTS, dir, "fragment.jsonc"), "utf8"),
      );
      expect(manifest).toEqual(declared);
    }
  });

  it("resolves the application to the notes fragment in its own instance", async () => {
    const document = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      catalog,
      application: { id: APPLICATION },
    });
    expect(document.resolved.fragments).toMatchObject([
      { id: NOTES, version: "0.1.0", placement: "instance", activation: "lazy" },
    ]);
  });
});
