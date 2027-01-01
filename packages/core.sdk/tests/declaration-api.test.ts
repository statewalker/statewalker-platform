// The fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1004):
// command tokens whose schemas are plain JSON Schema or Standard JSON Schema objects (Valibot
// here), converted once to plain JSON Schema 2020-12; core.sdk's one validator and the problems
// it answers; declared errors; one declaration per command; and the contract-test helper.

import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { describe, expect, test } from "vitest";
import {
  adapter,
  adapterToken,
  CommandFailure,
  type Contribution,
  changed,
  changeToken,
  command,
  commandToken,
  contractProblems,
  contribute,
  defineFragment,
  fail,
  jsonSchemaOf,
  menuGroup,
  Registry,
  validate,
  Workspace,
} from "../src/index.js";
import { declare } from "../src/schema.js";

const Name = v.pipe(v.string(), v.minLength(1), v.maxLength(5), v.description("Who (1 to 5)"));

describe("commandToken", () => {
  test("converts Valibot schemas to plain JSON Schema 2020-12, once, when the token is made", () => {
    const Greet = commandToken("org.example.hi/greet", {
      title: "Greet",
      expose: ["agent"],
      input: json(v.strictObject({ name: Name })),
      output: json(v.object({ message: v.string() })),
      errors: { busy: json(v.pipe(v.object({ who: v.string() }), v.description("{who} is busy"))) },
    });
    expect(Greet).toEqual({
      kind: "command",
      id: "org.example.hi/greet",
      title: "Greet",
      expose: ["agent"],
      input: {
        type: "object",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 5, description: "Who (1 to 5)" },
        },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
      },
      errors: {
        busy: {
          type: "object",
          properties: { who: { type: "string" } },
          required: ["who"],
          description: "{who} is busy",
        },
      },
    });
    // plain data: it survives the wire unchanged (nothing blocks the S4 build step)
    expect(JSON.parse(JSON.stringify(Greet))).toEqual(Greet);
  });

  test("keeps plain JSON Schema as it is", () => {
    const input = { type: "object", properties: { n: { type: "integer", minimum: 1 } } } as const;
    const Count = commandToken("org.example.hi/count", { title: "Count", input, output: input });
    expect(Count.input).toEqual(input);
    expect(Count.output).toEqual(input);
    expect(jsonSchemaOf(input)).toBe(input);
  });

  test("a refinement JSON Schema cannot say throws when the token is made", () => {
    expect(() =>
      commandToken("org.example.hi/odd", {
        title: "Odd",
        input: json(
          v.pipe(
            v.number(),
            v.check((n) => n % 2 === 1),
          ),
        ),
      }),
    ).toThrow();
    expect(() =>
      commandToken("org.example.hi/trim", {
        title: "Trim",
        input: json(
          v.pipe(
            v.string(),
            v.transform((s) => s.trim()),
          ),
        ),
      }),
    ).toThrow();
  });
});

describe("validate", () => {
  const schema = jsonSchemaOf(
    json(
      v.strictObject({
        name: Name,
        tags: v.optional(v.array(v.picklist(["a", "b"]))),
      }),
    ),
  );

  test("answers no problem for a value that fits", () => {
    expect(validate(schema, { name: "Ada", tags: ["a"] })).toEqual([]);
  });

  test("answers each problem with where it is (a JSON Pointer) and what", () => {
    expect(validate(schema, { name: "too long", tags: ["c"] })).toEqual([
      { at: "/name", message: expect.stringMatching(/long|5/) },
      { at: "/tags/0", message: expect.any(String) },
    ]);
    expect(validate(schema, {})).toEqual([{ at: "/", message: expect.stringMatching(/name/) }]);
    expect(validate(schema, { name: "Ada", other: 1 })).toEqual([
      { at: "/other", message: expect.any(String) },
    ]);
    expect(validate({ type: "string" }, 3)).toEqual([{ at: "/", message: expect.any(String) }]);
  });

  test("reads a value as JSON does: an undefined property is absent, not a problem", () => {
    expect(validate(schema, { name: "Ada", tags: undefined })).toEqual([]);
    expect(validate(schema, { tags: undefined })).toEqual([
      { at: "/", message: expect.stringMatching(/name/) },
    ]);
    expect(validate({ type: "array", items: { type: "null" } }, [undefined])).toEqual([]);
  });

  test("checks what the old subset checked: types, required, enums, items, no others", () => {
    const old = {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["read", "write"] },
        list: { type: "array", items: { type: "number" } },
      },
      required: ["mode"],
      additionalProperties: false,
    } as const;
    expect(validate(old, { mode: "read", list: [1, 2.5] })).toEqual([]);
    expect(validate(old, { mode: "x", list: ["1"], extra: true }).map((p) => p.at)).toEqual([
      "/mode",
      "/list/0",
      "/extra",
    ]);
  });
});

