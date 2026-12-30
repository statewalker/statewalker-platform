// A fragment's manifest (src/manifest.ts) and the archive a host runs from it (src/archive.ts): the
// fields and where each comes from, what a release must say, what a host refuses and what it ignores.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  type ArchiveManifest,
  archiveFile,
  archiveFiles,
  archiveHash,
  archiveOf,
  checkFiles,
  checkRelease,
  definitionFacts,
  FRAGMENT_SCHEMA,
  type FragmentManifest,
  type FragmentPackage,
  fragmentManifest,
  hash16,
  isHostSpecifier,
  manifestText,
  readFragmentFacts,
  readManifest,
  unsharedImports,
  unversionedDependencies,
} from "../src/archive.js";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  viewToken,
} from "../src/index.js";
import { s } from "../src/schema.js";

const ID = "org.example.x";
const input = s.json<Record<string, never>>({ type: "object" });
const token = (name: string, more: object) =>
  commandToken(`${ID}/${name}`, { title: name, input, output: s.json<string>({}), ...more });
const definition = defineFragment({
  id: ID,
  title: "Example",
  bindings: { loader: true },
  requires: [
    adapterToken("org.statewalker.build/builder"),
    adapterToken("system.files/files"),
    adapterToken("runtime/jobs"),
    viewToken("text"),
  ],
  contributes: [
    command(token("look", { access: "read", expose: ["agent"] }), async () => ""),
    command(token("write", { expose: ["mcp"] }), async () => ""),
    command(token("reset", { access: "admin" }), async () => "", { title: "Reset all" }),
    adapter(adapterToken<object>(`${ID}/own`), () => ({})),
  ],
});
const pkg: FragmentPackage = {
  name: "@example/x",
  version: "1.4.0",
  description: "An example",
  dependencies: {
    "@statewalker/core.sdk": "^1.2.0",
    "@statewalker/fragment.build": "workspace:^",
    "@statewalker/system.files": "catalog:",
  },
};
const versions = { "@statewalker/fragment.build": "0.4.1", "@statewalker/system.files": "1.0.3" };
const source = { repository: "https://example.org/x.git", commit: "a".repeat(40) };

const runtime = { code: "export default 1;", imports: ["@statewalker/core.sdk"], optional: [] };
const files = async () =>
  archiveFiles(
    {},
    {
      runtime: await archiveFile("runtime", runtime),
      server: await archiveFile("server", { code: "é", imports: [], optional: ["node:fs"] }),
      client: await archiveFile("client", { code: "c", imports: ["react"], optional: [] }),
      styles: await archiveFile("styles", { code: "s", imports: [], optional: [] }),
    },
  );
const made = async (more: Partial<Parameters<typeof fragmentManifest>[0]> = {}) =>
  fragmentManifest({
    pkg,
    facts: definitionFacts(definition),
    files: await files(),
    versions,
    source,
    ...more,
  });

test("the manifest holds every field, each from its source", async () => {
  const manifest = await made();
  expect(manifest).toEqual({
    manifestVersion: 1,
    id: ID,
    version: "1.4.0",
    package: "@example/x",
    title: "Example",
    description: "An example",
    source,
    platform: "^1.2.0",
    hosts: ["node", "workerd", "cloudflare", "browser"],
    // the runtime's own tokens come with the platform; any fragment may provide a shared name
    requires: [
      {
        kind: "adapter",
        token: "org.statewalker.build/builder",
        fragment: "org.statewalker.build",
        range: "^0.4.1",
      },
      { kind: "adapter", token: "system.files/files", fragment: "system.files", range: "^1.0.3" },
      { kind: "view", token: "text" },
    ],
    permissions: {
      enforced: { bindings: ["loader"] },
      declared: {
        network: [],
        adminCommands: [`${ID}/reset`],
        agentCommands: [`${ID}/look`, `${ID}/write`],
        fragments: ["org.statewalker.build", "system.files"],
      },
    },
    commands: [
      { id: `${ID}/look`, title: "look", access: "read", agents: true },
      { id: `${ID}/write`, title: "write", access: "write", agents: true },
      { id: `${ID}/reset`, title: "Reset all", access: "admin", agents: false },
    ],
    files: [
      {
        role: "runtime",
        file: "runtime.js",
        size: 17,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        imports: ["@statewalker/core.sdk"],
      },
      expect.objectContaining({
        role: "server",
        file: "server.js",
        size: 2,
        optional: ["node:fs"],
      }),
      expect.objectContaining({ role: "client", file: "client.js", imports: ["react"] }),
      expect.objectContaining({ role: "styles", file: "client.css" }),
    ],
    dataVersion: 1,
  });
  expect(readManifest(manifest)).toBe(manifest);
  checkRelease(manifest);
});

