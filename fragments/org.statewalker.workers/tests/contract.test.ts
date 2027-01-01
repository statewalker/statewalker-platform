// The fragment's contract as a package: its id is its api's ID, every command is under it, the
// tokens are plain data, and the package pairs its halves.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID; every command is under it; agents only read", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
  ) as { id: string }[];
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
  const exposed = Object.values(api).filter(
    (v) => typeof v === "object" && "expose" in v && v.expose,
  );
  expect(exposed).toEqual([api.ReadWorker, api.ReadLog]);
});

test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    ...["adapter", "adapter", "adapter", "adapter", "adapter", "adapter", "adapter"],
    ...["command", "command", "command", "command", "command", "command", "command"],
    ...["command", "viewType"],
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual([
    ...["fetch", "answer", "visit", "alarm", "objects", "log", "failing", "clear", "unclear"],
    "erase",
    ...["variables", "setVariable", "removeVariable", "use", "forget", "host", "keyOf", "moved"],
    ...["at", "used"],
  ]);
});
