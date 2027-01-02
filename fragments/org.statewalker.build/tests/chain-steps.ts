// A step and commands for the chain's tests: `org.statewalker.build.words` counts the words of each
// piece list ("words"), then, slowly, their letters ("letters", waiting until `gate.open`). Its
// commands read the chain's products as their caller. It reads Markdown too, as the Markdown
// fragment does.

import { command, defineFragment, provide, type Workspace } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { PIECES, Products, Step } from "@statewalker/fragment.build/api";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { markdownDocument, Unreadable } from "@statewalker/system.files/content";
import { Chain, ChainStorage, chainOf, startedChain } from "../src/chain.js";

export const WORDS = "org.statewalker.build.words";
export const LETTERS = `${WORDS}/letters`;
const BETWEEN = `${WORDS}/between`;
const own = declare(WORDS);

/** The tasks that ran ("words a.md"), and what the tests change of the steps. */
export const ran: string[] = [];
export const gate = {
  open: Promise.resolve(),
  version: "1",
  delay: 0,
  batch: undefined as number | undefined,
  off: false,
  /** Whether there is a quick step between "words" and "letters". */
  between: false,
  /** Heard when "letters" was asked for its builders, and what its answer waits for. */
  asked: () => {},
  answers: Promise.resolve(),
};
/** What reads the `.one` files takes one at a time, and refuses the others as busy. */
export const reader = { reads: 0, refused: 0, stuck: false, takes: 20 };
/** What reads the `.par` files: how many at once, which never end, which fail. */
export const many = {
  reads: 0,
  most: 0,
  takes: 20,
  started: [] as string[],
  hangs: new Set<string>(),
  fails: new Set<string>(),
};
/** What "words" finds in its storage, and the projects `Listen`'s caller heard of. */
export const stored = new Set<string>();
export const heard: string[] = [];
/** The workspaces of the hosts that run. A host here is no process of its own: what it still does
 * when it stops goes on beside the next one, and opens that one's places again. */
const workspaces = new Set<Workspace>();
/** Stops the chains of the hosts started until now, once `stop` has stopped these. */
export async function stopping(stop: () => Promise<unknown> | undefined): Promise<void> {
  const before = [...workspaces];
  workspaces.clear();
  await stop();
  for (const ws of before) startedChain(ws)?.release();
}
/** The chain's storage, as the runtime. */
const storageOf = (ws: Workspace) => ws.requireFor(ChainStorage, undefined);

/** Without "resource://", which the runtime checks before a command runs. */
const project = s.string();
const uriOf = (project: string) => `resource://${project}`;
const any = s.unknown();
export const Ready = own.command("ready", {
  title: "Ready",
  access: "read",
  input: {
    project,
    steps: s.optional(s.array(s.string())),
    again: s.optional(s.object({ path: s.optional(s.string()), force: s.optional(s.boolean()) })),
  },
  output: s.object({ error: s.optional(s.string()) }),
});
export const State = own.command("state", {
  title: "State",
  access: "read",
  input: { project },
  output: any,
});
/** Tells the chain that its steps changed. */
export const Refresh = own.command("refresh", { title: "Refresh", access: "read", input: {} });
export const Rows = own.command("rows", {
  title: "Rows",
  access: "read",
  input: { project, collection: s.string() },
  output: s.object({ rows: s.array(any) }),
});
export const Read = own.command("read", {
  title: "Read",
  access: "read",
  input: { project, path: s.string() },
  output: s.object({ sections: s.optional(any), pieces: s.optional(any) }),
});
export const Failures = own.command("failures", {
  title: "Failures",
  access: "read",
  input: { project },
  output: s.object({ failures: s.array(any) }),
});

/** Adds to `heard` the projects whose products change, as the caller hears of them. */
export const Listen = own.command("listen", { title: "Listen", access: "read", input: {} });
/** The places whose products are kept. */
export const Kept = own.command("kept", {
  title: "Kept",
  access: "read",
  input: {},
  output: s.object({ places: s.array(s.string()) }),
});
/** What a chain whose workspace was replaced answers: to one who asks, and to its job. */
export const Replaced = own.command("replaced", {
  title: "Replaced",
  access: "read",
  input: { project },
  output: s.object({ error: s.string(), done: s.boolean() }),
});

/** One step of the chain's job. */
export const JobStep = own.command("job-step", {
  title: "JobStep",
  access: "read",
  input: { project },
  output: any,
});

