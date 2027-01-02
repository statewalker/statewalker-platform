// The developer fragment's test application: this fragment and what it requires, with stand-ins for
// what builds, tests and shows a project, so that each answer is the test's. The real ones together:
// apps/code-studio/tests/agents.test.ts.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  AgentGate,
  type AnyFragment,
  command,
  defineFragment,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { declare, s } from "@statewalker/core.sdk/schema";
import assistant from "@statewalker/fragment.assistant";
import { AGENT, AgentPlugin, type SessionEvent } from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import build from "@statewalker/fragment.build";
import { Builder, PROBLEMS, ProjectTemplate, SOURCES } from "@statewalker/fragment.build/api";
import { reportProblems } from "@statewalker/fragment.build/builder";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { ListTests, type TestReport } from "@statewalker/fragment.build-tests/api";
import chat from "@statewalker/fragment.chat";
import { server as chatServer } from "@statewalker/fragment.chat/server";
import markdown from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import { type PageReport, ReadPage, ShowPreview } from "@statewalker/fragment.preview/api";
import agents from "@statewalker/system.agents";
import { Agents, GetAgentsStatus } from "@statewalker/system.agents/api";
import { server as agentsServer } from "@statewalker/system.agents/server";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { Workbench } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { ID } from "../src/api.js";
import texts from "../src/l10n/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

export const SITE = "resource://notes/site";

/** What the stand-ins say. */
export interface Says {
  tests: TestReport;
  page: () => PageReport;
  /** What the page was asked for, each time. */
  asked: object[];
}

/** A builder: a line of a `.txt` file that holds ERROR is an error, WARN a warning. */
const builder = (id: string, last = false) => {
  const storage = new MemFilesApi();
  return defineFragment({
    id,
    contributes: [
      provide(Builder, {
        level: "workspace",
        create: () => ({
          id,
          title: last ? "Tests" : "Texts",
          storage,
          ...(last ? { last } : {}),
          pipeline: ({ files: sources }) => [
            {
              id: "texts",
              inputs: [SOURCES],
              outputs: ["texts", PROBLEMS],
              async run(ctx) {
                const chunks: Uint8Array[] = [];
                if (ctx.key.endsWith(".txt"))
                  for await (const c of sources.read(ctx.key)) chunks.push(c);
                const text = Buffer.concat(chunks).toString();
                reportProblems(
                  ctx,
                  "texts",
                  text.split("\n").flatMap((line, i) => {
                    const severity = /ERROR/.test(line) ? "error" : /WARN/.test(line) && "warning";
                    return severity && !last
                      ? [{ builder: id, path: ctx.key, line: i + 1, severity, message: line }]
                      : [];
                  }) as Parameters<typeof reportProblems>[2],
                );
              },
            },
          ],
        }),
      }),
    ],
  });
};

/** Asks, as the assistant does before a turn, what the fragment tells the agent; and chooses the
 * project its caller works in. */
const own = declare("test.probe");
const Told = own.command("told", {
  title: "Told",
  input: {},
  output: s.object({ text: s.string(), tools: s.array(s.string()), all: s.string() }),
});
const WorkOn = own.command("work-on", {
  title: "Work on",
  input: { uri: s.string() },
  output: s.object({}),
});
const probe = defineFragment({
  id: "test.probe",
  contributes: [
    command(Told, async (ctx) => {
      const ws = ctx.workspace;
      const plugin = ws.registry
        .match(ws, AgentPlugin.id)
        .filter((p) => p.source === ID)
        .map((p) => p.create(ws) as Json)[0];
      const user = ctx.runtime.principal({ caller: ctx.caller as string }).user;
      const text = await plugin.instructions({ user, caller: ctx.caller });
      const all = (await ws.require(AgentGate).instructions?.(ctx)) ?? "";
      return { text, tools: plugin.tools, all };
    }),
    command(WorkOn, async (ctx, { uri }) => {
      const user = ctx.runtime.principal({ caller: ctx.caller as string }).user ?? "";
      ctx.workspace.require(Workbench).workOn(uri, user);
      return {};
    }),
  ],
});

