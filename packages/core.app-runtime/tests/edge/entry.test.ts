// The edge's interface is one function: the MCP server behind `/mcp/<user>/<name>` is part of its
// implementation, reached through `edge` (statewalker/statewalker-root#851).

import { expect, test } from "vitest";
import * as entry from "../../src/edge/index.js";

test("the entry exports edge alone", () => {
  expect(Object.keys(entry)).toEqual(["edge"]);
});
