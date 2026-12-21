// The tightened declaration API (prototype P1, statewalker-root research
// fragment-declaration-alternatives/06-comparison.md §6, §9): keys built from a fragment's id
// written once (`declare(ID)`), one schema wrapper for Valibot (`core.kernel/valibot`), a safe
// forwarding gateway (`forward`), contributions as data (`contributes: [...]`, `ctx.setting`),
// the server part paired with the runtime half apart from it (`withServer`), and no version in
// the source.

import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { describe, expect, test } from "vitest";
import {
  adapter,
  adapterToken,
  type CommandScope,
  changeToken,
  command,
  commandToken,
  contribute,
  declare,
  declaredContributions,
  defineFragment,
  defineServer,
  forward,
  provide,
  providedIds,
  Registry,
  type ServerContext,
  Settings,
  Workspace,
  withServer,
  workflow,
} from "../src/index.js";
import { declare as declareSchema } from "../src/schema.js";

// the `./valibot` entry is gone (research 10): `./schema`'s declare with Valibot's converter
const declareV = (id: string) => declareSchema(id, { toJsonSchema: json });

const ID = "org.example.hi";

describe("declare(ID)", () => {
  test("builds every key as `<id>/<local>`: tokens equal the ones spelled by hand", () => {
    const { key, command: cmd, adapter: adp, change, viewObject } = declare(ID);
    expect(key("greet")).toBe(`${ID}/greet`);
    const input = { type: "object", properties: { n: { type: "integer" } } } as const;
    expect(cmd("count", { title: "Count", access: "read", input, output: input })).toEqual(
      commandToken(`${ID}/count`, { title: "Count", access: "read", input, output: input }),
    );
    expect(adp<{ x(): Promise<void> }>("greeter")).toEqual(adapterToken(`${ID}/greeter`));
    expect(change<{ n: number }>("changed")).toEqual(changeToken(`${ID}/changed`));
    expect(viewObject("hello")).toEqual({ id: "hello", type: `${ID}/hello` });
  });

  test("refuses a local key that is not kebab-case segments, or an id that is not one", () => {
    expect(() => declare(ID).key("Greet")).toThrow(/local key/);
    expect(() => declare(ID).key("a//b")).toThrow(/local key/);
    expect(() => declare("Not An Id")).toThrow(/id/);
  });
});

describe("core.kernel/valibot", () => {
  const Name = v.pipe(v.string(), v.maxLength(5), v.description("Who (up to 5)"));

  test("takes Valibot schemas as they are, a record as a strict object: the same JSON Schema", () => {
    const today = commandToken(`${ID}/greet`, {
      title: "Greet",
      input: json(v.strictObject({ name: Name })),
      output: json(v.object({ message: v.string() })),
      errors: { busy: json(v.pipe(v.object({ who: v.string() }), v.description("{who}"))) },
    });
    const tightened = declareV(ID).command("greet", {
      title: "Greet",
      input: { name: Name },
      output: v.object({ message: v.string() }),
      errors: { busy: v.pipe(v.object({ who: v.string() }), v.description("{who}")) },
    });
    expect(JSON.stringify(tightened)).toBe(JSON.stringify(today));
  });

  test("an empty record is an empty strict object, as `json(v.strictObject({}))`", () => {
    expect(declareV(ID).command("none", { title: "None", input: {} }).input).toEqual(
      commandToken(`${ID}/none`, { title: "None", input: json(v.strictObject({})) }).input,
    );
  });

  test("a refinement JSON Schema cannot say still throws when the token is made", () => {
    expect(() =>
      declareV(ID).command("odd", {
        title: "Odd",
        input: {
          n: v.pipe(
            v.number(),
            v.check((n) => n % 2 === 1),
          ),
        },
      }),
    ).toThrow();
  });
});

/** A link recording each instance call: (method, args, caller). */
function recorder() {
  const calls: [string, unknown[], string | undefined][] = [];
  const link = async (method: string, args: unknown[], caller?: string) => {
    calls.push([method, args, caller]);
    return method === "greet" ? 7 : undefined;
  };
  return { calls, link };
}

function assembled(
  fragment: Parameters<typeof contribute>[1],
  link: Parameters<typeof contribute>[2],
) {
  const registry = new Registry();
  const workspace = new Workspace({ id: "t/w", registry, mounts: [] });
  contribute(registry, fragment, link, { workspace } as unknown as CommandScope);
  return { registry, workspace };
}

interface GreeterApi {
  greet(name: string): Promise<number>;
  greetings(): Promise<unknown>;
}
const Greeter = adapterToken<GreeterApi>(`${ID}/greeter`);

