// Hello's commands called as functions (prototype P5, statewalker-root research
// fragment-declaration-alternatives/09-transparent-commands.md): another fragment runs them with
// `ctx.commands(HelloApi)`, knowing only hello's `api.ts` (its tokens, no code), as its own
// command's caller, through the path every caller takes:
// - a declared error of hello's reaches the outer caller only if the outer command declares it
//   (ADR fragment-declaration-api, the nested-failure rule); otherwise `internal`;
// - the caller crosses: a read-only member's command cannot greet through hello (write);
// - a test drives hello as functions too (`commandsOf(app, HelloApi)`), no casts.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandsOf, defineFragment, isFail } from "@statewalker/core.kernel";
import { declare, s } from "@statewalker/core.kernel/schema";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import * as HelloApi from "../src/api.js";

const hello = await fragmentPackage(new URL("..", import.meta.url));

const { command: token } = declare("org.example.caller");
/** Declares hello's "not-found", with the same data: it keeps the code. */
const Ask = token("ask", {
  title: "Ask",
  access: "read",
  input: { job: s.string() },
  output: { status: s.string(), known: s.boolean() },
  errors: { "not-found": s.object({ job: s.string() }, { description: 'Not asked "{job}"' }) },
});
/** Declares nothing: hello's "not-found" becomes `internal` for its caller. */
const AskLoose = token("ask-loose", {
  title: "Ask loosely",
  access: "read",
  input: { job: s.string() },
  output: { status: s.string() },
});
/** Tells "not-found" apart itself, typed (`isFail`), and answers as data (`settle`). */
const Peek = token("peek", {
  title: "Peek",
  access: "read",
  input: { job: s.string() },
  output: { status: s.string() },
});
/** A read command that greets through hello: allowed only for a caller who may write. */
const Cheer = token("cheer", {
  title: "Cheer",
  access: "read",
  input: { name: s.string() },
  output: { count: s.integer() },
});

const caller = defineFragment({
  id: "org.example.caller",
  version: "1.0.0",
  contributes: [
    command(Ask, async (ctx, { job }) => {
      const { status } = await ctx.commands(HelloApi).greetingJob({ job });
      return { status, known: true };
    }),
    command(AskLoose, async (ctx, { job }) => ctx.commands(HelloApi).greetingJob({ job })),
    command(Peek, async (ctx, { job }) => {
      try {
        return await ctx.command(HelloApi.GreetingJob)({ job });
      } catch (e) {
        if (isFail(e, HelloApi.GreetingJob, "not-found")) return { status: `none: ${e.data.job}` };
        throw e;
      }
    }),
    command(Cheer, async (ctx, { name }) => ({
      count: (await ctx.commands(HelloApi).greet({ name })).count,
    })),
  ],
});

test("a test drives hello's commands as typed functions", async () => {
  const app = await testApplication([l10n, workbench, hello], { owner: "alice" });
  const h = commandsOf(app, HelloApi);
  expect(await h.greet({ name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
  expect(await h.countGreetings()).toEqual({ count: 1, last: "Ada" });
  await expect(h.greet({ name: " " })).rejects.toThrow(/1 to 100/);
}, 60_000);

test("another fragment's call keeps hello's declared error only if it declares it", async () => {
  const app = await testApplication([l10n, workbench, hello, caller], { owner: "alice" });
  // hello's own answer, as data from its server part (`failed`), through `via`
  await expect(app.run(HelloApi.GreetingJob, { job: "nobody" })).rejects.toThrow(
    'No greeting job "nobody"',
  );
  // declared by Ask: the code stays, told in Ask's words
  await expect(app.run(Ask, { job: "nobody" })).rejects.toThrow('Not asked "nobody"');
  // not declared by AskLoose: internal
  await expect(app.run(AskLoose, { job: "nobody" })).rejects.toThrow("Something went wrong");
  // told apart by the calling command, typed
  expect(await app.run(Peek, { job: "nobody" })).toEqual({ status: "none: nobody" });
}, 60_000);

test("the caller crosses: a viewer's command cannot greet through hello", async () => {
  const app = await testApplication([l10n, workbench, hello, caller], { owner: "alice" });
  expect(await app.run(Cheer, { name: "Ada" })).toEqual({ count: 1 });
  await app.call("share", "bob", "viewer");
  // bob may run Cheer (read), but its call of hello's Greet (write) is checked as his
  await expect(app.runAs("bob", Cheer, { name: "Bob" })).rejects.toThrow();
  expect(await app.run(HelloApi.CountGreetings)).toEqual({ count: 1, last: "Ada" });
}, 60_000);
