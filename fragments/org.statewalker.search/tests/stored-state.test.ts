// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const doc = {
  path: "guide/setup.md",
  hash: "h1",
  mtime: 1,
  size: 2,
  blocks: [{ key: "k", title: "Setup", text: "Install it", startLine: 1, endLine: 3 }],
};

test("reads the documents, index names and scans stored in the format before state", async () => {
  const project = "resource://notes";
  const one = serverInstance(server, {
    [`doc/${encodeURIComponent(project)}/guide/setup.md`]: doc,
    [`index/${project}`]: "i1",
    "index/next": 1,
    [`scanned/${project}`]: 7,
  });
  expect(await one.call("docs", { project, prefix: "" })).toEqual([
    { path: "guide/setup.md", hash: "h1", mtime: 1, size: 2 },
  ]);
  expect(
    await one.call("status", [{ project, prefix: "guide" }], { meaning: false, parts: false }),
  ).toEqual([{ project, documents: 1, blocks: 1, indexed: 7 }]);
  expect(await one.call("block", project, "guide/setup.md")).toMatchObject({ text: "Install it" });
  await one.call("touch", project, "guide/setup.md", 9, 10);
  expect(one.stored()[`doc/${encodeURIComponent(project)}/guide/setup.md`]).toMatchObject({
    mtime: 9,
    size: 10,
  });
});