describe("forward", () => {
  const fragment = defineFragment({
    id: ID,
    contributes: [adapter(Greeter, forward("greet", "greetings"))],
  });

  test("forwards the listed methods to the server part, as the caller", async () => {
    const { calls, link } = recorder();
    const { workspace } = assembled(fragment, link);
    const greeter = workspace.getFor(Greeter, "alice") as GreeterApi;
    expect(await greeter.greet("Ada")).toBe(7);
    expect(calls).toEqual([["greet", ["Ada"], "alice"]]);
    // acting as the runtime: no caller
    await (workspace.getFor(Greeter, undefined) as GreeterApi).greetings();
    expect(calls[1]).toEqual(["greetings", [], undefined]);
    // a gateway is never reached outside a call's context
    expect(() => workspace.require(Greeter)).toThrow(/a fragment's gateway/);
  });

  test("awaiting the adapter does not call the server part: it has no `then`", async () => {
    const { calls, link } = recorder();
    const { workspace } = assembled(fragment, link);
    const greeter = workspace.getFor(Greeter, "alice") as GreeterApi;
    expect(await Promise.resolve(greeter)).toBe(greeter);
    const answer = async () => greeter;
    expect(await answer()).toBe(greeter);
    expect(calls).toEqual([]);
  });

  test("a name it does not list is no method: refused before any call", () => {
    const { calls, link } = recorder();
    const { workspace } = assembled(fragment, link);
    const greeter = workspace.getFor(Greeter, "alice") as unknown as Record<string, unknown>;
    expect(greeter.drop).toBeUndefined();
    expect(() => (greeter.drop as () => void)()).toThrow(TypeError);
    expect(Object.isFrozen(greeter)).toBe(true);
    expect(calls).toEqual([]);
  });

  test("refuses to forward `then`", () => {
    expect(() => forward("then" as never)).toThrow(/then/);
  });
});

describe("the server part's remote has no `then`", () => {
  test("an adapter returning the old `f.server` as is can be awaited", async () => {
    const { calls, link } = recorder();
    const fragment = defineFragment({
      id: ID,
      contributes: [adapter<GreeterApi>(Greeter, ({ server }) => server as never)],
    });
    const { workspace } = assembled(fragment, link);
    const greeter = workspace.getFor(Greeter, "alice") as GreeterApi;
    await Promise.resolve(greeter);
    expect(calls).toEqual([]);
    expect(await greeter.greet("Ada")).toBe(7);
  });
});

describe("contributions as data", () => {
  const Count = commandToken(`${ID}/count`, { title: "Count", output: { type: "object" } });

  test("an array of contributions is read without a link, and registered as before", () => {
    const fragment = defineFragment({
      id: ID,
      settings: { greeting: "Hello" },
      contributes: [command(Count, async () => ({}), { menu: { menu: "view" } })],
    });
    expect(declaredContributions(fragment)?.map((c) => c.kind)).toEqual(["command"]);
    expect(providedIds(fragment)).toEqual([Count.id]);
    const { registry } = assembled(fragment, recorder().link);
    expect(registry.commands().map((c) => c.id)).toEqual([Count.id]);
    expect(registry.menus().map((m) => m.command)).toEqual([Count.id]);
  });

  test("a provider's facts are data: read with no link and nothing created", () => {
    interface Kind {
      id: string;
      title: string;
      detect(name: string): boolean;
    }
    const KindToken = adapterToken<Kind>(`${ID}/kind`);
    const facts = { id: `${ID}/md`, title: "Markdown" } as const;
    let created = 0;
    const fragment = defineFragment({
      id: ID,
      contributes: [
        provide(KindToken, {
          level: "workspace",
          facts,
          create: () => {
            created++;
            return { ...facts, detect: (name: string) => name.endsWith(".md") };
          },
        }),
      ],
    });
    const [provider] = declaredContributions(fragment) ?? [];
    expect(provider).toMatchObject({ kind: "adapter", id: KindToken.id, facts });
    expect(JSON.parse(JSON.stringify(provider))).toMatchObject({ facts });
    expect(created).toBe(0);
  });

  test("no contributions are none declared", () => {
    expect(declaredContributions(defineFragment({ id: ID, contributes: [] }))).toEqual([]);
    expect(declaredContributions(defineFragment({ id: ID }))).toBeUndefined();
  });

  test("a handler reads its fragment's settings from its context: `ctx.setting(key)`", async () => {
    const keys: string[] = [];
    const fragment = defineFragment({
      id: ID,
      settings: { greeting: "Hello" },
      contributes: [command(Count, async (ctx) => ({ greeting: await ctx.setting("greeting") }))],
    });
    const { registry, workspace } = assembled(fragment, recorder().link);
    registry.add({
      kind: "adapter",
      id: Settings.id,
      level: "workspace",
      source: "test",
      create: () => ({
        get: async (key: string) => {
          keys.push(key);
          return "Hi";
        },
      }),
    } as never);
    expect(await registry.command(Count.id)?.run({}, "alice")).toEqual({ greeting: "Hi" });
    expect(keys).toEqual([`${ID}/greeting`]);
    void workspace;
  });
});

describe("withServer", () => {
  const methods = { greet: (_ctx: ServerContext, name: string) => name.length };
  const later = workflow(async () => undefined);
  const server = defineServer(methods, { workflows: { later } });
  const runtime = defineFragment({ id: ID, contributes: [] });

  test("pairs a runtime half with its server part, built apart: its Workflows derived", () => {
    expect(runtime.server).toBeUndefined();
    expect(runtime.bindings).toBeUndefined();
    const paired = withServer(runtime, server, { version: "0.3.1" });
    expect(paired.server).toBe(server);
    expect(paired.version).toBe("0.3.1");
    expect(paired.bindings?.workflows).toEqual([{ name: "later", class: later }]);
    expect(runtime.server).toBeUndefined();
  });

  test("defineFragment takes no version: the package's, given where the halves are paired", () => {
    expect(runtime.version).toBeUndefined();
    expect(withServer(runtime, server).version).toBeUndefined();
  });
});
