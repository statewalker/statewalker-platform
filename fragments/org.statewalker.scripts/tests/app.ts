// The scripts' test application: this fragment and what it requires, with a project of the nature
// "Scripts" in the mount "w". esbuild runs as a WASM module where the tests run inside workerd.

import { servePageFiles } from "@statewalker/core.host/page";
import type { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { command, commandsOf, defineFragment, withServer } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { declare, s } from "@statewalker/core.sdk/schema";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import build from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import preview from "@statewalker/fragment.preview";
import files from "@statewalker/system.files";
import { ProjectFiles, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, Workbench } from "@statewalker/system.workbench/api";
import { expect } from "vitest";
import * as api from "../src/api.js";
import { Building } from "../src/scripts.js";

export const SITE = "resource://w/tools";

const TESTS = `${api.ID}.tests`;
/** The commits of the project's versions as its instance keeps them, "" where none is known. */
export const KeptCommits = declare(TESTS).command("kept-commits", {
  title: "Kept Commits",
  access: "read",
  input: {},
  output: s.object({ commits: s.array(s.string()) }),
});
/** Makes `project` the one `user` works in, as a view of another fragment does; answers it. */
export const WorkOn = declare(TESTS).command("work-on", {
  title: "Work On",
  access: "read",
  input: { user: s.string(), project: s.optional(s.string()) },
  output: s.object({ project: s.optional(s.string()) }),
});
/** The data that a script makes, as another fragment gets it. */
export const ReadMade = declare(TESTS).command("read-made", {
  title: "Read Made Data",
  access: "read",
  expose: ["agent", "mcp"],
  input: { uri: s.string() },
  output: s.object({
    text: s.optional(s.string()),
    at: s.optional(s.number()),
    old: s.optional(s.boolean()),
    failed: s.optional(s.string()),
    refused: s.optional(s.string()),
    none: s.optional(s.boolean()),
  }),
});
/** Writes a file of the project as the harness does for an agent of the caller's `write` tool. */
export const AgentWrites = declare(TESTS).command("agent-writes", {
  title: "Agent Writes",
  input: { path: s.string(), text: s.string() },
});
/** As the tool of an outside server is, by the connection "shop". */
export const AskShop = declare(TESTS).command("ask-shop", {
  title: "Ask the Shop",
  access: "read",
  expose: ["agent"],
  tags: ["outside.shop"],
  input: {},
  output: s.object({ open: s.boolean() }),
});
/** What the project's page answers a visitor with no account who comes from `from`. */
export const Visit = declare(TESTS).command("visit", {
  title: "Visit",
  access: "read",
  /** `question`: posts it as a form does. */
  input: {
    from: s.optional(s.string()),
    question: s.optional(s.string()),
    path: s.optional(s.string()),
  },
  output: s.object({ status: s.number(), text: s.string() }),
});
/** What a database of the project answers another fragment, all statements in one transaction. */
export const AskDatabase = declare(TESTS).command("ask-database", {
  title: "Ask Database",
  access: "read",
  input: { name: s.string(), statements: s.array(s.string()) },
  output: s.object({ rows: s.optional(s.string()), why: s.optional(s.string()) }),
});
const probe = defineFragment({
  id: TESTS,
  contributes: [
    command(WorkOn, async (ctx, { user, project }) => {
      const bench = ctx.workspace.require(Workbench);
      if (project) bench.workOn(project, user);
      return { project: bench.projectOf(user) };
    }),
    command(ReadMade, async (ctx, { uri }) => {
      const its = await ctx.get(api.MadeData).read(ctx, uri);
      if (!its) return { none: true };
      if ("refused" in its) return its;
      const { bytes, ...told } = its;
      return { ...told, text: new TextDecoder().decode(bytes) };
    }),
    command(AskShop, async () => ({ open: true })),
    command(AgentWrites, async ({ workspace, caller = "" }, { path, text }) => {
      const files = workspace.mount("w").require(ProjectFiles).as(asAgent(caller, "assistant"));
      await files.write(`/tools/${path}`, [new TextEncoder().encode(text)]);
    }),
    command(AskDatabase, async (ctx, { name, statements }) => {
      const its = await ctx.workspace.requireFor(api.ProjectDatabases, undefined).of(SITE, name);
      if ("refused" in its) return { why: its.refused };
      try {
        const rows = await its.transaction(statements.map((sql) => ({ sql: [sql], values: [] })));
        return { rows: JSON.stringify(rows) };
      } catch (e) {
        return { why: (e as Error).message };
      }
    }),
    command(KeptCommits, async (ctx) => {
      const versions = await ctx.workspace.requireFor(Building, undefined).versions(SITE);
      return { commits: versions.map((v) => v.commit ?? "") };
    }),
    command(Visit, async (ctx, { from, question, path = "/" }) => {
      const form = question === undefined ? undefined : new URLSearchParams({ question });
      const answer = await ctx.workspace.requireFor(api.Releases, undefined).answer(SITE, {
        url: `https://tools.sites.example.org${path}`,
        method: form ? "POST" : "GET",
        headers: [
          ...(from ? [["x-forwarded-for", from] as [string, string]] : []),
          ...(form
            ? [["content-type", "application/x-www-form-urlencoded"] as [string, string]]
            : []),
        ],
        ...(form && { body: new TextEncoder().encode(form.toString()) }),
      });
      return { status: answer?.status ?? 404, text: new TextDecoder().decode(answer?.body) };
    }),
  ],
});

if (testHost !== "node") {
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm?module");
  useEsbuild(esbuildFrom({ wasmModule }));
}

export async function start(
  sources: Record<string, string>,
  {
    settings = {},
    more = [],
    manifest = {},
  }: {
    settings?: Record<string, unknown>;
    more?: Parameters<typeof testApplication>[0];
    manifest?: Record<string, unknown>;
  } = {},
) {
  const scripts = await fragmentPackage(new URL("..", import.meta.url));
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(files, filesServer),
      withServer(build, buildServer),
      withServer(git, gitServer),
      preview,
      scripts,
      probe,
      ...more,
    ],
    // created here, with a mount
    { owner: "alice", again: true, settings },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["w"] });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: `${SITE}/${path}`, text });
  await write(
    ".project/manifest.json",
    JSON.stringify({ name: "tools", natures: [api.ID], ...manifest }),
  );
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  const make = async () => {
    await app.run(Build, { project: "tools" });
    return (await app.run(ListProblems, { project: "tools" })).problems;
  };
  return { app, write, make, on: commandsOf(app, api) };
}

