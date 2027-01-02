// What a command is found by (`CommandLabels`): optional, plain data on its token, kept by the
// registry; its tags are dot hierarchies. And the commands a caller may ask for.

import { expect, test } from "vitest";
import { command, contribute, defineFragment } from "../src/index.js";
import { Registry } from "../src/registry.js";
import { declare } from "../src/schema.js";
import { isCapability, isTag, isUnderTag, SENDS_OUT, sendsOut } from "../src/tokens.js";

const ID = "org.example.garage";
const { command: declared } = declare(ID);
const labels = {
  description: "Puts the car away.",
  categories: ["Garage"],
  tags: ["garage.places"],
  keywords: ["wheels"],
};
const Park = declared("park", { title: "Park", ...labels, access: "read", expose: ["agent"] });
const Wash = declared("wash", { title: "Wash" });
const Sell = declared("sell", { title: "Sell", access: "admin", expose: ["agent"] });

const garage = (...tokens: (typeof Park)[]) =>
  defineFragment({ id: ID, contributes: tokens.map((t) => command(t, async () => ({}))) });
const registryOf = (...tokens: (typeof Park)[]) => {
  const registry = new Registry();
  contribute(registry, garage(...tokens), async () => undefined, {} as never);
  return registry;
};

test("a command keeps its labels; one without any has none", () => {
  const registry = registryOf(Park, Wash);
  expect(registry.command(Park.id)).toMatchObject(labels);
  expect(Object.keys(registry.command(Wash.id) ?? {})).not.toContain("tags");
  expect(JSON.parse(JSON.stringify(Park))).toMatchObject(labels);
});

test("a tag is a dot hierarchy, and none of the reserved ones", () => {
  for (const tag of ["files", "files.organize", "a.b-2.c"]) expect(isTag(tag), tag).toBe(true);
  for (const tag of ["Files", "files.", "a b", "level.read", "fragment", ""])
    expect(isTag(tag), tag).toBe(false);
  expect(isUnderTag("files", "files.organize")).toBe(true);
  expect(isUnderTag("files", "filesystem")).toBe(false);
  const Odd = declared("odd", { title: "Odd", tags: ["Not a tag"] });
  expect(() => registryOf(Odd)).toThrow(/"Not a tag" is not a tag/);
});

test("a caller may ask for the commands of their level, their agent for those exposed to agents", () => {
  const registry = registryOf(Park, Wash, Sell);
  const ids = (...who: Parameters<Registry["commandsFor"]>) =>
    registry.commandsFor(...who).map((c) => c.id);
  expect(ids()).toEqual([Park.id, Wash.id, Sell.id]);
  expect(ids({ level: "read" })).toEqual([Park.id]);
  expect(ids({ level: "write" })).toEqual([Park.id, Wash.id]);
  expect(ids({ level: "write", agent: "assistant" })).toEqual([Park.id]);
  expect(ids({ level: "admin", agent: "assistant" })).toEqual([Park.id, Sell.id]);
});

test("a command of one user is listed for them alone, and taken out again", () => {
  const registry = registryOf(Park);
  const add = (id: string, only?: string) =>
    registry.addCommand({
      id,
      source: ID,
      access: "read",
      expose: ["agent"],
      ...(only ? { only } : {}),
      run: async () => ({}),
    });
  const remove = add(`${ID}/hers`, "ada");
  const listed = (user?: string) => registry.commands(user).map((c) => c.id);
  expect(listed()).toEqual([Park.id]);
  expect(listed("bob")).toEqual([Park.id]);
  expect(listed("ada")).toEqual([Park.id, `${ID}/hers`]);
  const asked = (user?: string) =>
    registry.commandsFor({ level: "admin", ...(user ? { user } : {}) }).map((c) => c.id);
  expect(asked()).toEqual([Park.id]);
  expect(asked("bob")).toEqual([Park.id]);
  expect(asked("ada")).toEqual([Park.id, `${ID}/hers`]);
  // the runtime's own work sees every one: the search indexes them
  expect(registry.commandsFor()).toHaveLength(2);

  const { revision } = registry;
  remove();
  expect(registry.command(`${ID}/hers`)).toBeUndefined();
  expect(registry.revision).toBeGreaterThan(revision);
  // an old remover leaves what took the id since
  add(`${ID}/hers`);
  remove();
  expect(listed()).toEqual([Park.id, `${ID}/hers`]);
});

test("a capability is a subject with one of five actions, and no other tag is one", () => {
  for (const tag of [
    "git.read",
    "git.write.branches",
    "sql-tables.run",
    "deploy.share",
    "s3.manage",
  ])
    expect(isCapability(tag), tag).toBe(true);
  // for finding and placing; marks the code reads; a server's own name; reserved; not a tag
  for (const tag of [
    "git",
    "read",
    "files.organize",
    "agents.ask-first",
    "code.fix",
    "git.branches.read",
  ])
    expect(isCapability(tag), tag).toBe(false);
  for (const tag of [
    "outside.read",
    "outside.write.x",
    "level.read",
    "fragment.read",
    "Git.read",
    "",
  ])
    expect(isCapability(tag), tag).toBe(false);
});

test("what may send something out: a share, a tool of an outside server, or the mark", () => {
  for (const tags of [["git.write", "git.share"], ["outside.github"], ["web.read", SENDS_OUT]])
    expect(sendsOut(tags), tags.join()).toBe(true);
  for (const tags of [undefined, [], ["git.read", "files.write"], ["share"], ["agents.ask-first"]])
    expect(sendsOut(tags), String(tags)).toBe(false);
});
