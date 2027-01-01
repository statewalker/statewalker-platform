// What the fragments declare, read as a person or an agent meets it: settings and commands that say
// what they do, views the help explains, icons that name one thing. Those that break a rule today
// are listed in declaration-rules.known.json: the list only gets shorter. A new one fails here, and
// so does a listed one that is mended, until it leaves the list.

import { beforeAll, describe, expect, test } from "vitest";
import known from "./declaration-rules.known.json" with { type: "json" };
import { type Declarations, RULES, readDeclarations } from "./declaration-rules-support.js";

let declared: Declarations;
beforeAll(async () => {
  declared = await readDeclarations();
}, 120_000);

test("the declarations are read", () => {
  expect(declared.commands.length).toBeGreaterThan(300);
  expect(declared.menus.length).toBeGreaterThan(90);
  expect(declared.settings.length).toBeGreaterThan(40);
  expect(declared.topics.length).toBeGreaterThan(20);
  expect(declared.places.length).toBeGreaterThan(5);
  expect(Object.keys(known).sort()).toEqual(Object.keys(RULES).sort());
});

for (const [rule, offenders] of Object.entries(RULES))
  test(rule, () => {
    const listed = (known as Record<string, string[]>)[rule] ?? [];
    const found = [...new Set(offenders(declared))].sort();
    expect(
      found.filter((o) => !listed.includes(o)),
      "new offenders",
    ).toEqual([]);
    expect(
      listed.filter((o) => !found.includes(o)),
      "mended: take them off declaration-rules.known.json",
    ).toEqual([]);
  });

describe("each rule is red on a bad declaration and quiet on a good one", () => {
  const nothing: Declarations = { commands: [], menus: [], settings: [], topics: [], places: [] };
  const item = (command: string, title: string, icon?: string) => ({
    fragment: command.split("/")[0] as string,
    value: { menu: "view", command, title, ...(icon ? { icon } : {}) },
  });
  const run = (rule: string, d: Partial<Declarations>) => RULES[rule]?.({ ...nothing, ...d });

  test("settings and commands", () => {
    const setting = "a setting says what it does";
    expect(run(setting, { settings: [{ fragment: "f", value: { key: "k" } }] })).toEqual(["f/k"]);
    expect(
      run(setting, { settings: [{ fragment: "f", value: { key: "k", description: "Why" } }] }),
    ).toEqual([]);
    const command = "a command that agents may run says what it does";
    const at = (o: object) => ({
      commands: [{ fragment: "f", value: { id: "f/c", title: "Do", expose: ["mcp"], ...o } }],
    });
    expect(run(command, at({}))).toEqual(["f/c"]);
    expect(run(command, at({ description: "Do" }))).toEqual(["f/c"]);
    expect(run(command, at({ description: "Does it, once." }))).toEqual([]);
    expect(run(command, at({ expose: [] }))).toEqual([]);
  });

  test("names a command of agents that asks, and doesn't say when nobody is there", () => {
    const rule = "a command that agents may run and that asks says when nobody is there to ask";
    const confirmed = (..._: unknown[]) => true;
    const asks = (more: object) => ({
      commands: [
        { fragment: "f", value: { id: "f/remove-bed", run: () => confirmed("sure?"), ...more } },
      ],
    });
    expect(run(rule, asks({ expose: ["agent"] }))).toEqual(["f/remove-bed"]);
    expect(run(rule, asks({ expose: ["agent"], errors: { "nobody-to-ask": {} } }))).toEqual([]);
    expect(run(rule, asks({}))).toEqual([]);
  });

  test("what is removed", () => {
    const rule = "a command asks before it removes something";
    const removes = (id: string, run: unknown) => ({
      commands: [{ fragment: "f", value: { id, title: "Remove", run } }],
    });
    const offerUndo = (..._: unknown[]) => {};
    const confirmed = (..._: unknown[]) => true;
    expect(
      run(
        rule,
        removes("f/remove-bed", () => "gone"),
      ),
    ).toEqual(["f/remove-bed"]);
    expect(
      run(
        rule,
        removes("f/remove-bed", () => offerUndo("back")),
      ),
    ).toEqual(["f/remove-bed"]);
    expect(
      run(
        rule,
        removes("f/remove-bed", () => confirmed("sure?") && offerUndo("back")),
      ),
    ).toEqual([]);
    expect(
      run(
        rule,
        removes("f/water", () => "wet"),
      ),
    ).toEqual([]);
  });

  test("the places of an application", () => {
    const rule = "a place of an application names commands that there are";
    const commands = [{ fragment: "f", value: { id: "f/show" } }];
    const at = (views: string[]) => [
      { app: "garden", place: { id: "beds", title: "Beds", icon: "list", views } },
    ];
    expect(run(rule, { commands, places: at(["f/show"]) })).toEqual([]);
    expect(run(rule, { commands, places: at(["f/show", "f/gone"]) })).toEqual([
      "garden, beds: f/gone",
    ]);
  });

  test("the help, icons and titles", () => {
    const help = "the help explains what the View menu opens";
    const menus = [item("f/show", "Beds", "leaf")];
    const topic = (value: object) => ({ menus, topics: [{ fragment: "f", value }] });
    expect(run(help, { menus })).toEqual(["f/show"]);
    expect(run(help, topic({ commands: ["show"] }))).toEqual([]);
    expect(run(help, topic({ views: ["f/beds"] }))).toEqual([]);
    const icon = "an icon of the View menu names one thing";
    expect(run(icon, { menus })).toEqual([]);
    expect(run(icon, { menus: [...menus, item("g/show", "Trees", "leaf")] })).toEqual([
      "leaf: f/show, g/show",
    ]);
    const drawn = "an icon that a menu names is drawn";
    expect(run(drawn, { menus })).toEqual(["f/show: leaf"]);
    expect(run(drawn, { menus: [item("f/show", "Beds", "list")] })).toEqual([]);
    const title = "a menu item is in Title Case";
    expect(run(title, { menus: [item("f/show", "Beds of the Garden…")] })).toEqual([]);
    expect(run(title, { menus: [item("f/show", "File sync")] })).toEqual(["f/show: File sync"]);
    const tag = "a command that opens a view says by a tag what the view is for";
    const opens = (...tags: string[]) => ({
      menus,
      commands: [
        { fragment: "f", value: { id: "f/show", tags, output: { properties: { surfaceId: {} } } } },
      ],
    });
    expect(run(tag, opens("beds"))).toEqual(["f/show"]);
    expect(run(tag, opens("notes", "files"))).toEqual(["f/show"]);
    expect(run(tag, opens("beds.write", "files"))).toEqual(["f/show"]);
    expect(run(tag, opens("beds", "files"))).toEqual([]);
    expect(run(tag, { ...opens(), menus: [] })).toEqual([]);
  });
});