test("the author says its hosts, addresses, data version and other ranges in package.json", async () => {
  const facts = definitionFacts(definition);
  const manifest = await made({
    facts: {
      ...facts,
      declared: { commands: [], requires: [{ kind: "view", token: "com.acme.maps/map" }] },
    },
    pkg: {
      ...pkg,
      statewalker: {
        hosts: ["node"],
        network: ["https://api.example.org"],
        dataVersion: 3,
        requires: { "com.acme.maps": "^2.0.0", "com.acme.notes": "^1.0.0" },
      },
    },
  });
  expect(manifest).toMatchObject({
    hosts: ["node"],
    dataVersion: 3,
    requires: [
      { fragment: "com.acme.maps", range: "^2.0.0" },
      // no token of it is required: an application lists its fragments this way
      { kind: "fragment", token: "com.acme.notes", fragment: "com.acme.notes", range: "^1.0.0" },
    ],
    permissions: { declared: { network: ["https://api.example.org"] } },
  });
});

test("a range that package.json does not hold is of the installed version", async () => {
  expect(unversionedDependencies(pkg)).toEqual([
    "@statewalker/fragment.build",
    "@statewalker/system.files",
  ]);
  const platform = async (range: string) =>
    (
      await made({
        pkg: { ...pkg, dependencies: { "@statewalker/core.sdk": range } },
        versions: { "@statewalker/core.sdk": "1.2.3" },
      })
    ).platform;
  expect(await platform("workspace:^")).toBe("^1.2.3");
  expect(await platform("workspace:~")).toBe("~1.2.3");
  expect(await platform("workspace:*")).toBe("1.2.3");
  expect(await platform("workspace:^1.1.0")).toBe("^1.1.0");
  expect(await platform("catalog:platform")).toBe("^1.2.3");
});

describe("a release", () => {
  test("needs a version, a source, and a range for all it uses", async () => {
    const refused = async (more: Parameters<typeof made>[0], why: RegExp) => {
      const manifest = await made(more);
      // an archive for development has them all
      expect(readManifest(manifest)).toBe(manifest);
      expect(() => checkRelease(manifest)).toThrow(why);
    };
    await refused({ pkg: { ...pkg, version: "0.0.0" } }, /needs a version.*0\.0\.0/);
    await refused({ pkg: { ...pkg, version: undefined } }, /needs a version/);
    await refused({ source: undefined }, /source repository and commit/);
    await refused({ versions: {} }, /no range for org\.statewalker\.build/);
    await refused({ pkg: { ...pkg, dependencies: {} } }, /dependency on @statewalker\/core\.sdk/);
    await refused({ facts: { id: ID } }, /its commands, its requirements and its permissions/);
  });
});

