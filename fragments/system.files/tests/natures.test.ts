// Natures (statewalker-root#857, ADR projects-natures-builders-and-history 9-10): fragments
// contribute them through the registry, each a cheap synchronous detector over the project's
// files, its result kept for the project's change version; the manifest (or a declaration) turns
// them on or off; a nature or a manifest that asks for a fragment the application lacks has it
// proposed to the owner, never installed.

import { defineFragment, type InstallProposal, provide } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { Nature, Natures, ProjectOf, Projects, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

let detections = 0;
const web = defineFragment({
  id: "org.example.web",
  version: "1.0.0",
  contributes: () => [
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
const preview = defineFragment({ id: "org.example.preview", version: "1.0.0" });
const other = defineFragment({ id: "org.example.other", version: "1.0.0" });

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
