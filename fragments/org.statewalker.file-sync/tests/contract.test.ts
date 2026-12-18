// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, a link's parts, and `./host`'s mesh registration.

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
