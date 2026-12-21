// The fragment supervisor's code ids (statewalker/statewalker-root#981): the Worker Loader keeps a
// worker's env by its id, so two archives whose server halves are the same module but that
// declare different bindings get different ids, and never share an env. The supervisor itself
// runs on workerd in devkit.app-shell.node's tests/fragment-supervisor.test.ts.

import type { ArchiveManifest } from "@statewalker/core.app-runtime";
import { expect, test } from "vitest";
import { codeIdOf } from "../src/fragment-supervisor.js";

const half = { file: "server.0123456789abcdef.js", hash: "0123456789abcdef", imports: [] };
const manifest = (bindings?: ArchiveManifest["bindings"]): ArchiveManifest => ({
  id: "org.example.x",
  version: "1.0.0",
  package: "@example/x",
  halves: {
    runtime: { ...half, file: "runtime.fedcba9876543210.js", hash: "fedcba9876543210" },
    server: half,
  },
  ...(bindings ? { bindings } : {}),
});

test("the code id names the server half and the bindings its archive declares", () => {
  expect(codeIdOf("org.example.x", manifest())).toBe("org.example.x@0123456789abcdef");
  expect(codeIdOf("org.example.x", manifest({ loader: true }))).toBe(
    "org.example.x@0123456789abcdef+loader",
  );
});

test("an archive without a server half has no code id", () => {
  const { server: _, ...halves } = manifest().halves;
  expect(() => codeIdOf("org.example.x", { ...manifest(), halves })).toThrow(/no server half/);
});
