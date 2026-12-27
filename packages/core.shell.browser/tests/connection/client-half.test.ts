// The client halves a page runs (statewalker/statewalker-platform#724): its build's, and an
// installed archive's, checked against its hash and linked to the page's shared modules, for the
// runtime's owner only. Every other address is refused.

import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ClientHalfSource, linkImports, loadClientHalf } from "../../src/connection/index.js";

const BASE = new URL("https://app.example/build/");
const ID = "org.example.shown";
const CODE = 'import { useState } from "react";\nexport const activate = () => useState;';
const HASH = createHash("sha256").update(CODE).digest("hex").slice(0, 16);
const installed = {
  id: ID,
  module: `archives/${ID}/${HASH}.js`,
  hash: HASH,
  components: ["Shown"],
};
const SHARED = { react: "shared/0.js" };
const HALF = { activate() {} };

let blobs: Blob[];
beforeEach(() => {
  blobs = [];
  URL.createObjectURL = (blob) => `blob:${blobs.push(blob as Blob)}`;
  URL.revokeObjectURL = () => {};
});
afterEach(() => vi.restoreAllMocks());

function source(over: Partial<ClientHalfSource> = {}, shared: object | null = SHARED) {
  const load = vi.fn(async (_url: string): Promise<unknown> => HALF);
  const read = vi.fn(async () => CODE);
  return {
    base: BASE,
    owner: async () => true,
    read,
    load,
    fetch: (async () =>
      shared
        ? Response.json(shared)
        : new Response("<!doctype html>", { status: 200 })) as typeof fetch,
    ...over,
  };
}

it("imports a client half of the page's build from where the build is", async () => {
  const s = source();
  const info = { id: ID, module: `fragments/${ID}.js`, components: [] };
  expect(await loadClientHalf(info, s)).toEqual({ half: HALF });
  expect(s.load).toHaveBeenCalledWith(`${BASE.href}fragments/${ID}.js`);
});

it("refuses an address that is neither the build's nor an installed archive's", async () => {
  for (const info of [
    { module: "https://evil.example/x.js" },
    { module: "../elsewhere.js" },
    { module: "blob:https://app.example/1" },
    { module: "https://evil.example/x.js", hash: HASH },
    { module: `archives/${ID}/0000000000000000.js`, hash: HASH },
    { module: `archives/${ID}/x.js`, hash: "x" },
  ]) {
    const s = source();
    await expect(loadClientHalf({ id: ID, components: [], ...info }, s)).rejects.toThrow(
      /No client half of this application/,
    );
    expect(s.load).not.toHaveBeenCalled();
    expect(s.read).not.toHaveBeenCalled();
  }
});

it("runs an installed client half linked to the page's shared modules", async () => {
  const s = source();
  expect(await loadClientHalf(installed, s)).toEqual({ half: HALF });
  expect(s.read).toHaveBeenCalledWith(ID, HASH);
  expect(s.load).toHaveBeenCalledWith("blob:1");
  expect(blobs).toHaveLength(1);
});

it("does not run code that does not match its hash", async () => {
  const s = source({ read: async () => `${CODE} // changed` });
  expect(await loadClientHalf(installed, s)).toMatchObject({
    refused: "failed",
    error: expect.objectContaining({ message: expect.stringMatching(/does not match its hash/) }),
  });
  expect(s.load).not.toHaveBeenCalled();
});

it("runs none for somebody else than the owner, nor on a page that shares no modules", async () => {
  const absent = vi.fn(async () => {
    throw new Error("not in the build");
  });
  for (const [s, refused] of [
    [source({ owner: async () => false, load: absent }), "not-owner"],
    [source({ load: absent }, null), "off"],
  ] as const) {
    expect(await loadClientHalf(installed, s)).toEqual({ refused });
    expect(s.read).not.toHaveBeenCalled();
  }
  // the build's own half of that fragment is taken, if it has one
  const s = source({ owner: async () => false });
  expect(await loadClientHalf(installed, s)).toEqual({ half: HALF });
  expect(s.load).toHaveBeenCalledWith(`${BASE.href}fragments/${ID}.js`);
  expect(s.read).not.toHaveBeenCalled();
});

it("links static and dynamic imports, and names those the page does not share", async () => {
  const shared = new Map([["react", "https://app.example/build/shared/0.js"]]);
  const code = [
    'import R, { useState } from "react";',
    'export { memo } from "react";',
    "const text = 'import x from \"react\"';",
    'const later = () => import("react");',
    'const other = () => import("not-shared");',
    "const here = import.meta.url;",
  ].join("\n");
  expect(await linkImports(code, ID, shared)).toBe(
    [
      'import R, { useState } from "https://app.example/build/shared/0.js";',
      'export { memo } from "https://app.example/build/shared/0.js";',
      "const text = 'import x from \"react\"';",
      'const later = () => import("https://app.example/build/shared/0.js");',
      'const other = () => import("not-shared");',
      "const here = import.meta.url;",
    ].join("\n"),
  );
  await expect(
    linkImports('import "d3";\nimport "@statewalker/core.host.browser";', ID, shared),
  ).rejects.toThrow(`${ID} imports "d3", "@statewalker/core.host.browser"`);
});
