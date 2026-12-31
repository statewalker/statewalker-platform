// The guide for agents (statewalker/statewalker-root#1173): its example, written as it says, builds
// with nothing to correct, and its cells read each other's names; an agent reads it with a command,
// and is told to by the assistant.

import { type AnyFragment, command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { ReadFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID, ReadGuide } from "../src/api.js";
import { EXAMPLE, EXAMPLE_DATA, INSTRUCTIONS } from "../src/guide.js";
import { start } from "./app.js";

const RAIN = "resource://w/rain";

const Told = declare("test.probe").command("told", {
  title: "Told",
  input: {},
  output: s.object({ told: s.array(s.string()) }),
});
const probe: AnyFragment = defineFragment({
  id: "test.probe",
  contributes: [
    command(Told, async ({ workspace }) => ({
      told: workspace.registry
        .match(workspace, AgentPlugin.id)
        .map((p) => String((p.create(workspace) as { instructions: unknown }).instructions)),
    })),
  ],
});

test("an agent is told of the guide, and reads it", async () => {
  const app = await start(["w"], [probe]);
  expect((await app.ok<{ told: string[] }>(app.alice, Told, {})).told).toEqual([INSTRUCTIONS]);
  const { guide } = await app.ok<{ guide: string }>(app.agent, ReadGuide, {});
  expect(guide).toContain(EXAMPLE);
  expect(guide).toContain(EXAMPLE_DATA);
});

test("the guide's example builds, and its cells read each other", async () => {
  const { alice, ok, write } = await start(["w"]);
  await write(
    alice,
    `${RAIN}/.project/manifest.json`,
    // no network here: the packages stay on the CDN
    JSON.stringify({ name: "rain", builders: [{ id: ID, packages: "cdn" }] }),
  );
  await write(alice, `${RAIN}/index.md`, EXAMPLE);
  await write(alice, `${RAIN}/rain.csv`, EXAMPLE_DATA);
  await ok(alice, Build, { project: "rain" });
  expect(
    (await ok<{ problems: unknown[] }>(alice, ListProblems, { project: "rain" })).problems,
  ).toEqual([]);
  const read = async (path: string) =>
    (await ok<{ text: string }>(alice, ReadFile, { uri: `${RAIN}/build/${path}` })).text;
  const page = await read("index.html.js");
  const cells = [...page.matchAll(/"inputs":(\[[^\]]*\]),"outputs":(\[[^\]]*\])/g)].map(
    ([, inputs, outputs]) => [JSON.parse(String(inputs)), JSON.parse(String(outputs))],
  );
  expect(cells).toContainEqual([["FileAttachment"], ["days"]]);
  expect(cells).toContainEqual([["view", "Inputs"], ["least"]]);
  expect(cells).toContainEqual([["Plot", "days", "least"], []]);
  expect(page).toContain("rain.csv");
  // what the guide says is there without an import is asked of the runtime, not imported
  expect(page).not.toMatch(/import .*npm:/);
});
