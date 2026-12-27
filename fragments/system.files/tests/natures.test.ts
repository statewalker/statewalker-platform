// Natures (statewalker-root#857, ADR projects-natures-builders-and-history 9-10): fragments
// contribute them through the registry, each a cheap synchronous detector over the project's
// files, its result kept for the project's change version; the manifest (or a declaration) turns
// them on or off; a nature or a manifest that asks for a fragment the application lacks has it
// proposed to the owner, never installed.

import { defineFragment, type InstallProposal, provide } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import {
  Nature,
  Natures,
  ProjectOf,
  Projects,
  ReadFile,
  SetNatures,
  WriteFile,
} from "../src/api.js";
import { testRuntime } from "./app.js";

let detections = 0;
const web = defineFragment({
  id: "org.example.web",
  contributes: [
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: "org.example.web",
        title: "Web",
        fragments: ["org.example.preview"],
        detect: (p) => {
          detections++;
          return p.has("package.json");
        },
      }),
    }),
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: "org.example.web/astro",
        title: "Astro",
        detect: (p) => p.paths.some((path) => /(^|\/)astro\.config\.m?js$/.test(path)),
      }),
    }),
  ],
});
const preview = defineFragment({ id: "org.example.preview" });
const other = defineFragment({ id: "org.example.other" });

const setup = () => testRuntime({ fragments: [web], extra: [preview, other] });
const manifest = (uri: string, m: object) => ({
  uri: `${uri}/.project/manifest.json`,
  text: JSON.stringify(m),
});
const proposals = async (api: (m: string) => Promise<unknown>) =>
  ((await api("describe")) as { proposals: InstallProposal[] }).proposals;

test("natures are detected by their fragments' detectors; the fragments they bring are proposed", async () => {
  const { run, api } = await setup();
  expect((await run(Natures, {})).natures).toEqual([
    { id: "org.example.web", title: "Web", source: "org.example.web" },
    { id: "org.example.web/astro", title: "Astro", source: "org.example.web" },
  ]);
  await run(WriteFile, manifest("resource://notes/site", { name: "Site" }));
  await run(WriteFile, { uri: "resource://notes/site/package.json", text: "{}" });
  const { project } = await run(ProjectOf, { uri: "resource://notes/site/package.json" });
  expect(project).toMatchObject({ natures: ["org.example.web"], missing: ["org.example.preview"] });
  expect(await proposals(api)).toEqual([
    {
      id: "org.example.preview",
      reasons: ["resource://notes/site"],
      at: expect.any(Number),
    },
  ]);
  // proposed, not installed; once the owner installs it, nothing is missing
  expect(((await api("describe")) as { fragments: string[] }).fragments).not.toContain(
    "org.example.preview",
  );
  await api("install", "org.example.preview");
  expect((await run(ProjectOf, { uri: "resource://notes/site" })).project?.missing).toEqual([]);
});

test("a detection is kept for the project's change version, and redone after a change", async () => {
  const { run } = await setup();
  await run(WriteFile, manifest("resource://notes/site", {}));
  await run(WriteFile, { uri: "resource://notes/site/package.json", text: "{}" });
  await run(Projects, {});
  const before = detections;
  await run(Projects, {});
  await run(ProjectOf, { uri: "resource://notes/site" });
  expect(detections).toBe(before);
  await run(WriteFile, { uri: "resource://notes/site/astro.config.mjs", text: "export {}" });
  const { project } = await run(ProjectOf, { uri: "resource://notes/site" });
  expect(project?.natures).toEqual(["org.example.web", "org.example.web/astro"]);
  expect(detections).toBe(before + 1);
});

test("the manifest turns natures on and off over the detectors; an unknown one's fragment is proposed", async () => {
  const { run, api } = await setup();
  await run(WriteFile, { uri: "resource://notes/off/package.json", text: "{}" });
  await run(WriteFile, manifest("resource://notes/off", { natures: { "org.example.web": false } }));
  await run(WriteFile, manifest("resource://notes/on", { natures: ["org.example.web/astro"] }));
  await run(
    WriteFile,
    manifest("resource://notes/asks", {
      natures: ["org.example.other/kind"],
      fragments: ["org.example.none"],
    }),
  );
  const { projects } = await run(Projects, {});
  expect(projects.map((p) => [p.uri, p.natures, p.missing])).toEqual([
    [
      "resource://notes/asks",
      ["org.example.other/kind"],
      ["org.example.none", "org.example.other"],
    ],
    ["resource://notes/off", [], []],
    ["resource://notes/on", ["org.example.web/astro"], []],
  ]);
  // only what the catalog has is proposed
  expect((await proposals(api)).map((p) => p.id)).toEqual(["org.example.other"]);
});

test("the natures a folder would have are offered for Open as project", async () => {
  const { run } = await setup();
  await run(WriteFile, { uri: "resource://notes/app/package.json", text: "{}" });
  expect((await run(Natures, { uri: "resource://notes/app" })).detected).toEqual([
    "org.example.web",
  ]);
});

