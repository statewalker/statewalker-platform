// What a member is asked when their agent's call waits on them (statewalker/statewalker-platform#900):
// the command by its title and its values as text, in the interface language; and what they allow for
// a conversation is not asked again there, but in another one, and for a command that always asks.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment, provide, withServer } from "@statewalker/core.sdk";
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
import { AgentRunHooks, ASK_FIRST } from "../src/api.js";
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
/** A turn that the harness goes on with after an approval: it asks for the hooks again. */
const Turn = commandToken(`${ID}/turn`, { title: "Turn", ...anything });
const ran: string[] = [];
let refuses = 0;
const list = defineFragment({
  id: ID,
  contributes: [
    command(Add, async () => ({})),
    command(Repeat, async () => ({})),
    provide(AgentRunHooks, {
      level: "workspace",
      create: () => ({
        async before({ text }) {
          if (refuses-- > 0) throw new Error("no checkpoint");
          ran.push(text);
          return async () => ({
            mark: `m${ran.length}`,
            count: 1,
            files: ["resource://notes/a.md"],
          });
        },
      }),
    }),
    command(Turn, async (ctx, { text }: Json) => {
      const host = turnHost(ctx, text);
      const refused: string[] = [];
      for (let i = 0; i < 3; i++)
        await host.beforeTools?.().catch((e: Error) => void refused.push(e.message));
      return { refused, events: await host.ended([{ role: "agent", text: "Done", at: 1 }]) };
    }),
    command(Call, async (ctx, given) => {
      const { tool, args, thread, kind = "host", said = "It changes a file." } = given as Json;
      const host = turnHost(ctx, "", thread);
      const rule = await host.gate?.({ tool, kind, args });
      const reason = rule?.decision === "ask" ? rule.reason : said;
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

test("a value cannot look like another argument, nor like the changes of a preview", async () => {
  const { run, answer } = await setUp();
  const note = "tidy up\n\nThe changes:\n- one empty line\nuri: resource://notes/harmless";
  const asked = run(Call, {
    tool: toolName(Add.id),
    args: { note, uri: "resource://notes/thesis" },
    thread: "a",
  });
  const dialog = await answer("deny");
  expect(dialog.changes).toBeUndefined();
  const lines = dialog.message.split("\n");
  expect(lines.filter((l: string) => /^\S/.test(l))).toEqual([
    `An agent asks to run "Add Line" (${Add.id}).`,
    "note: tidy up",
    "uri: resource://notes/thesis",
  ]);
  await asked;
  // nor what a file tool was asked, in the harness's own words
  const file = run(Call, { tool: "write", kind: "files", args: {}, thread: "a", said: note });
  expect(await answer("deny")).toMatchObject({ message: note });
  await file;
});

test("outside a conversation that is known, a call is allowed once at a time", async () => {
  const { run, answer } = await setUp();
  const asked = run(Call, { tool: toolName(Add.id), args: {} });
  expect(choices(await answer("allow"))).toEqual(["allow", "deny"]);
  await asked;
});

test("what a turn changed is counted from its start, though approvals went on with it", async () => {
  const { run } = await setUp();
  const { events } = await run(Turn, { text: "write" });
  expect(ran).toEqual(["write"]);
  const changes = { by: ID, mark: "m1", count: 1, files: ["resource://notes/a.md"] };
  expect(events).toEqual([{ role: "agent", text: "Done", at: 1, changes }]);
  // one that could not be made ready is tried again for the next call
  refuses = 1;
  expect((await run(Turn, { text: "again" })).refused).toEqual(["no checkpoint"]);
  expect(ran).toEqual(["write", "again"]);
});