/** What a project starts from here. */
const templates = defineFragment({
  id: "org.example.samples",
  title: "Samples",
  contributes: ["plain", "page"].map((name, order) =>
    provide(ProjectTemplate, {
      level: "workspace",
      create: () => ({
        id: `org.example.samples/${name}`,
        title: name,
        description: `a ${name} sample`,
        order,
        open: "read.txt",
        files: (named) => ({
          ".project/manifest.json": JSON.stringify({
            name: named,
            builders: ["org.example.texts"],
          }),
          "read.txt": `About ${named}`,
        }),
      }),
    }),
  ),
});

/** An agent that answers each message with `answer`. */
const answering = (said: string[], answer: () => Promise<string>) =>
  defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: async (_: unknown, text: string): Promise<SessionEvent[]> => {
              said.push(text);
              return [
                { role: "user", text, at: 1 },
                { role: "agent", text: await answer(), at: 2 },
              ];
            },
          }) as never,
      }),
      // as the real one's: what the chat asks to know whether an agent answers
      command(GetAgentsStatus, async () => ({ available: true, configured: true })),
    ],
  });
export async function start({
  builds = true,
  tested = true,
  shown = true,
  project = true,
  answer = undefined as (() => Promise<string>) | undefined,
} = {}) {
  /** What was sent to the agent, and the projects whose page was shown. */
  const sent: string[] = [];
  const pages: (string | undefined)[] = [];
  const says: Says = {
    tests: { files: [], passed: 0, failed: 0, skipped: 0, running: false },
    page: () => ({ path: "/", title: "Site", text: "Hello", errors: 0, console: [] }) as PageReport,
    asked: [],
  };
  const extra: AnyFragment[] = [
    ...(builds ? [builder("org.example.texts")] : []),
    ...(tested
      ? [
          builder("org.example.tests", true),
          defineFragment({
            id: "org.statewalker.build-tests",
            contributes: [command(ListTests, async () => says.tests)],
          }),
        ]
      : []),
    ...(shown
      ? [
          defineFragment({
            id: "org.statewalker.preview",
            contributes: [
              command(ReadPage, async (_ctx, input) => {
                says.asked.push(input);
                return says.page();
              }),
              command(ShowPreview, async (_ctx, { project }) => {
                pages.push(project);
                return { surfaceId: "preview" };
              }),
            ],
          }),
        ]
      : []),
  ];
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(files, filesServer),
      withServer(markdown, markdownServer),
      answer ? answering(sent, answer) : withServer(agents, agentsServer),
      withServer(assistant, assistantServer),
      withServer(chat, chatServer),
      withServer(build, buildServer),
      await fragmentPackage(new URL("..", import.meta.url)),
      texts,
      probe,
      templates,
      ...extra,
    ],
    { owner: "alice" },
  );
  const write = (path: string, text: string, folder = SITE) =>
    app.run(WriteFile, { uri: `${folder}/${path}`, text });
  if (project)
    await write(
      ".project/manifest.json",
      JSON.stringify({
        name: "site",
        builders: [
          ...(builds ? ["org.example.texts"] : []),
          ...(tested ? ["org.example.tests"] : []),
        ],
      }),
    );
  const agent = asAgent(await app.host.login("alice"), AGENT);
  /** Runs a command as alice's agent. */
  const asked = async (token: { id: string }, args: object = {}): Promise<Json> => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${agent}` },
        body: JSON.stringify({ name: app.runtime, args: [token.id, args] }),
      }),
    );
    const body = (await res.json()) as Json;
    if (!res.ok) throw Object.assign(new Error(body.error?.message), { code: body.error?.code });
    return body.value;
  };
  return {
    app,
    says,
    sent,
    pages,
    write,
    asked,
    run: app.run as (token: { id: string }, args?: object) => Promise<Json>,
    told: () => app.run(Told) as Promise<{ text: string; tools: string[]; all: string }>,
    workOn: (uri: string) => app.run(WorkOn, { uri }),
  };
}
