// Type-level tests of the declaration API (statewalker/statewalker-root#1004): a handler's
// argument and result types are inferred from its token's schemas, and `fail` takes only the
// token's declared codes with their data. `pnpm run typecheck` checks this file: each
// `@ts-expect-error` must be an error, so a wrong code or wrong data stays a compile error.

import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expectTypeOf, test } from "vitest";
import {
  type AdapterLink,
  type ArgsOf,
  adapter,
  adapterToken,
  type Ctx,
  command,
  commandToken,
  type ErrorsOf,
  fail,
  type ResultOf,
  type ServerContext,
} from "../src/index.js";

import { s } from "../src/schema.js";

const Greet = commandToken("org.example.hi/greet", {
  title: "Greet",
  input: json(v.strictObject({ name: v.string(), times: v.optional(v.number()) })),
  output: json(v.object({ message: v.string(), count: v.number() })),
  errors: {
    busy: json(v.object({ who: v.string() })),
    gone: json(v.object({})),
  },
});

test("a handler's argument and result types come from the token's schemas", () => {
  expectTypeOf<ArgsOf<typeof Greet>>().toEqualTypeOf<{ name: string; times?: number }>();
  expectTypeOf<ResultOf<typeof Greet>>().toEqualTypeOf<{ message: string; count: number }>();
  expectTypeOf<ErrorsOf<typeof Greet>>().toEqualTypeOf<{
    busy: { who: string };
    gone: Record<never, never>;
  }>();

  command(Greet, async (ctx, args) => {
    expectTypeOf(ctx).toEqualTypeOf<Ctx>();
    expectTypeOf(args).toEqualTypeOf<{ name: string; times?: number }>();
    return { message: `Hi, ${args.name}`, count: 1 };
  });
  // @ts-expect-error: the result must be the token's output
  command(Greet, async () => ({ message: "Hi" }));
});

test("fail takes only the token's declared codes, each with its own data", () => {
  command(Greet, async (_ctx, { name }) => {
    if (name === "a") fail(Greet, "busy", { who: name });
    if (name === "b") fail(Greet, "gone", {});
    // @ts-expect-error: a code the token does not declare
    if (name === "c") fail(Greet, "missing", {});
    // @ts-expect-error: the wrong data for the code
    if (name === "d") fail(Greet, "busy", { who: 1 });
    // @ts-expect-error: data the code does not take
    if (name === "e") fail(Greet, "busy", {});
    return { message: "", count: 0 };
  });
  expectTypeOf(() => fail(Greet, "gone", {})).returns.toBeNever();
});

test("a token of plain JSON Schema takes an object and answers anything", () => {
  const Plain = commandToken("org.example.hi/plain", {
    title: "Plain",
    input: { type: "object" },
    output: { type: "object" },
  });
  expectTypeOf<ArgsOf<typeof Plain>>().toEqualTypeOf<Record<string, unknown>>();
  expectTypeOf<ResultOf<typeof Plain>>().toEqualTypeOf<unknown>();
});

test("plain JSON Schema typed by its author (`s.json<T>`) types the token", () => {
  const Typed = commandToken("org.example.hi/typed", {
    title: "Typed",
    input: s.json<{ name: string }>({ type: "object", properties: { name: { type: "string" } } }),
    output: s.json<{ message: string }>({ type: "object" }),
  });
  expectTypeOf<ArgsOf<typeof Typed>>().toEqualTypeOf<{ name: string }>();
  expectTypeOf<ResultOf<typeof Typed>>().toEqualTypeOf<{ message: string }>();
});

test("an adapter's factory gets its server part, typed, as the caller", () => {
  const server = { greet: (_ctx: ServerContext, name: string) => name.length };
  interface Greeter {
    greet(name: string): Promise<number>;
  }
  const Greeter = adapterToken<Greeter>("org.example.hi/greeter");
  adapter<Greeter, typeof server, { greeting: string }>(Greeter, (f) => {
    expectTypeOf(f).toEqualTypeOf<AdapterLink<typeof server, { greeting: string }>>();
    expectTypeOf(f.server.greet).toEqualTypeOf<(name: string) => Promise<number>>();
    expectTypeOf(f.asRuntime().server.greet).toEqualTypeOf<(name: string) => Promise<number>>();
    expectTypeOf(f.setting("greeting")).toEqualTypeOf<Promise<string>>();
    // @ts-expect-error: not one of the fragment's settings
    void f.setting("other");
    return { greet: (name) => f.server.greet(name) };
  });
  // @ts-expect-error: the factory must create what the token says
  adapter(Greeter, () => ({ greet: (name: string) => name }));
});