describe("fail", () => {
  const Find = commandToken("org.example.hi/find", {
    title: "Find",
    input: json(v.object({ job: v.string() })),
    output: json(v.object({ status: v.string() })),
    errors: {
      "not-found": json(
        v.pipe(v.object({ job: v.string() }), v.description('No greeting job "{job}"')),
      ),
    },
  });

  test("throws the declared code and data, its message the error's description with the data", () => {
    let thrown: unknown;
    try {
      fail(Find, "not-found", { job: "x1" });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(CommandFailure);
    expect(thrown).toMatchObject({
      command: "org.example.hi/find",
      code: "not-found",
      data: { job: "x1" },
      message: 'No greeting job "x1"',
    });
  });
});

describe("command", () => {
  const Show = commandToken("org.example.hi/show", {
    title: "Show",
    output: json(v.object({ ok: v.boolean() })),
  });
  /** The registry a fragment declaring `contributions` fills, as the runtime reads it. */
  const registryOf = (...contributions: Contribution[]) => {
    const registry = new Registry();
    const fragment = defineFragment({
      id: "org.example.hi",
      contributes: contributions,
    });
    contribute(registry, fragment, async () => undefined, {} as never);
    return registry;
  };

  test("puts the handler, the title and its menu items in one declaration", () => {
    const registry = registryOf(
      command(Show, async () => ({ ok: true }), {
        menu: [
          { menu: "view", group: "5", icon: "info" },
          { menu: "status", title: "Hi", align: "end" },
        ],
      }),
    );
    expect(registry.commands()).toEqual([{ id: Show.id, source: "org.example.hi", title: "Show" }]);
    expect(registry.menus()).toEqual([
      {
        command: Show.id,
        title: "Show",
        menu: "view",
        group: "5",
        icon: "info",
        source: "org.example.hi",
        access: "write",
      },
      {
        command: Show.id,
        title: "Hi",
        menu: "status",
        align: "end",
        source: "org.example.hi",
        access: "write",
      },
    ]);
  });

  test("its title overrides the token's for the page; one menu item may be given alone", () => {
    const registry = registryOf(
      command(Show, async () => ({ ok: true }), { title: "Show it", menu: { menu: "view" } }),
    );
    expect(registry.command(Show.id)?.title).toBe("Show it");
    expect(registry.menus("view")).toEqual([
      {
        command: Show.id,
        title: "Show it",
        menu: "view",
        source: "org.example.hi",
        access: "write",
      },
    ]);
  });
});

describe("a menu's group takes items by their command's tags", () => {
  test("one that names no group is in the first that takes a tag of it, or one above it", () => {
    const registry = new Registry();
    const at = (name: string, tags: string[], group?: string) =>
      command(
        declare("org.example.hi").command(name, { title: name, tags }),
        async () => undefined,
        { menu: { menu: "view", ...(group ? { group } : {}) } },
      );
    const fragment = defineFragment({
      id: "org.example.hi",
      contributes: [
        menuGroup({ menu: "view", id: "late", order: 2, takes: ["files", "notes"] }),
        menuGroup({ menu: "view", id: "early", order: 1, takes: ["notes"] }),
        menuGroup({ menu: "file", id: "other", takes: ["web"] }),
        at("a", ["files.organize"]),
        at("b", ["files", "notes.links"]),
        at("c", ["files"], "own"),
        at("d", ["web"]),
      ],
    });
    contribute(registry, fragment, async () => undefined, {} as never);
    expect(registry.menus("view").map((m) => m.group)).toEqual(["late", "early", "own", undefined]);
  });
});

describe("start", () => {
  test("gets a Ctx acting as the runtime: its adapters through get, its texts through t", async () => {
    const Clock = adapterToken<{ now(): number }>("org.example.hi/clock");
    const workspace = new Workspace({ id: "t/w", registry: new Registry(), mounts: [] });
    const seen: unknown[] = [];
    const fragment = defineFragment({
      id: "org.example.hi",
      contributes: [adapter(Clock, (f) => ({ now: () => (f.caller ? -1 : 42) }))],
      start: (ctx) => {
        seen.push(ctx.caller, ctx.get(Clock).now());
        void ctx.t("hi", "Hi, {name}", { name: "Ada" }).then((text) => seen.push(text));
        return undefined;
      },
    });
    const start = contribute(workspace.registry, fragment, async () => undefined, {
      workspace,
    } as never);
    start?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([undefined, 42, "Hi, Ada"]);
  });
});

describe("changeToken", () => {
  test("is a plain id with a type; changed() is the event a server part emits", () => {
    const GreetingsChanged = changeToken<{ count: number }>("org.example.hi/greetings-changed");
    expect(GreetingsChanged).toEqual({ kind: "change", id: "org.example.hi/greetings-changed" });
    expect(changed(GreetingsChanged, { count: 2 })).toEqual({
      change: "org.example.hi/greetings-changed",
      payload: { count: 2 },
    });
  });

  test("a workspace announces it to its listeners, each with its own copy of the payload", () => {
    const GreetingsChanged = changeToken<{ count: number }>("org.example.hi/greetings-changed");
    const workspace = new Workspace({ id: "t/w", registry: new Registry(), mounts: [] });
    const heard: [string, unknown][] = [];
    const stop = workspace.onPublish((change, payload) => {
      heard.push([change, payload]);
      (payload as { count: number }).count = -1; // a listener's copy is its own
    });
    workspace.onPublish((change, payload) => heard.push([change, payload]));
    const payload = { count: 2 };
    workspace.publish(GreetingsChanged, payload);
    stop();
    workspace.publish(GreetingsChanged, { count: 3 });
    expect(payload).toEqual({ count: 2 });
    expect(heard).toEqual([
      ["org.example.hi/greetings-changed", { count: -1 }],
      ["org.example.hi/greetings-changed", { count: 2 }],
      ["org.example.hi/greetings-changed", { count: 3 }],
    ]);
  });
});

describe("contractProblems", () => {
  test("names every command token without a title, an output or a description", () => {
    const api = {
      ID: "org.example.hi",
      Good: commandToken("org.example.hi/good", {
        title: "Good",
        input: json(v.object({ name: Name })),
        output: json(v.object({ ok: v.boolean() })),
        errors: { gone: json(v.pipe(v.object({}), v.description("Gone"))) },
      }),
      // a title left empty, no output, an undescribed property
      Bare: commandToken("org.example.hi/bare", {
        title: "",
        input: { type: "object", properties: { name: { type: "string" } } },
      }),
      Undescribed: commandToken("org.example.hi/undescribed", {
        title: "Undescribed",
        output: { type: "object" },
        errors: { gone: { type: "object" } },
      }),
    };
    expect(contractProblems(api)).toEqual([
      'command "org.example.hi/bare" has no title',
      'command "org.example.hi/bare" has no output',
      'command "org.example.hi/bare": input property "name" has no description',
      'command "org.example.hi/undescribed": error "gone" has no description',
    ]);
    expect(contractProblems({ Good: api.Good })).toEqual([]);
  });
});
