// A new project from a template (statewalker/statewalker-root#1168): the templates offered are those
// whose natures are there, a person is asked for the name and the template, an agent names them.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import filesRuntime from "@statewalker/system.files";
import {
  FileSelection,
  type FileSelectionApi,
  Nature,
  ReadFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, Workbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  ListTemplates,
  NewProject,
  ProjectTemplate,
  type ProjectTemplateSpec,
} from "../src/api.js";

const OWNER = "org.statewalker.build.sample";
const template = (id: string, more: Partial<ProjectTemplateSpec> = {}) =>
  provide(ProjectTemplate, {
    level: "workspace",
    create: () => ({
      id,
      title: id,
      description: "a sample",
      open: "docs/read.txt",
      files: (name) => ({
        ".project/manifest.json": JSON.stringify({ name, natures: [OWNER] }),
        "docs/read.txt": `About ${name}`,
      }),
      ...more,
    }),
  });

/** The folder that a person has open. */
const open: { folder?: string } = {};

/** The project the caller works in. */
const WorkedIn = declare(OWNER).command("worked-in", {
  title: "Worked in",
  output: s.object({ project: s.string() }),
});

const sample = defineFragment({
  id: OWNER,
  title: "Sample",
  contributes: [
    provide(Nature, { level: "workspace", create: () => ({ id: OWNER, title: "Sample" }) }),
    provide(FileSelection, {
      level: "workspace",
      create: () =>
        ({
          folder: async () => open.folder,
          reveal: async () => {},
        }) as unknown as FileSelectionApi,
    }),
    template(`${OWNER}/second`, { order: 2 }),
    template(`${OWNER}/first`, { order: 1, natures: [OWNER] }),
    template(`${OWNER}/other`, { natures: ["not.here"] }),
    template("someone.else/template"),
    command(WorkedIn, async (ctx) => {
      const user = ctx.runtime.principal({ caller: ctx.caller as string }).user ?? "";
      return { project: ctx.workspace.require(Workbench).projectOf(user) ?? "" };
    }),
  ],
});

const start = async () => {
  const build = await fragmentPackage(new URL("..", import.meta.url));
  const files = withServer(filesRuntime, filesServer);
  const app = await testApplication([l10n, workbench, files, build, sample], {
    owner: "alice",
    again: true,
  });
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["w"] });
  return app;
};

test("a project is made of a template, by its name", async () => {
  const app = await start();
  const make = (name: string, template?: string) =>
    app.run(NewProject, { uri: "resource://w/", name, ...(template && { template }) });
  expect(await make("one")).toEqual({
    project: "resource://w/one",
    template: `${OWNER}/first`,
  });
  expect(await app.run(ReadFile, { uri: "resource://w/one/docs/read.txt" })).toMatchObject({
    text: "About one",
  });
  await expect(make("one")).rejects.toMatchObject({ code: "exists" });
  for (const name of ["", " ", ".git", "a/b"])
    await expect(make(name)).rejects.toMatchObject({ code: "not-a-name" });
  // one that would not work here, and one that is not its fragment's, are not offered
  for (const id of [`${OWNER}/other`, "someone.else/template"])
    await expect(make("two", id)).rejects.toMatchObject({
      code: "no-template",
      data: { template: id, templates: `${OWNER}/first, ${OWNER}/second` },
    });
  expect(await app.run(ListTemplates, {})).toEqual({
    templates: ["first", "second"].map((name) => ({
      id: `${OWNER}/${name}`,
      title: `${OWNER}/${name}`,
      description: "a sample",
    })),
  });
  // without a folder: where the person is, beside the project they have open
  open.folder = "resource://w/one/docs";
  expect(await app.run(NewProject, { name: "two" })).toMatchObject({ project: "resource://w/two" });
  open.folder = "resource://w/more";
  expect(await app.run(NewProject, { name: "three" })).toMatchObject({
    project: "resource://w/more/three",
  });
  open.folder = undefined;
  await app.call("share", "carol", "viewer");
  await expect(
    app.runAs("carol", NewProject.id, { uri: "resource://w", name: "hers" }),
  ).rejects.toMatchObject({ status: 403 });
});

test("a person is asked for its name and what it starts from", async () => {
  const app = await start();
  await app.run(NewProject, { name: "project" });
  await app.run(ShowWorkbench, {});
  const tab = new Subscriber("tab", await app.connect());
  const dialogs = dialogsView("alice");
  const ask = async (choice: string, values?: object) => {
    const made = app.run(NewProject, {});
    await tab.until(() => tab.model(dialogs)?.dialog);
    const { id, inputs } = tab.model(dialogs).dialog;
    await tab.act(dialogs, "answer", { id, choice, values });
    const answer = await made;
    await tab.until(() => !tab.model(dialogs)?.dialog);
    return { inputs, answer };
  };
  const { inputs, answer } = await ask("cancel");
  expect(answer).toEqual({ cancelled: true });
  // a name that is free, and the templates in their order
  expect(inputs).toMatchObject([
    { name: "name", value: "project-2" },
    { name: "template", type: "select", value: `${OWNER}/first` },
  ]);
  expect(inputs[1].options).toEqual([
    { value: `${OWNER}/first`, label: `${OWNER}/first: a sample` },
    { value: `${OWNER}/second`, label: `${OWNER}/second: a sample` },
  ]);
  const made = await ask("ok", { name: "mine", template: `${OWNER}/second` });
  expect(made.answer).toEqual({ project: "resource://w/mine", template: `${OWNER}/second` });
  // it is the one they work in now, before their page shows a file of it
  expect(await app.run(WorkedIn, {})).toEqual({ project: "resource://w/mine" });
});
