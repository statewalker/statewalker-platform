// The fragment's contract as a package: its id is its api's ID, every command is under it, the
// tokens are plain data, and the package pairs its halves.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { ASK_FIRST } from "@statewalker/fragment.assistant/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { SCRIPT_TYPES } from "../src/script-types.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));
const commands = Object.values(api).filter(
  (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
) as { id: string; access?: string; expose?: unknown }[];

test("the fragment is its api's ID; every command is under it; which ones agents have", () => {
  expect(fragment.id).toBe(api.ID);
  expect(commands).toHaveLength(31);
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
  // a person's alone: the grant, the variables, erasing all data, and what a view does
  const people = commands.filter((c) => !c.expose).map((c) => c.id.slice(api.ID.length + 1));
  expect(people.sort()).toEqual(
    [
      ...[
        "set-grant",
        "set-variable",
        "remove-variable",
        "set-source",
        "remove-source",
        "erase-data",
        "resume",
      ],
      ...["run-file", "show", "show-data", "show-access"],
    ].sort(),
  );
  for (const c of commands) if (c.expose) expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  expect(api.SetSchedule.tags).toContain(ASK_FIRST);
  expect(api.RunScript.access).toBe("write");
  expect(api.StopRun.access).toBe("write");
  // an administrator's alone
  for (const c of [api.SetGrant, api.SetSource, api.RemoveSource]) expect(c.access).toBe("admin");
  // reading the data and changing it are two commands
  expect(api.QueryData.access).toBe("read");
  for (const c of [
    api.ChangeData,
    api.DeleteBlob,
    api.CopyData,
    api.EraseData,
    api.UseVersion,
    api.SetDeploy,
    api.SetPage,
    api.SetSchedule,
    api.RemoveSchedule,
    api.SetVariable,
    api.RemoveVariable,
    api.ResumeRuns,
  ])
    expect(c.access).toBe("write");
});

test("every command declares its title, its output and descriptions; the tokens are plain data", () => {
  expect(contractProblems(api)).toEqual([]);
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(fragment.bindings).toMatchObject({ loader: true });
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
    ...commands.map(() => "command"),
    "viewType",
    "viewType",
    "viewType",
    "settingsGroup",
    ...["setting", "setting", "setting", "setting"],
  ]);
  expect(Object.keys(fragment.server ?? {}).sort()).toEqual(
    [
      ...["build", "rpc", "run", "runs", "start", "state", "stop", "wait"],
      ...["committed", "use", "versions"],
      ...["fetch", "answer"],
      ...["alarm", "follow", "told", "turn"],
      ...["resume", "resumeNow", "toldWaiting"],
      ...["grant", "setGrant", "aiUsed", "variables", "setVariable", "removeVariable"],
      ...["sources", "setSource"],
      // the data instance's
      ...["asked", "blobs", "deleteBlob", "getBlob", "query", "tables", "tablesOf"],
      // the main one's, over the others
      ...["eraseOf", "copyOf", "keyOf", "moved", "used", "load", "made", "notMade", "touched"],
      // a release's
      ...["eraseAll", "stopAll", "take", "portable", "install"],
      ...["export", "import"],
    ].sort(),
  );
});

test("the editor is told what a script is given, word for word", () => {
  const api = readFileSync(new URL("../src/api.ts", import.meta.url), "utf8");
  const from = api.indexOf("/** A script's second argument");
  expect(SCRIPT_TYPES.trim()).toBe(api.slice(from, api.indexOf("// ---- the contract")).trim());
});
