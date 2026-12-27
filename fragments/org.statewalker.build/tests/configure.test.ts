// The builders of a project as a caller lists and chooses them: which there are, which build it and
// why, turned on and off over its natures, their options, all kept in its manifest; who may.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { Nature, ReadFile, StatFile } from "@statewalker/system.files/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeEach, expect, test } from "vitest";
import {
  Build,
  Builder,
  type BuilderInfo,
  type BuildInfo,
  BuildStatus,
  CleanBuild,
  ConfigureBuilder,
  EXTRACT,
  ListBuilders,
  SPLIT,
} from "../src/api.js";
import { configured, entryIn } from "../src/builds.js";
import { start, until } from "./app.js";
import { runs, UPPER, upperPipeline } from "./stand-in.js";

const SITE = "resource://w/site";
const MANIFEST = `${SITE}/.project/manifest.json`;
const UPPER_CASE = { id: UPPER, title: "Upper case", nature: UPPER };

beforeEach(() => runs.clear());

async function project(manifest: object, extra: Parameters<typeof start>[1] = []) {
  const app = await start(["w"], extra);
  const { alice, write, ok } = app;
  await write(alice, MANIFEST, JSON.stringify(manifest));
  await write(alice, `${SITE}/a.txt`, "one\n");
  const list = async (token = alice) =>
    (await ok<{ builders: BuilderInfo[] }>(token, ListBuilders, { project: "site" })).builders;
  const configure = async (args: object, token = alice) =>
    (
      await ok<{ builder: BuilderInfo }>(token, ConfigureBuilder, {
        project: "site",
        builder: UPPER,
        ...args,
      })
    ).builder;
  const kept = async () =>
    JSON.parse((await ok<{ text: string }>(alice, ReadFile, { uri: MANIFEST })).text);
  const builds = async () =>
    (await ok<{ builds: BuildInfo[] }>(alice, BuildStatus, { project: "site" })).builds;
  return { ...app, alice, bob: app.bob, carol: app.carol, list, configure, kept, builds };
}

test("the builders there are, and those of a project with why and their options", async () => {
  const app = await project({ name: "site" });
  const all = await app.ok<{ builders: BuilderInfo[]; steps: string[] }>(
    app.alice,
    ListBuilders,
    {},
  );
  expect(all).toEqual({ builders: [UPPER_CASE], steps: [EXTRACT, SPLIT] });
  expect(await app.list()).toEqual([{ ...UPPER_CASE, on: false }]);
  await app.write(app.alice, MANIFEST, JSON.stringify({ name: "site", natures: [UPPER] }));
  expect(await app.list()).toEqual([{ ...UPPER_CASE, on: true, by: "nature" }]);
  const builders = [{ id: UPPER, delay: 1 }];
  await app.write(app.alice, MANIFEST, JSON.stringify({ name: "site", builders }));
  expect(await app.list()).toEqual([
    { ...UPPER_CASE, on: true, by: "manifest", config: { delay: 1 } },
  ]);
});

test("a builder turned on builds the project, by itself; turned off, no more", async () => {
  const app = await project({ name: "site", theme: "dark" });
  expect(await app.configure({ on: true })).toEqual({ ...UPPER_CASE, on: true, by: "manifest" });
  expect(await app.kept()).toEqual({ name: "site", theme: "dark", builders: [UPPER] });
  await until(async () => (await app.builds())[0]?.state === "ok");
  expect(runs.get("a.txt")).toBe(1);

  expect(await app.configure({ on: false })).toMatchObject({ on: false, by: "manifest" });
  expect(await app.builds()).toEqual([]);
  await app.write(app.alice, `${SITE}/a.txt`, "two\n");
  expect((await app.ok<{ builds: [] }>(app.alice, Build, { project: "site" })).builds).toEqual([]);
  expect(runs.get("a.txt")).toBe(1);
});

test("a builder that a nature brings is turned off, and on again", async () => {
  const app = await project({ name: "site", natures: [UPPER] });
  expect(await app.configure({ on: false })).toMatchObject({ on: false });
  expect((await app.kept()).builders).toEqual([{ id: UPPER, on: false }]);
  expect(await app.builds()).toEqual([]);
  expect(await app.configure({ on: true })).toMatchObject({ on: true });
  expect(await app.builds()).toHaveLength(1);
});

test.each([
  ["the manifest", { builders: [UPPER] }],
  ["a nature", { natures: [UPPER] }],
])("a builder of %s, off and on again, builds what changed meanwhile", async (_, brought) => {
  const app = await project({ name: "site", ...brought });
  const text = async (path: string) =>
    (await app.ok<{ text: string }>(app.alice, ReadFile, { uri: `${SITE}/build/${path}` })).text;
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text("a.txt")).toBe("ONE\n");
  await app.configure({ on: false });
  await app.write(app.alice, `${SITE}/a.txt`, "two\n");
  await app.write(app.alice, `${SITE}/new.txt`, "new\n");
  await app.configure({ on: true });
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text("a.txt")).toBe("TWO\n");
  expect(await text("new.txt")).toBe("NEW\n");
});