describe("a host", () => {
  test("refuses a manifest version it does not know, and ignores a field it does not know", async () => {
    const manifest = await made();
    expect(() => readManifest({ ...manifest, manifestVersion: 2 })).toThrow(
      /org\.example\.x.*version 2.*reads version 1/,
    );
    const more = { ...manifest, icon: "x.svg", files: manifest.files.map((f) => ({ ...f, a: 1 })) };
    expect(archiveOf(more as FragmentManifest).halves.runtime.file).toBe("runtime.js");
  });

  test.each<[string, (m: FragmentManifest) => unknown, RegExp]>([
    ["no id", (m) => ({ ...m, id: undefined }), /not valid/],
    ["a version that is not semantic", (m) => ({ ...m, version: "1.0" }), /\/version/],
    ["an unknown host", (m) => ({ ...m, hosts: ["mars"] }), /\/hosts/],
    [
      "a file outside the archive",
      (m) => ({ ...m, files: [{ ...m.files[0], file: "../x.js" }] }),
      /\/files/,
    ],
    ["no runtime half", (m) => ({ ...m, files: m.files.slice(1) }), /\/files/],
    [
      "two files of one role",
      (m) => ({ ...m, files: [m.files[0], m.files[0]] }),
      /two files of one role/,
    ],
  ])("refuses %s", async (_name, change, why) => {
    const manifest = await made();
    expect(() => readManifest(change(manifest))).toThrow(why);
  });

  test("runs the halves the files give, with the bindings that are enforced", async () => {
    const manifest = await made();
    const archive = archiveOf(manifest);
    expect(archive).toMatchObject({
      id: ID,
      version: "1.4.0",
      bindings: { loader: true },
      halves: {
        runtime: { file: "runtime.js", hash: await hash16(runtime.code) },
        server: { file: "server.js", optional: ["node:fs"] },
        client: { file: "client.js" },
      },
      styles: { file: "client.css", hash: await hash16("s") },
    });
    // read again, it is the same: what a store keeps
    expect(archiveOf(archive)).toEqual(archive);
    expect(await archiveHash(archive)).toBe(await hash16(manifestText(manifest)));
  });

  test("checks each file against its whole hash", async () => {
    const archive = archiveOf(await made());
    const all = { "runtime.js": runtime.code, "server.js": "é", "client.js": "c" };
    await expect(checkFiles(archive, all)).rejects.toThrow(/no file client\.css/);
    const whole = { ...all, "client.css": "s" };
    expect(await checkFiles(archive, { ...whole, "other.js": "" })).toEqual(whole);
    await expect(checkFiles(archive, { ...whole, "client.css": "t" })).rejects.toThrow(
      /client\.css doesn't match its hash/,
    );
  });

  test("reads an archive built before manifests had a version, under the hash it had", async () => {
    const half = { file: "runtime.0123456789abcdef.js", hash: "0123456789abcdef", imports: [] };
    const old: ArchiveManifest = {
      id: ID,
      version: "1.0.0",
      package: "x",
      halves: { runtime: half },
    };
    expect(archiveOf(old)).toBe(old);
    expect(await archiveHash(old)).toBe(
      await hash16(`${ID}\n1.0.0\nruntime:${half.hash}\nserver:\nclient:`),
    );
  });
});

test("a server part in the definition is served by the runtime half", async () => {
  const facts = readFragmentFacts('defineFragment({id:"a",server:defineServer({})})');
  expect(facts).toEqual({ id: "a", server: true });
  const listed = archiveFiles(facts, { runtime: await archiveFile("runtime", runtime) });
  expect(listed.map((f) => [f.role, f.file])).toEqual([
    ["runtime", "runtime.js"],
    ["server", "runtime.js"],
  ]);
});

test("a host provides the core packages and the system fragments' tokens, and nothing else", () => {
  expect(isHostSpecifier("@statewalker/core.sdk/a2ui")).toBe(true);
  expect(isHostSpecifier("@statewalker/system.files/api")).toBe(true);
  for (const packed of [
    "@statewalker/fragment.git/api",
    "@statewalker/fragment.git/project",
    "@statewalker/system.files",
    "@statewalker/system.files/content",
    "@statewalker/webrun-files",
    "valibot",
  ])
    expect(isHostSpecifier(packed), packed).toBe(false);
  expect(unsharedImports("runtime", ["@statewalker/core.sdk", "node:fs"], [])).toEqual([
    "@statewalker/core.sdk",
  ]);
  expect(unsharedImports("server", ["@statewalker/core.sdk"])).toEqual([]);
  expect(unsharedImports("client", ["react", "@statewalker/core.host"])).toEqual([
    "@statewalker/core.host",
  ]);
});

test("the published JSON Schema is the one a host checks with", () => {
  const file = new URL("../src/fragment.schema.json", import.meta.url);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(FRAGMENT_SCHEMA);
});
