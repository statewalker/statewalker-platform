// Typed stored state (statewalker/statewalker-root#1027; ADR fragment-declaration-api, amendment
// "typed stored state"): `defineServer(methods, { state })` declares it, the host opens it over the
// instance's kv (`openState`), and the methods reach it as `ctx.state`. A missing key reads its
// schema's default; a bad `put` throws and stores nothing; a family (`s.map`) is stored as
// `<name>/<sub>`, today's layout, so data written as raw kv reads unchanged. `pnpm run typecheck`
// checks the types: each `@ts-expect-error` must be an error.

import { describe, expect, expectTypeOf, test } from "vitest";
import {
  defineServer,
  type Kv,
  openState,
  type ServerContext,
  type ServerOf,
  type State,
  stateDeclarationOf,
  validate,
} from "../src/index.js";
import { s } from "../src/schema.js";

/** An in-memory kv, as the host's (JSON values, ordered listing). */
function memoryKv(init: Record<string, unknown> = {}): Kv & { data: Map<string, string> } {
  const data = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    data,
    get: <T>(k: string) => (data.has(k) ? (JSON.parse(data.get(k) as string) as T) : undefined),
    put: (k, v) => void data.set(k, JSON.stringify(v)),
    delete: (k) => void data.delete(k),
    list: (prefix = "") =>
      [...data.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((k) => [k, JSON.parse(data.get(k) as string)]),
  };
}

const Event = s.strict({ type: s.string(), at: s.integer() });
const declaration = {
  count: s.integer({ default: 0 }),
  last: s.nullable(s.string()),
  items: s.array(s.string(), { default: [] }),
  events: s.map(s.array(Event)),
  flags: s.map(s.boolean({ default: false })),
};

describe("state", () => {
  test("a key never written reads its default, typed without undefined", () => {
    const state = openState(memoryKv(), declaration, validate);
    expect(state.get("count")).toBe(0);
    expect(state.get("items")).toEqual([]);
    expect(state.get("last")).toBeUndefined();
    expectTypeOf(state.get("count")).toEqualTypeOf<number>();
    expectTypeOf(state.get("items")).toEqualTypeOf<string[]>();
    expectTypeOf(state.get("last")).toEqualTypeOf<string | null | undefined>();
  });

  test("a default read is a copy: changing it changes neither the schema nor what is stored", () => {
    const kv = memoryKv();
    const state = openState(kv, declaration, validate);
    state.get("items").push("x");
    expect(state.get("items")).toEqual([]);
    expect(declaration.items.default).toEqual([]);
    expect(kv.data.size).toBe(0);
  });

  test("put stores the value as JSON under the declared name; delete forgets it", () => {
    const kv = memoryKv();
    const state = openState(kv, declaration, validate);
    state.put("count", 2);
    state.put("last", "Ada");
    expect(kv.data.get("count")).toBe("2");
    expect(kv.data.get("last")).toBe('"Ada"');
    expect(state.get("count")).toBe(2);
    state.delete("count");
    expect(state.get("count")).toBe(0);
    expect(kv.data.has("count")).toBe(false);
  });

  test("a bad put throws and stores nothing", () => {
    const kv = memoryKv({ count: 3 });
    const state = openState(kv, declaration, validate);
    expect(() => state.put("count", 1.5)).toThrow(/State "count"/);
    expect(() => state.put("count", "4" as never)).toThrow(TypeError);
    expect(kv.data.get("count")).toBe("3");
    expect(() => state.map("events").put("u1", [{ type: "x" }] as never)).toThrow(
      /State "events\/u1"/,
    );
    expect(kv.data.has("events/u1")).toBe(false);
  });

  test("data written as raw kv in today's format reads unchanged", () => {
    const kv = memoryKv({
      count: 7,
      last: "Grace",
      "events/u1": [{ type: "a", at: 1 }],
      "events/u2": [],
    });
    const state = openState(kv, declaration, validate);
    expect(state.get("count")).toBe(7);
    expect(state.get("last")).toBe("Grace");
    expect(state.map("events").get("u1")).toEqual([{ type: "a", at: 1 }]);
    expect(state.map("events").list()).toEqual([
      ["u1", [{ type: "a", at: 1 }]],
      ["u2", []],
    ]);
  });

  test("a family is stored as <name>/<sub>, listed by prefix, its items' default read", () => {
    const kv = memoryKv();
    const state = openState(kv, declaration, validate);
    const events = state.map("events");
    events.put("a/1", [{ type: "x", at: 1 }]);
    events.put("a/2", []);
    events.put("b", []);
    expect([...kv.data.keys()].sort()).toEqual(["events/a/1", "events/a/2", "events/b"]);
    expect(events.list("a/").map(([k]) => k)).toEqual(["a/1", "a/2"]);
    events.delete("a/1");
    expect(events.get("a/1")).toBeUndefined();
    expect(state.map("flags").get("any")).toBe(false);
    // "" is a key of its own, `<name>/`, as data stored for the runtime's own work is
    events.put("", []);
    expect(kv.data.has("events/")).toBe(true);
    expect(events.get("")).toEqual([]);
    expectTypeOf(events.get("b")).toEqualTypeOf<{ type: string; at: number }[] | undefined>();
    expectTypeOf(state.map("flags").get("any")).toEqualTypeOf<boolean>();
    expectTypeOf(events.list()).toEqualTypeOf<
      [sub: string, value: { type: string; at: number }[]][]
    >();
  });

  test("a key not declared, or used as the other kind, throws", () => {
    const state = openState(memoryKv(), declaration, validate) as unknown as State<
      Record<string, never>
    > & { get(k: string): unknown; map(k: string): unknown };
    expect(() => state.get("nope")).toThrow(/not declared/);
    expect(() => state.get("events")).toThrow(/is a family/);
    expect(() => state.map("count")).toThrow(/not a family/);
  });

  test("the keys are typed: undeclared keys, families and values of another type are refused", () => {
    const state = openState(memoryKv(), declaration, validate);
    // @ts-expect-error not declared
    expect(() => state.get("nope")).toThrow();
    // @ts-expect-error a family, reached through map
    expect(() => state.get("events")).toThrow();
    // @ts-expect-error not a family
    expect(() => state.map("count")).toThrow();
    // @ts-expect-error a string for an integer
    expect(() => state.put("count", "1")).toThrow();
    // @ts-expect-error a default of another type than the schema's
    s.integer({ default: "0" });
  });
});

