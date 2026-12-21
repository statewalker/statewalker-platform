// A fragment built alone into an archive (statewalker/statewalker-root#979, ADR
// generic-fragment-do-and-run-time-loaded-code point 5): its id, version, and one module per half
// with a content hash. Platform modules (`@statewalker/core.*`, and the `/api` entries of `system.*`
// and `fragment.*`) stay imports, which the host's shared-modules map must provide; every other
// library, another fragment's other entries included, is bundled in.

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import {
  buildFragmentArchive,
  buildSharedModules,
  isHostSpecifier,
  modulesFor,
} from "../src/index.js";

const fixture = join(import.meta.dirname, "fixtures", "archive-fragment");
// copies live beside the fixture, so their bare imports resolve in the workspace
const tmp = mkdtempSync(join(import.meta.dirname, "fixtures", ".archive-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const copy = (name: string) => {
  const dir = join(tmp, name);
  cpSync(fixture, dir, { recursive: true });
  return dir;
};
const SHARED = ["@statewalker/core.kernel"];

test("a fragment builds alone into an archive: id, version, a module and a hash per half", async () => {
  const { manifest, dir } = await buildFragmentArchive(copy("a"), { shared: SHARED });
  expect(manifest).toMatchObject({ id: "org.example.archived", version: "1.2.3" });
  const { runtime, server, client } = manifest.halves;
  expect(runtime?.imports).toEqual(["@statewalker/core.kernel"]);
  // the server part is the definition itself (the FragmentDO runs `fragmentWorker(definition)`)
  expect(server).toEqual(runtime);
  expect(client?.imports).toEqual([]);
  for (const half of [runtime, client]) {
    expect(half?.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(half?.file).toBe(`${half === runtime ? "runtime" : "client"}.${half?.hash}.js`);
    expect(existsSync(join(dir, half?.file ?? ""))).toBe(true);
  }
  expect(JSON.parse(readFileSync(join(dir, "fragment.json"), "utf8"))).toEqual(manifest);
});

test("halves built alone: the ./server entry is its own module, the version comes from package.json", async () => {
  const dir = join(tmp, "split");
  cpSync(join(import.meta.dirname, "fixtures", "archive-split"), dir, { recursive: true });
  const { manifest, dir: out } = await buildFragmentArchive(dir, { shared: SHARED });
  expect(manifest).toMatchObject({ id: "org.example.split", version: "2.0.1" });
  const { runtime, server } = manifest.halves;
  expect(server?.file).toBe(`server.${server?.hash}.js`);
  expect(server?.hash).not.toBe(runtime?.hash);
  const runtimeCode = readFileSync(join(out, runtime?.file ?? ""), "utf8");
  const serverCode = readFileSync(join(out, server?.file ?? ""), "utf8");
  expect(runtimeCode).not.toContain("hello from the server part");
  expect(serverCode).toContain("hello from the server part");
  expect(server?.imports).toEqual(["@statewalker/core.kernel"]);
});

test("the same source gives the same hashes; one changed byte, a new hash for its half only", async () => {
  const a = (await buildFragmentArchive(copy("b1"), { shared: SHARED })).manifest.halves;
  const b = (await buildFragmentArchive(copy("b2"), { shared: SHARED })).manifest.halves;
  expect(b.runtime?.hash).toBe(a.runtime?.hash);
  expect(b.client?.hash).toBe(a.client?.hash);
  const changed = copy("b3");
  const index = join(changed, "src/index.ts");
  writeFileSync(index, readFileSync(index, "utf8").replace('"hello"', '"hellp"'));
  const c = (await buildFragmentArchive(changed, { shared: SHARED })).manifest.halves;
  expect(c.runtime?.hash).not.toBe(a.runtime?.hash);
  expect(c.client?.hash).toBe(a.client?.hash);
});

test("an archive that imports a platform module outside the shared map fails, naming it", async () => {
  const dir = copy("c");
  const index = join(dir, "src/index.ts");
  writeFileSync(
    index,
    `import { L10n } from "@statewalker/system.l10n/api";\nvoid L10n;\n${readFileSync(index, "utf8")}`,
  );
  await expect(buildFragmentArchive(dir, { shared: SHARED })).rejects.toThrow(
    /fragment\.archive-example.*"@statewalker\/system\.l10n\/api".*shared modules/,
  );
});

test("the platform's modules are host-provided; other libraries are the fragment's own", () => {
  expect(isHostSpecifier("@statewalker/core.kernel/a2ui")).toBe(true);
  expect(isHostSpecifier("@statewalker/system.files/api")).toBe(true);
  expect(isHostSpecifier("@statewalker/fragment.git/api")).toBe(true);
  // another fragment's other entries are library code: bundled into the archive that imports them
  expect(isHostSpecifier("@statewalker/fragment.git/repo")).toBe(false);
  expect(isHostSpecifier("@statewalker/system.files")).toBe(false);
  expect(isHostSpecifier("@statewalker/webrun-files")).toBe(false);
  expect(isHostSpecifier("valibot")).toBe(false);
});

test("the shared-modules map names each module by its specifier", async () => {
  const shared = await buildSharedModules(["@statewalker/core.kernel"], { from: fixture });
  expect(shared.specifiers).toEqual(["@statewalker/core.kernel"]);
  expect(shared.modules["@statewalker/core.kernel"]).toBeDefined();
  expect(shared.hash).toMatch(/^[0-9a-f]{16}$/);
  expect(shared.bytes).toBeGreaterThan(0);
});

test("one code id gets only the shared modules its imports reach", async () => {
  // measured on workerd (#979): every module a dynamic worker is given costs memory per code id,
  // imported or not, so each code id gets the part of the map it reaches
  const shared = await buildSharedModules(
    ["@statewalker/core.kernel", "@statewalker/core.kernel/a2ui"],
    { from: fixture },
  );
  const kernel = modulesFor(shared, ["@statewalker/core.kernel"]);
  expect(kernel["@statewalker/core.kernel"]).toBeDefined();
  expect(kernel["@statewalker/core.kernel/a2ui"]).toBeUndefined();
  // with what it re-exports and the chunks it imports
  for (const name of Object.keys(kernel)) expect(shared.modules[name]).toBe(kernel[name]);
  expect(Object.keys(kernel).length).toBeLessThan(Object.keys(shared.modules).length);
  const both = modulesFor(shared, ["@statewalker/core.kernel", "@statewalker/core.kernel/a2ui"]);
  expect(Object.keys(both).sort()).toEqual(Object.keys(shared.modules).sort());
  expect(() => modulesFor(shared, ["@statewalker/system.l10n/api"])).toThrow(/system\.l10n\/api/);
});

test("what a half reaches only at run time is optional, not an import the host must provide", async () => {
  const dir = copy("d");
  const index = join(dir, "src/index.ts");
  writeFileSync(
    index,
    [
      readFileSync(index, "utf8"),
      'export const later = () => import("an-optional-module-that-is-not-installed");',
      // a lazy load as a statement, the form a regular expression would take for a static import
      'export function warm() {\n  import("another-optional-module").then(() => {});\n}',
    ].join("\n"),
  );
  const { runtime } = (await buildFragmentArchive(dir, { shared: SHARED })).manifest.halves;
  expect(runtime.imports).toEqual(["@statewalker/core.kernel"]);
  expect(runtime.optional).toEqual([
    "an-optional-module-that-is-not-installed",
    "another-optional-module",
  ]);
});

test("an archive may be written outside the workspace", async () => {
  const out = mkdtempSync(join(tmpdir(), "archive-out-"));
  try {
    const { manifest, dir } = await buildFragmentArchive(copy("e"), { shared: SHARED, out });
    expect(dir).toBe(out);
    expect(manifest.id).toBe("org.example.archived");
    expect(existsSync(join(out, manifest.halves.runtime.file))).toBe(true);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