test("Clean removes what a builder turned off since had built", async () => {
  const app = await project({ name: "site", natures: [UPPER] });
  const clean = async () =>
    (await app.ok<{ cleaned: string[] }>(app.alice, CleanBuild, { project: "site" })).cleaned;
  await app.ok(app.alice, Build, { project: "site" });
  await app.configure({ on: false });
  expect(await clean()).toEqual([`${SITE}/build`]);
  const uri = `${SITE}/build/a.txt`;
  expect((await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri })).exists).toBe(false);
  expect(await clean()).toEqual([]);
});

test("options alone turn nothing on or off", async () => {
  const app = await project({ name: "site" });
  const config = { delay: 1 };
  expect(await app.configure({ config })).toMatchObject({ on: false, config });
  expect(await app.configure({ on: true })).toMatchObject({ on: true, config });
  expect(await app.configure({ config: {} })).toEqual({ ...UPPER_CASE, on: true, by: "manifest" });
  // nothing asked for, nothing written
  const before = await app.kept();
  await app.configure({});
  expect(await app.kept()).toEqual(before);
});

test("options alone turn off no builder whose nature the caller can't see", async () => {
  const id = "org.example.shown";
  const shown = defineFragment({
    id,
    contributes: [
      provide(Nature, {
        level: "workspace",
        create: () => ({ id, title: "Shown", detect: (p) => p.has("shown.cfg") }),
      }),
      provide(Builder, {
        level: "workspace",
        create: () => ({ id, storage: new MemFilesApi(), pipeline: upperPipeline }),
      }),
    ],
  });
  const app = await project({ name: "site" }, [shown]);
  await app.write(app.alice, `${SITE}/shown.cfg`, "yes");
  const rules = [{ path: `${SITE}/shown.cfg`, mode: "hidden", user: "bob" }];
  expect((await app.call(app.alice, "setRules", [rules])).status).toBe(200);
  const args = { builder: id, config: { delay: 1 } };
  expect(await app.configure(args, app.bob)).toMatchObject({ on: true });
  expect((await app.kept()).builders).toEqual([{ id, delay: 1 }]);
});

test("a manifest keeps what it says of the other builders, and their order", () => {
  const manifest = { name: "x", builders: ["a", { id: "b", deep: 1 }, "c"] };
  expect(configured(manifest, "b", { on: false }).builders).toEqual([
    "a",
    { id: "b", on: false, deep: 1 },
    "c",
  ]);
  // an option named as the entry's own fields does not take their place
  const tricky = configured(manifest, "b", { config: { id: "z", on: false } });
  expect(entryIn(tricky, "b")).toEqual({ on: true, config: {} });
});

test("who may: a viewer lists, an editor and an agent choose; what is refused", async () => {
  const app = await project({ name: "site" });
  expect(await app.list(app.carol)).toHaveLength(1);
  const args = { project: "site", builder: UPPER, on: true };
  expect((await app.run(app.carol, ConfigureBuilder, args)).status).toBe(403);
  expect((await app.kept()).builders).toBeUndefined();
  expect(await app.configure({ on: true }, app.bob)).toMatchObject({ on: true });
  expect(await app.configure({ on: false }, app.agent)).toMatchObject({ on: false });

  const refused = async (more: object) =>
    (await app.run(app.alice, ConfigureBuilder, { ...args, ...more })).error;
  expect(await refused({ builder: "org.example.none" })).toBe('No builder "org.example.none"');
  expect(await refused({ project: "none" })).toBe('No project "none"');
  const other = "resource://w/other/.project/manifest.json";
  await app.write(app.alice, other, JSON.stringify({ name: "site" }));
  expect(await refused({})).toContain("Several projects have this name");
  await app.write(app.alice, other, "{ damaged");
  expect(await refused({ project: "resource://w/other" })).toContain("damaged");
});

test("the options are told only to who may read the manifest", async () => {
  const app = await project({ name: "site", builders: [{ id: UPPER, delay: 1 }] });
  const rules = [{ path: MANIFEST, mode: "hidden", user: "bob" }];
  expect((await app.call(app.alice, "setRules", [rules])).status).toBe(200);
  const [seen] = (
    await app.ok<{ builders: BuilderInfo[] }>(app.bob, ListBuilders, { project: SITE })
  ).builders;
  expect(seen).toEqual({ ...UPPER_CASE, on: true, by: "manifest" });
});
