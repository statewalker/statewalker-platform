// What a member is asked when their agent's call waits on them (statewalker/statewalker-platform#900):
// the command by its title and its values as text, in the interface language; and what they allow for
// a conversation is not asked again there, but in another one, and for a command that always asks.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment, withServer } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import {
  dialogsView,
  SetSetting,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ASK_FIRST } from "../src/api.js";
import texts from "../src/l10n/index.js";
import { toolName, turnHost } from "../src/session.js";
import { RUN } from "../src/tools.js";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const assistant = await fragmentPackage(new URL("..", import.meta.url));
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

const ID = "org.example.list";
const anything = { input: s.json<object>({ type: "object" }), output: s.json<Json>({}) };
const Add = commandToken(`${ID}/add`, { title: "Add Line", expose: ["agent"], ...anything });
const Repeat = commandToken(`${ID}/repeat`, {
  title: "Repeat",
  expose: ["agent"],
  tags: [ASK_FIRST],
  ...anything,
});
/** One call of a turn, as the harness takes it: the gate, then the approval it waits on. */
const Call = commandToken(`${ID}/call`, { title: "Call", ...anything });
const list = defineFragment({
  id: ID,
  contributes: [
    command(Add, async () => ({})),
    command(Repeat, async () => ({})),
    command(Call, async (ctx, given) => {
      const { tool, args, thread, kind = "host" } = given as Json;
      const host = turnHost(ctx, "", thread);
      const rule = await host.gate?.({ tool, kind, args });
      const reason = rule?.decision === "ask" ? rule.reason : "It changes a file.";
      return { rule, allowed: await host.approve?.({ id: "1", reason, action: { method: tool } }) };
    }),
  ],
});

async function setUp() {
  const app = await testApplication([l10n, workbench, agents, assistant, list, texts], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(WORKBENCH_VIEW));
  const views = [dialogsView("alice"), WORKBENCH_VIEW];
  let last = "";
  const answer = async (choice: string): Promise<Json> => {
    const at = () => views.find((v) => tab.model(v)?.dialog && tab.model(v).dialog.id !== last);
    await tab.until(() => at());
    const view = at() as string;
    const { dialog } = tab.model(view);
    last = dialog.id;
    await tab.act(view, "answer", { id: dialog.id, choice });
    return dialog;
  };
  return { run, answer };
}
const choices = (dialog: Json) => dialog.choices.map((c: Json) => c.id);

test("a command is asked about by its title, with its values as text, in the reader's language", async () => {
  const { run, answer } = await setUp();
  const one = run(Call, { tool: toolName(Add.id), args: { text: "milk", at: 2 }, thread: "a" });
  const asked = await answer("deny");
  expect(asked.title).toBe('Allow "Add Line"?');
  expect(asked.message).toBe(`An agent asks to run "Add Line" (${Add.id}).\n\ntext: milk\nat: 2`);
  expect(await one).toMatchObject({ allowed: false });
  await run(SetSetting, { key: "system.l10n/locale", value: "fr", scope: "user" });
  const two = run(Call, { tool: toolName(Add.id), args: {}, thread: "a" });
  expect((await answer("allow")).title).toBe("Autoriser « Add Line » ?");
  expect(await two).toMatchObject({ allowed: true });
});

test("what is allowed in a conversation is asked again in another one only", async () => {
  const { run, answer } = await setUp();
  const add = (thread: string, tool = toolName(Add.id), args: object = { text: "x" }) =>
    run(Call, { tool, args, thread });
  const first = add("a");
  expect(choices(await answer("conversation"))).toEqual(["allow", "conversation", "deny"]);
  expect(await first).toMatchObject({ allowed: true });
  // no dialog, called as itself or through `run_command`
  expect(await add("a")).toMatchObject({ allowed: true });
  expect(await add("a", RUN, { command: Add.id, args: { text: "y" } })).toMatchObject({
    allowed: true,
  });
  const other = add("b");
  await answer("deny");
  expect(await other).toMatchObject({ allowed: false });
});

test("a command that always asks, and the shell, are allowed once at a time", async () => {
  const { run, answer } = await setUp();
  for (const call of [
    { tool: toolName(Repeat.id), args: {}, thread: "a" },
    { tool: "bash", kind: "files", args: { command: "ls" }, thread: "a" },
  ]) {
    const asked = run(Call, call);
    expect(choices(await answer("allow"))).toEqual(["allow", "deny"]);
    await asked;
  }
});
