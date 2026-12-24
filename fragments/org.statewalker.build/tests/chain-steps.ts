// A step and commands for the chain's tests: `org.statewalker.build.words` counts the words of each
// piece list ("words"), then, slowly, their letters ("letters", waiting until `gate.open`). Its
// commands read the chain's products as their caller. It reads Markdown too, as the Markdown
// fragment does.

import { command, defineFragment, provide } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { PIECES, Products, Step } from "@statewalker/fragment.build/api";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { markdownDocument } from "@statewalker/system.files/content";

export const WORDS = "org.statewalker.build.words";
export const LETTERS = `${WORDS}/letters`;
const own = declare(WORDS);

/** The tasks that ran ("words a.md"), and what the tests change of the steps. */
export const ran: string[] = [];
export const gate = { open: Promise.resolve(), version: "1", delay: 0 };

/** Without "resource://", which the runtime checks before a command runs. */
const project = s.string();
const uriOf = (project: string) => `resource://${project}`;
const any = s.unknown();
export const Ready = own.command("ready", {
  title: "Ready",
  access: "read",
  input: { project, steps: s.optional(s.array(s.string())) },
  output: s.object({ error: s.optional(s.string()) }),
});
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

export default defineFragment({
  id: WORDS,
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
    provide(Step, {
      level: "workspace",
      create: () => ({
        id: WORDS,
        version: gate.version,
        builders: ({ pieces }) => [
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
              ctx.emit("words", ctx.key, text.split(/\s+/).filter(Boolean).length);
            },
          },
        ],
      }),
    }),
    provide(Step, {
      level: "workspace",
      create: () => ({
        id: LETTERS,
        builders: ({ pieces }) => [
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
        ],
      }),
    }),
    command(Ready, async (ctx, { project, steps }) => {
      try {
        await ctx.get(Products).ready(uriOf(project), steps);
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
    command(Failures, async (ctx, { project }) => ({
      failures: await ctx.get(Products).failures(uriOf(project)),
    })),
  ],
});
