// The Worker shells built from a catalog: the runtime's Worker answers through the edge, and a
// fragment's Worker serves only its own fragment's instances.

import { defineFragment, newCatalog } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { cloudflareConfig, runtimeOf } from "../src/index.js";
import { fragmentWorker, runtimeWorker } from "../src/workers.js";

const notes = defineFragment({ id: "org.example.notes", version: "1.0.0", contributes: () => [] });
const catalog = newCatalog([], [notes]);

test("the runtime's Worker: its Durable Object classes, and the edge as its fetch", async () => {
  const worker = runtimeWorker(catalog);
  expect(typeof worker.AppRuntimeDO).toBe("function");
  expect(typeof worker.FragmentDO).toBe("function");
  expect(typeof worker.ProfileDO).toBe("function");
  const res = await worker.default.fetch(new Request("http://local/nowhere"), {} as never);
  expect(res.status).toBe(404);
});

test("a fragment's Worker refuses an instance of another fragment", async () => {
  const { FragmentEntrypoint } = fragmentWorker(notes);
  const entry = new (
    FragmentEntrypoint as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(name: string, method: string, args?: unknown[]): Promise<unknown>;
    }
  )({}, { INSTANCE: { getByName: () => ({ call: async () => "called" }) } });
  await expect(entry.call("alice/notes/org.example.other", "describe")).rejects.toThrow(
    /is not an instance/,
  );
  expect(await entry.call("alice/notes/org.example.notes", "describe")).toBe("called");
  expect(runtimeOf("alice/notes/org.example.notes", notes.id)).toBe("alice/notes");
});

test("the Cloudflare configurations come from the catalog", () => {
  const config = cloudflareConfig(catalog, { prefix: "pm", compatibilityDate: "2026-11-01" });
  expect(config.runtime.name).toBe("pm");
  expect(config.fragments.map((f) => f.id)).toEqual([]);
});