test("the natures offered for a folder come from what the caller sees", async () => {
  const { h, run, request, api } = await setup();
  await api("share", "bob", "editor");
  await api("setRules", [
    { path: "resource://notes/app/package.json", mode: "hidden", user: "bob" },
  ]);
  const bob = await h.login("bob");
  await run(WriteFile, { uri: "resource://notes/app/package.json", text: "{}" });
  expect((await run(Natures, { uri: "resource://notes/app" })).detected).toEqual([
    "org.example.web",
  ]);
  expect((await request(Natures, { uri: "resource://notes/app" }, bob)).value?.detected).toEqual(
    [],
  );
});

test("a project's natures are detected over what its caller sees", async () => {
  const { h, run, request, api } = await setup();
  await api("share", "bob", "editor");
  await api("setRules", [
    { path: "resource://notes/app/package.json", mode: "hidden", user: "bob" },
  ]);
  const bob = await h.login("bob");
  await run(WriteFile, manifest("resource://notes/app", { name: "A" }));
  await run(WriteFile, { uri: "resource://notes/app/package.json", text: "{}" });
  expect((await run(Projects, {})).projects[0]?.natures).toEqual(["org.example.web"]);
  expect((await request(Projects, {}, bob)).value?.projects[0]?.natures).toEqual([]);
  expect(
    (await request(ProjectOf, { uri: "resource://notes/app" }, bob)).value?.project?.natures,
  ).toEqual([]);
  // the owner's detection is not changed by bob's
  expect((await run(Projects, {})).projects[0]?.natures).toEqual(["org.example.web"]);
});

test("a caller's detection is kept too, in a runtime with no path rules", async () => {
  const { h, run, request } = await setup();
  const alice = await h.login("alice");
  await run(WriteFile, manifest("resource://notes/site", {}));
  await run(WriteFile, { uri: "resource://notes/site/package.json", text: "{}" });
  await request(Projects, {}, alice);
  const before = detections;
  await request(Projects, {}, alice);
  await request(ProjectOf, { uri: "resource://notes/site" }, alice);
  expect(detections).toBe(before);
});

test("natures are turned on and off over what the files show, or left to them again", async () => {
  const { run, api } = await setup();
  const uri = "resource://notes/site";
  await run(WriteFile, manifest(uri, { name: "Site", theme: "dark" }));
  await run(WriteFile, { uri: `${uri}/package.json`, text: "{}" });
  const kept = async () =>
    JSON.parse((await run(ReadFile, { uri: `${uri}/.project/manifest.json` })).text ?? "");
  const [WEB, ASTRO] = ["org.example.web", "org.example.web/astro"];

  // what it answers is the project as it is now; the fragment a nature brings is proposed
  const on = await run(SetNatures, {
    uri: `${uri}/`,
    natures: { [ASTRO]: true, "org.example.other/kind": true },
  });
  expect(on.project.natures).toEqual(["org.example.other/kind", WEB, ASTRO]);
  expect((await kept()).natures).toEqual([ASTRO, "org.example.other/kind"]);
  expect((await proposals(api)).map((p) => p.id)).toContain("org.example.other");

  const off = await run(SetNatures, {
    uri,
    natures: { [WEB]: false, "org.example.other/kind": null },
  });
  expect(off.project.natures).toEqual([ASTRO]);
  expect((await kept()).natures).toEqual({ [ASTRO]: true, [WEB]: false });

  const auto = await run(SetNatures, { uri, natures: { [WEB]: null, [ASTRO]: null } });
  expect(auto.project.natures).toEqual([WEB]);
  expect(await kept()).toEqual({ name: "Site", theme: "dark" });
});

test("whose natures are not set: no project's, a declared one's, a damaged one's, a viewer's", async () => {
  const { h, run, request, api } = await testRuntime({
    fragments: [web],
    projects: [{ path: "resource://notes/declared", natures: ["org.example.web"] }],
  });
  const natures = { "org.example.web": true };
  const uri = "resource://notes/site";
  await run(WriteFile, manifest(uri, { name: "Site" }));
  await run(WriteFile, { uri: `${uri}/docs/a.md`, text: "a" });
  await run(WriteFile, { uri: "resource://notes/bad/.project/manifest.json", text: "[]" });
  const refused = (at: string) =>
    run(SetNatures, { uri: at, natures }).catch((e: Error) => e.message);
  // a folder inside a project is not it
  expect(await refused(`${uri}/docs`)).toBe("There is no such project");
  expect(await refused("resource://notes/none")).toBe("There is no such project");
  expect(await refused("resource://notes/bad")).toContain("damaged");
  expect(await refused("resource://notes/declared")).toContain("configuration");
  await api("share", "carol", "viewer");
  expect((await request(SetNatures, { uri, natures }, await h.login("carol"))).status).toBe(403);
  await api("share", "bob", "editor");
  expect((await request(SetNatures, { uri, natures }, await h.login("bob"))).status).toBe(200);
});