// ---- secrets ------------------------------------------------------------------------------------

export const SECRET = 's3cr3t-"value"';

/** A script that tells the secret API_KEY wherever it can, its name in a file it imports. */
export const TELLS = `import { key } from "./lib/key.ts";
export default async (_, { vars }) => {
  const secret = key(vars);
  console.log("the key", secret, { secret });
  if (_ === "throw") throw new Error("bad " + secret);
  if (_ === "name") return { [secret]: 1 };
  return { secret, n: secret.length, lang: vars.LANG, none: vars.NONE ?? null };
};
`;
export const KEY = "export const key = (vars) => vars.API_KEY;\n";

/** The owner's page, which holds the vault's password, given after `delay` ms. */
export async function vaultPage(app: Awaited<ReturnType<typeof start>>["app"], delay = 0) {
  const port = await app.host.connect(app.runtime, "storage");
  let there = true;
  const agent = vaultAgent(async () => "correct horse");
  servePageFiles(port as never, async () => ({}) as never, {
    answer: async (request) => {
      if (!there) throw new Error("The vault is locked: no password");
      await new Promise((r) => setTimeout(r, delay));
      return agent.answer(request);
    },
  });
  return {
    close: () => {
      there = false;
    },
  };
}

/** Presses Undo in the notification that says `said`, on `user`'s page. */
export async function undo(tab: Subscriber, user: string, said: string) {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const notice = (): any => tab.model(box)?.notifications?.find((n: any) => n.message === said);
  await tab.until(() => notice());
  const [{ label, command, args }] = notice().actions;
  expect(label).toBe("Undo");
  await tab.act(box, "run", { command, args });
}

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
export async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}
