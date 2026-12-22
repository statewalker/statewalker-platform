// The mesh a host joined is one per realm (statewalker/statewalker-platform#369): kept on
// `globalThis` under a registered symbol, so a Worker bundle imported into the host's realm, with
// its own copy of this module, sees the mesh the host's script joined.

import { expect, test } from "vitest";
import { hostMesh, joinHostMesh } from "../../src/mesh/host-mesh.js";

test("a host joins a mesh and leaves it; another copy of the module sees the same one", () => {
  expect(hostMesh()).toBeUndefined();
  const mesh = { self: "peer-a", fetch: async () => new Response("ok") };
  const leave = joinHostMesh(mesh);
  expect(hostMesh()).toBe(mesh);
  // what another copy of the module reads: the registered symbol on globalThis
  expect((globalThis as Record<symbol, unknown>)[Symbol.for("statewalker.host-mesh")]).toBe(mesh);
  leave();
  expect(hostMesh()).toBeUndefined();
});

test("leaving a mesh someone else joined since changes nothing", () => {
  const a = { self: "a", fetch: async () => new Response() };
  const b = { self: "b", fetch: async () => new Response() };
  const leaveA = joinHostMesh(a);
  const leaveB = joinHostMesh(b);
  leaveA();
  expect(hostMesh()).toBe(b);
  leaveB();
});
