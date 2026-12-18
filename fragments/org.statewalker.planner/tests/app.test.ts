// The planner on its own test application (statewalker-platform#338): the fragment, the assistant
// whose plugin point it joins, and what the assistant requires (system.l10n, system.workbench, the
// model proxy). Tested through the assistant's commands: its plugin joins every session while it
// is installed, and leaves with it.

import { testApplication } from "@statewalker/core.host.node/testing";
import assistant from "@statewalker/fragment.assistant";
import { Send } from "@statewalker/fragment.assistant/api";
import modelProxy from "@statewalker/fragment.model-proxy";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import planner from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are JSON
const lastReply = (r: any) => String(r.events.at(-1)?.text ?? "");

test("the planner's instructions, skill and agent join a session, and leave with the fragment", async () => {
  const app = await testApplication([l10n, workbench, modelProxy, assistant, planner]);
  const joined = lastReply(await app.run(Send, { text: "plugins" }));
  expect(joined).toContain(ID);
  expect(joined).toContain("day-plan");
  expect(joined).toContain("organizer");
  await app.call("remove", ID);
  expect(lastReply(await app.run(Send, { text: "plugins" }))).not.toContain("day-plan");
  await app.call("install", ID);
  expect(lastReply(await app.run(Send, { text: "plugins" }))).toContain("day-plan");
  app.sleep();
});

test("the planner has no command of its own: nothing for agents or people to run", async () => {
  const app = await testApplication([l10n, workbench, modelProxy, assistant, planner]);
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_planner__"))).toEqual([]);
  app.sleep();
});