describe("defineServer's state", () => {
  test("is declared once, readable from the server definition, and types ctx.state", () => {
    interface TallyApi {
      count(): Promise<number>;
      add(n: number): Promise<number>;
    }
    const state = { count: s.integer({ default: 0 }) };
    type Ctx = ServerContext<typeof state>; // a helper's context
    const save = ({ state }: Ctx, n: number) => {
      state.put("count", n);
      return n;
    };
    const methods = {
      count: ({ state }) => state.get("count"),
      add: (ctx, n: number) => save(ctx, ctx.state.get("count") + n),
    } satisfies ServerOf<TallyApi, typeof state>;
    const server = defineServer(methods, { state });
    expect(stateDeclarationOf(server)).toEqual(state);
    expect(stateDeclarationOf(defineServer({}))).toBeUndefined();

    const kv = memoryKv();
    const ctx = { state: openState(kv, stateDeclarationOf(server), validate) } as ServerContext<
      typeof state
    >;
    expect(server.add(ctx, 2)).toBe(2);
    expect(server.add(ctx, 3)).toBe(5);
    expect(server.count(ctx)).toBe(5);
    expect(kv.data.get("count")).toBe("5");
  });

  test("refuses a name the instance keeps for itself or a family's separator", () => {
    expect(() => defineServer({}, { state: { _self: s.string() } })).toThrow(/"_self"/);
    expect(() => defineServer({}, { state: { "a/b": s.string() } })).toThrow(/"a\/b"/);
    expect(() => defineServer({}, { state: { a: {} as never } })).toThrow(/not a schema/);
  });

  test("a context declaring no state reads no key", () => {
    const fn = ({ state }: ServerContext) => {
      // @ts-expect-error no state declared
      state.get("count");
    };
    expect(fn).toBeTypeOf("function");
  });

  test("the server context has no raw kv: stored state is `state` alone", () => {
    const fn = (ctx: ServerContext) => {
      // @ts-expect-error `kv` left the server context (statewalker/statewalker-root#1027)
      void ctx.kv;
    };
    expect(fn).toBeTypeOf("function");
  });
});
