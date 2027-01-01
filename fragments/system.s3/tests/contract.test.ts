// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and declares its title, output and descriptions, its tokens are plain data, its
// commands carry their menu items, it has no client half (its view type names its tab), and its
// declared errors fail with their code, data and message.

import { existsSync, readFileSync } from "node:fs";
import {
  CommandFailure,
  type Ctx,
  contractProblems,
  declaredContributions,
} from "@statewalker/core.sdk";
import { FilesRefreshed } from "@statewalker/system.explorer/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const src = new URL("../src/", import.meta.url);

test("the fragment is system.s3, its api's ID", () => {
  expect(api.ID).toBe("system.s3");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBe(6);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

// The amended declaration API (statewalker/statewalker-root#1020): the tokens built by
// `declare(ID)` from SDK schemas are those written before with `commandToken` and Valibot,
// kept in tests/fixtures/api-before.json.
test("its tokens are those of the API before declare(ID) and core.sdk's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  expect(Object.keys(before).sort()).toEqual(
    Object.entries(api)
      .filter(([, v]) => typeof v === "object")
      .map(([k]) => k)
      .sort(),
  );
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify((api as Record<string, unknown>)[name])), name).toEqual(value);
});

test("its contributions are data; the runtime half has no version", () => {
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.map((c) => c.kind)).toEqual([
    "command",
    "command",
    "command",
    "command",
    "command",
    "command",
    "adapter",
    "viewType",
    // its page of the help
    "adapter",
  ]);
});

test("no client half: the storages page's view type names its tab; its assets are in the package", () => {
  expect(fragment.client).toBeUndefined();
  const contributions = fragment.contributes ?? [];
  const storages = contributions.find((c) => c.kind === "viewType");
  expect(storages).toMatchObject({
    type: `${api.ID}/storages`,
    title: "S3 Storages",
    icon: "cloud",
    on: [api.StoragesChanged.id, FilesRefreshed.id],
  });
  for (const asset of fragment.assets ?? [])
    expect(existsSync(new URL(`assets/${asset}`, src)), asset).toBe(true);
});

test("its commands carry their menu items; adding one is the explorer's Mount", () => {
  const items = (fragment.contributes ?? []).flatMap((c) =>
    c.kind === "command" ? (c.menus ?? []) : c.kind === "menu" ? [c] : [],
  );
  expect(items.map(({ menu, command, title, group }) => ({ menu, command, title, group }))).toEqual(
    [{ menu: "settings", command: api.ShowStorages.id, title: "S3 Storages", group: undefined }],
  );
});

/** A command's handler, run on a workspace with no mounts. */
async function run(id: string, args: object, backends = ["s3"]) {
  const c = (fragment.contributes ?? []).find((x) => x.kind === "command" && x.id === id);
  if (c?.kind !== "command") throw new Error(`No command ${id}`);
  const ctx = {
    workspace: { mounts: () => [] },
    runtime: { backends: () => backends },
    get: () => ({}),
    t: async (_key: string, english: string) => english,
  } as unknown as Ctx;
  return c.run(ctx, args);
}

test("a storage no one has is a declared error: its code, its data, its message", async () => {
  const failure = await run(api.TestConnection.id, { id: "nope" }).catch((e) => e);
  expect(failure).toBeInstanceOf(CommandFailure);
  expect(failure).toMatchObject({
    code: "not-found",
    data: { id: "nope" },
    message: 'No S3 storage "nope"',
  });
  await expect(run(api.RemoveConnection.id, { id: "nope" })).rejects.toMatchObject({
    code: "not-found",
  });
});

test("an endpoint that is no URL is refused before anything is stored", async () => {
  const given = { endpoint: "ftp://x", bucket: "b", accessKeyId: "k", secretAccessKey: "s" };
  await expect(run(api.AddConnection.id, given)).rejects.toMatchObject({
    code: "not-endpoint",
    data: { endpoint: "ftp://x" },
    message: "Not an endpoint URL: ftp://x",
  });
});

test("a given storage id is checked by the input's schema", () => {
  const properties = api.AddConnection.input?.properties as Record<string, { pattern?: string }>;
  const id = properties?.id;
  expect(id?.pattern).toBe("^[a-z0-9][a-z0-9-]{0,39}$");
});

test("a server that connects no S3 says so, before it asks anything (#925)", async () => {
  await expect(run(api.AddConnection.id, {}, ["sqlite"])).rejects.toMatchObject({
    code: "no-s3",
    message: "This server connects no S3 storages",
  });
});
