// Type-level tests of the tightened declaration API (prototype P1): `core.kernel/valibot`'s tokens
// type their handlers exactly as `json(v.strictObject(...))` tokens do; `forward` must list every
// method of the adapter's interface and nothing else; `ServerOf<Api>` checks a server part's
// methods against the gateway's interface. `tsc --noEmit` checks each `@ts-expect-error`.

import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expectTypeOf, test } from "vitest";
import {
  type AdapterOf,
  type ArgsOf,
  adapter,
  adapterToken,
  commandToken,
  declare,
  type ErrorsOf,
  forward,
  type ResultOf,
  type ServerOf,
} from "../src/index.js";
import { declare as declareSchema } from "../src/schema.js";

// the `./valibot` entry is gone (research 10): `./schema`'s declare with Valibot's converter
const declareV = (id: string) => declareSchema(id, { toJsonSchema: json });

const ID = "org.example.hi";
const Name = v.pipe(v.string(), v.maxLength(5));
const Out = v.object({ message: v.string(), count: v.nullable(v.number()) });

const Today = commandToken(`${ID}/greet`, {
  title: "Greet",
  input: json(v.strictObject({ name: Name, times: v.optional(v.number()) })),
  output: json(Out),
  errors: { busy: json(v.object({ who: v.string() })) },
});
const Tightened = declareV(ID).command("greet", {
  title: "Greet",
  input: { name: Name, times: v.optional(v.number()) },
  output: Out,
  errors: { busy: v.object({ who: v.string() }) },
});
const NoInput = declareV(ID).command("show", { title: "Show", output: { surfaceId: v.string() } });
const TodayNoInput = commandToken(`${ID}/show`, {
  title: "Show",
  output: json(v.object({ surfaceId: v.string() })),
});

test("a valibot-entry token's types equal today's json(v.strictObject(...)) token's", () => {
  expectTypeOf<ArgsOf<typeof Tightened>>().toEqualTypeOf<ArgsOf<typeof Today>>();
  expectTypeOf<ResultOf<typeof Tightened>>().toEqualTypeOf<ResultOf<typeof Today>>();
  expectTypeOf<ErrorsOf<typeof Tightened>>().toEqualTypeOf<ErrorsOf<typeof Today>>();
  expectTypeOf<ArgsOf<typeof NoInput>>().toEqualTypeOf<ArgsOf<typeof TodayNoInput>>();
  expectTypeOf<ResultOf<typeof NoInput>>().toEqualTypeOf<ResultOf<typeof TodayNoInput>>();
  expectTypeOf<ArgsOf<typeof Tightened>>().toEqualTypeOf<{ name: string; times?: number }>();
});

test("declare's adapter and change keep their type parameters", () => {
  const { adapter: adp } = declare(ID);
  const T = adp<{ go(): Promise<number> }>("go");
  expectTypeOf<AdapterOf<typeof T>>().toEqualTypeOf<{ go(): Promise<number> }>();
});

interface Api {
  greet(name: string): Promise<number>;
  greetings(): Promise<{ count: number }>;
}
const Greeter = adapterToken<Api>(`${ID}/greeter`);

test("forward lists exactly the interface's methods", () => {
  adapter(Greeter, forward("greet", "greetings"));
  // @ts-expect-error: a method of the interface is missing
  adapter(Greeter, forward("greet"));
  // @ts-expect-error: a name the interface does not have
  adapter(Greeter, forward("greet", "greetings", "drop"));
});

test("ServerOf checks the server part against the gateway's interface", () => {
  const ok = {
    greet: ({ state }, name) => {
      expectTypeOf(name).toEqualTypeOf<string>();
      void state;
      return 1;
    },
    greetings: async () => ({ count: 1 }),
    alarm: () => undefined,
  } satisfies ServerOf<Api>;
  void ok;
  const missing = {
    greet: () => 1,
  };
  // @ts-expect-error: greetings is missing
  void (missing satisfies ServerOf<Api>);
  const retyped = {
    greet: (_ctx: unknown, name: number) => name,
    greetings: () => ({ count: 1 }),
  };
  // @ts-expect-error: greet takes a string
  void (retyped satisfies ServerOf<Api>);
  const wrongResult = {
    greet: () => "one",
    greetings: () => ({ count: 1 }),
  };
  // @ts-expect-error: greet answers a number
  void (wrongResult satisfies ServerOf<Api>);
});