export default defineFragment({
  id: WORDS,
  start: ({ workspace }) => void workspaces.add(workspace),
  title: "Words",
  requires: [Products],
  contributes: [
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".md"],
      create: (resource) => ({
        document: async () => {
          const text = await resource.require(FileContent).text();
          return text === undefined ? undefined : markdownDocument(resource.path, text);
        },
      }),
    }),
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".one"],
      create: (resource) => ({
        document: async () => {
          if (reader.reads || reader.stuck) {
            reader.refused++;
            throw new Unreadable("busy");
          }
          reader.reads++;
          await new Promise((r) => setTimeout(r, reader.takes));
          reader.reads--;
          return markdownDocument(resource.path, "one at a time");
        },
      }),
    }),
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".par"],
      create: (resource) => ({
        document: async () => {
          const name = resource.path.split("/").pop() ?? "";
          many.started.push(name);
          many.most = Math.max(many.most, ++many.reads);
          try {
            if (many.hangs.has(name)) await new Promise(() => {});
            await new Promise((r) => setTimeout(r, many.takes));
            if (many.fails.has(name)) throw new Error("It is broken");
            return markdownDocument(resource.path, "one of many");
          } finally {
            many.reads--;
          }
        },
      }),
    }),
    provide(Step, {
      level: "workspace",
      create: () => ({
        id: WORDS,
        version: async () => gate.version,
        builders: ({ pieces, storage }) => [
          {
            id: WORDS,
            inputs: [PIECES],
            outputs: ["words"],
            async run(ctx) {
              await ctx.get(PIECES, ctx.key);
              if (gate.delay) await new Promise((r) => setTimeout(r, gate.delay));
              ran.push(`words ${ctx.key}`);
              const text = ((await pieces(ctx.key)) ?? []).map((p) => p.text).join(" ");
              if (text.includes("FAIL")) throw new Error("no words");
              await storage.write(`/v${gate.version}`, [new TextEncoder().encode("x")]);
              for await (const e of storage.list("/")) stored.add(e.path.split("/").pop() ?? "");
              ctx.emit("words", ctx.key, text.split(/\s+/).filter(Boolean).length);
            },
          },
        ],
      }),
    }),
    provide(Step, {
      level: "workspace",
      create: () => ({
        id: BETWEEN,
        builders: () =>
          gate.between
            ? [{ id: BETWEEN, inputs: [PIECES], outputs: ["between"], run: async () => {} }]
            : [],
      }),
    }),
    provide(Step, {
      level: "workspace",
      create: () => ({
        id: LETTERS,
        ...(gate.batch !== undefined && { batch: gate.batch }),
        builders: async ({ pieces }) => {
          const { off } = gate;
          gate.asked();
          await gate.answers;
          return off
            ? []
            : [
                {
                  id: LETTERS,
                  inputs: [PIECES],
                  outputs: ["letters"],
                  async run(ctx) {
                    await ctx.get(PIECES, ctx.key);
                    await gate.open;
                    ran.push(`letters ${ctx.key}`);
                    ctx.emit("letters", ctx.key, ((await pieces(ctx.key)) ?? []).join("").length);
                  },
                },
              ];
        },
      }),
    }),
    command(State, (ctx, { project }) => ctx.get(Products).state(uriOf(project))),
    command(Refresh, async (ctx) => {
      ctx.get(Products).refresh();
      return {};
    }),
    command(Ready, async (ctx, { project, steps, again }) => {
      try {
        await ctx.get(Products).ready(uriOf(project), steps, again);
        return {};
      } catch (e) {
        return { error: (e as Error).message };
      }
    }),
    command(Rows, async (ctx, { project, collection }) => ({
      rows: await ctx.get(Products).rows(uriOf(project), collection),
    })),
    command(Read, async (ctx, { project, path }) => ({
      sections: await ctx.get(Products).sections(uriOf(project), path),
      pieces: await ctx.get(Products).pieces(uriOf(project), path),
    })),
    command(Listen, async (ctx) => {
      ctx.get(Products).onChange((project) => heard.push(project));
    }),
    command(Kept, async (ctx) => {
      const places = [];
      const { files } = storageOf(ctx.workspace);
      for await (const e of files.list("/chain"))
        places.push(decodeURIComponent(e.path.split("/").pop() ?? ""));
      return { places: places.sort() };
    }),
    command(Replaced, async (ctx, { project }) => {
      const chain = new Chain(ctx.workspace, storageOf(ctx.workspace));
      chain.release();
      const error = await chain.ready(uriOf(project)).then(
        () => "",
        (e: Error) => e.message,
      );
      return { error, done: (await chain.task("j1", uriOf(project))).done };
    }),
    command(JobStep, (ctx, { project }) => chainOf(ctx.workspace).task("j1", uriOf(project))),
    command(Failures, async (ctx, { project }) => ({
      failures: await ctx.get(Products).failures(uriOf(project)),
    })),
  ],
});
