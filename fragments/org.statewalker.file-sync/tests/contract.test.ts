// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, its contract is complete and plain data, its menu item is its command's, a link's
// parts, and `./host`'s mesh registration.

import { readFileSync } from "node:fs";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { parseLink } from "../src/commands.js";
import { hostMesh, joinMesh } from "../src/host.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.file-sync, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.file-sync");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const ids = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => String(v.id));
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) expect(id.startsWith(`${api.ID}/`), id).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu item is its command's declaration: View > Sync with Another Server; no client half", () => {
  const contributions = fragment.contributes ?? [];
  const show = contributions.find((c) => c.kind === "command" && c.id === api.ShowSync.id) as
    | { title?: string; menus?: object[] }
    | undefined;
  expect(show?.menus).toEqual([
    {
      kind: "menu",
      command: api.ShowSync.id,
      menu: "view",
      title: "Sync with Another Server",
      order: 1,
      icon: "refresh-cw",
    },
  ]);
  expect(contributions.filter((c) => c.kind === "menu")).toEqual([]);
  expect(contributions.find((c) => c.kind === "viewType")).toMatchObject({
    type: api.SYNC_TYPE,
    title: "Sync with Another Server",
    icon: "refresh-cw",
    on: [api.SyncChanged.id],
  });
  expect(fragment.client).toBeUndefined();
});

test("a share's link is checked by Join's input: what parseLink reads, and nothing else", () => {
  const pattern = new RegExp(
    String((api.Join.input?.properties?.link as { pattern?: string } | undefined)?.pattern),
  );
  const good = ["httpeers://peer-a/alice/files/abc234#G.r-a_nt", "  httpeers://p/u/n/s/#g  "];
  for (const link of good) {
    expect(pattern.test(link), link).toBe(true);
    expect(() => parseLink(link), link).not.toThrow();
  }
  for (const link of [
    "",
    "httpeers://peer-a/alice/files#g",
    "httpeers://peer-a/alice/files/abc",
    "httpeers://peer-a/alice/files/abc#",
    "httpeers://peer-a/alice/files/abc#  ",
    "https://x/a/b/c#g",
    "file:///x#g",
  ])
    expect(pattern.test(link), link).toBe(false);
});

test("a link is its remote and its grant; anything else is refused", () => {
  expect(parseLink("httpeers://peer-a/alice/files/abc234#G.r-a_nt")).toMatchObject({
    url: "httpeers://peer-a/alice/files/abc234",
    grant: "G.r-a_nt",
    peer: "peer-a",
    user: "alice",
    name: "files",
    share: "abc234",
  });
  const bad = [
    "",
    "httpeers://peer-a/alice/files#g",
    "httpeers://peer-a/alice/files/abc",
    "https://x/a/b/c#g",
    "file:///x#g",
  ];
  for (const link of bad) expect(() => parseLink(link), link).toThrow("Not a share's link");
});

test("./host: the host joins a mesh and leaves it", () => {
  expect(hostMesh()).toBeUndefined();
  const link = { self: "p", fetch: async () => new Response() };
  const leave = joinMesh(link);
  expect(hostMesh()).toBe(link);
  leave();
  expect(hostMesh()).toBeUndefined();
});

// The amended declaration API (statewalker/statewalker-root#1020): the tokens built by
// `declare(ID)` from core.sdk's schemas equal those of the Valibot API before it, kept in
// tests/fixtures/api-before.json.
test("its tokens are those of the API before declare(ID) and core.sdk's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify((api as Record<string, unknown>)[name])), name).toEqual(value);
});

test("the runtime half stands alone: no server part, no version; its contributions are data", () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(0);
});
