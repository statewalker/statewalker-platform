// The assistant on its own test application (statewalker-platform#338) on plain Node: the fragment
// and what it requires (system.l10n's L10n, system.workbench's Workbench, system.agents' Agents; the
// runtime's Views), plus a notebook fragment of this test that gives agents context. Plain Node
// runs no agents (the ADR platform-ai-on-statewalker-ai), so a turn says so plainly; what needs no
// model is tested here: ask-user, the agent context, each member's Chat view. Turns, tools, the
// policy and approvals run on CellB: fragments/system.agents/tests/tools.test.ts.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  provide,
  type ServerContext,
  withServer,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import {
  dialogsView,
  SETTINGS_VIEW,
  SetSetting,
  ShowSettings,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AgentContext,
  AgentPlugin,
  AskUser,
  FirstQuestions,
  GetContext,
  History,
  Questions,
  ReadSkill,
  RunTurn,
  Send,
} from "../src/api.js";
import { skillFile } from "../src/skills.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const assistant = await fragmentPackage(new URL("..", import.meta.url));

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// ---- the test's notebook: an agent's read, an agent's write, the user's clear ------------------
const NB = "org.example.notebook";
const NOTES_VIEW = "notebook";
const ListNotes = commandToken(`${NB}/list`, {
  title: "List",
  access: "read",
  expose: ["agent", "mcp"],
  input: s.json<Record<string, never>>({
    type: "object",
    properties: {},
    additionalProperties: false,
  }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
const AddNote = commandToken(`${NB}/add`, {
  title: "Add",
  expose: ["agent", "mcp"],
  input: s.json<{ text: string }>({
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
    additionalProperties: false,
  }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
const ClearNotes = commandToken(`${NB}/clear`, {
  title: "Clear",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
/** The notebook's stored state: its items. */
const notesState = { items: s.array(s.string(), { default: [] }) };
type NotesCtx = ServerContext<typeof notesState>;
const notesServer = defineServer(
  {
    list: ({ state }: NotesCtx): string[] => state.get("items"),
    add: ({ state }: NotesCtx, text: string): string[] => {
      const items = [...state.get("items"), text];
      state.put("items", items);
      return items;
    },
    clear: ({ state }: NotesCtx): string[] => {
      state.put("items", []);
      return [];
    },
  },
  { state: notesState },
);
const NOTE_TAKING = {
  name: "note-taking",
  description: "to take notes. Read this before you take one.",
  text: "# Notes\n\nOne thought to a note.\n",
};
/** The notebook's gateway to its server part. */
const Notebook = adapterToken<{
  list(): Promise<string[]>;
  add(text: string): Promise<string[]>;
  clear(): Promise<string[]>;
}>(`${NB}/notebook`);
const notebook = defineFragment({
  id: NB,
  server: notesServer,
  contributes: [
    adapter(Notebook, forward("list", "add", "clear")),
    command(ListNotes, async (ctx) => ({ items: await ctx.get(Notebook).list() })),
    command(AddNote, async (ctx, { text }) => ({ items: await ctx.get(Notebook).add(text) })),
    command(ClearNotes, async (ctx) => ({ items: await ctx.get(Notebook).clear() })),
    // what an open notebook view shows, for an agent (the AgentContext point)
    provide(AgentContext, {
      level: "workspace",
      create: () => ({
        view: NOTES_VIEW,
        description: "The notebook",
        describe: async (ctx) => ({ items: await ctx.get(Notebook).list() }),
      }),
    }),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "notebook", instructions: "Keep notes.", skills: [NOTE_TAKING] }),
    }),
  ],
});

const assistantApp = () => testApplication([l10n, workbench, agents, assistant, notebook as never]);

/** A fragment that suggests `questions`, or fails. */
const asks = (id: string, suggest: () => Promise<string[]>) =>
  defineFragment({
    id: `org.example.${id}`,
    contributes: [provide(Questions, { level: "workspace", create: () => ({ suggest }) })],
  }) as never;

test("the first questions take one of each fragment in turn, at most four; one that fails gives none", async () => {
  const files = ["a", "b", "c", "d"];
  const app = await testApplication([
    l10n,
    workbench,
    agents,
    assistant,
    asks("files", async () => files),
    asks("broken", () => Promise.reject(new Error("no index"))),
    asks("todos", async () => ["x", "a"]),
  ]);
  expect(await app.run(FirstQuestions)).toEqual({ questions: ["a", "x", "b", "c"] });
  app.sleep();
});

test("a skill of a fragment is read by its name; for another, those there are", async () => {
  const app = await assistantApp();
  expect(await app.run(ReadSkill, { skill: "note-taking" })).toEqual({
    skill: "note-taking",
    text: NOTE_TAKING.text,
  });
  for (const skill of ["cooking", "resource://notes/a.md", "resource://notes/SKILL.md"])
    await expect(app.run(ReadSkill, { skill })).rejects.toMatchObject({
      code: "no-skill",
      message: expect.stringContaining("There are: note-taking"),
    });
  app.sleep();
});

test("the properties of a SKILL.md: plain, quoted, folded; without any, all is text", () => {
  const { properties, body } = skillFile(
    '---\r\nname: release\r\ndescription: >-\r\n  Cut a release.\r\n  Use when asked: "ship it".\r\nlicense: "a \\"b\\""\r\nmetadata:\r\n  by: me\r\n---\r\n\r\n# Release\r\n',
  );
  expect(Object.fromEntries(properties)).toEqual({
    name: "release",
    description: 'Cut a release. Use when asked: "ship it".',
    license: 'a "b"',
    metadata: "by: me",
  });
  expect(body).toBe("# Release");
  expect(skillFile("# Only text\n").body).toBe("# Only text");
  expect(skillFile("---\nname: x\n---").body).toBe("");
  expect(skillFile("---\n---\nText").body).toBe("Text");
  // a text made to be slow
  const at = Date.now();
  for (const head of [`x:${" ".repeat(200_000)}a\rb`, `x:${"\n  - tag".repeat(100_000)}`])
    expect(skillFile(`---\n${head}\n---\nText`).body).toContain("Text");
  expect(skillFile(`---\nx:${" ".repeat(7000)}a\rb\n---\nText`).body).toBe("Text");
  expect(Date.now() - at).toBeLessThan(500);
});

test("where no agents run, a turn says why, before anything is kept", async () => {
  const app = await assistantApp();
  await expect(app.run(Send, { text: "hello" })).rejects.toMatchObject({
    code: "unavailable",
    message: expect.stringMatching(/unavailable/),
  });
  await expect(app.run(RunTurn, { text: "hello", thread: "t" })).rejects.toMatchObject({
    code: "unavailable",
  });
  await expect(app.run(Send, { text: " " })).rejects.toMatchObject({ code: "invalid-input" });
  expect(await app.run(History)).toEqual({ events: [] });
  app.sleep();
});

test("ask-user asks the user in a dialog; with no page to ask, it is unavailable", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("tab", await app.connect());
  const bench = dialogsView("test");
  const asked = app.run(AskUser, { title: "Your name", question: "What is your name?" });
  await tab.until(() => tab.model(bench)?.dialog);
  const dialog = tab.model(bench).dialog;
  expect(dialog).toMatchObject({ title: "Your name", message: "What is your name?" });
  await tab.act(bench, "answer", { id: dialog.id, choice: "ok", values: { answer: "Ada" } });
  expect(await asked).toEqual({ answers: { answer: "Ada" } });
  app.sleep();
  await expect(
    app.run(AskUser, { title: "Again", question: "Still there?" }),
  ).rejects.toMatchObject({ code: "unavailable" });
});

test("get-context: only open views are described", async () => {
  const app = await assistantApp();
  // the notebook describes its view, but it is not open
  expect(await app.run(GetContext)).toEqual({ views: [] });
  app.sleep();
});

test("the settings dialog has a policy choice for each command agents may call, by fragment", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("test", await app.connect("test"));
  await app.run(ShowSettings);
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  const model = () => (tab.model(SETTINGS_VIEW) ?? {}) as any;
  await tab.until(() => model().settings?.length > 0);
  // the group comes under the policy's, among the dialog's others
  const ids = model().groups.map((g: { id: string }) => g.id);
  const at = ids.indexOf("agent-policy");
  expect(ids.slice(at + 1, at + 3).sort()).toEqual([
    "agent-policy.org-example-notebook",
    "agent-policy.org-statewalker-assistant",
  ]);
  const key = `org.statewalker.assistant/policy-command-${NB}:add`;
  const choice = () => model().settings.find((s: { key: string }) => s.key === key);
  expect(choice()).toMatchObject({
    group: "agent-policy.org-example-notebook",
    title: "Add",
    type: "choice",
    value: "level",
    default: "level",
    user: null,
    workspace: null,
  });
  expect(choice().choices[0]).toEqual({ value: "level", label: "Same as Writes" });
  // the user's own command is no agent's: no choice for it
  expect(model().settings.some((s: { key: string }) => s.key.endsWith(":clear"))).toBe(false);
  await app.run(SetSetting, { key, value: "block", scope: "user" });
  await tab.until(() => choice().user === "block");
  expect(choice().value).toBe("block");
});
