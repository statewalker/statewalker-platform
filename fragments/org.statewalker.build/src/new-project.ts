// A new project from one of the templates that fragments provide (statewalker/statewalker-root#1168),
// written as the caller who asks for it.

import {
  type Ctx,
  childUri,
  fail,
  Projects,
  parentUri,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  FileSelection,
  Nature,
  type NatureSpec,
  OpenFile,
  ProjectFiles,
  WriteFile,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { Build, NewProject, ProjectTemplate, type ProjectTemplateSpec } from "./api.js";
import { whose } from "./commands.js";
import { NEW_PROJECT } from "./texts.js";

/** The templates whose projects would work here, in their order, each owned by its fragment. */
export function templatesOf(ws: Workspace): (ProjectTemplateSpec & { source: string })[] {
  const natures = new Set(
    ws.registry.match(ws, Nature.id).map((p) => (p.create(ws) as NatureSpec | undefined)?.id),
  );
  return ws.registry
    .match(ws, ProjectTemplate.id)
    .flatMap((p) => {
      const spec = p.create(ws) as ProjectTemplateSpec | undefined;
      const { source } = p;
      if (!spec || !source || !(spec.id === source || spec.id.startsWith(`${source}/`))) return [];
      return spec.natures?.every((n) => natures.has(n)) === false ? [] : [{ ...spec, source }];
    })
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));
}

/** The folder that a new project goes in: the one given, else where the person is, beside the project
 * they are in rather than inside it. */
async function parentOf(ctx: Ctx, uri?: string): Promise<string | undefined> {
  const { workspace } = ctx;
  if (uri) return uri.replace(/\/+$/, "");
  const selection = workspace.registry.has(FileSelection.id) ? ctx.get(FileSelection) : undefined;
  let folder = (await selection?.folder()) ?? workspace.mounts()[0]?.root;
  const projects = workspace.requireFor(Projects, undefined);
  const roots = workspace.mounts().map((m) => m.root.replace(/\/+$/, ""));
  for (;;) {
    const around = folder && (await projects.of(folder));
    // (a storage that is one project has nothing beside it)
    if (!around || roots.includes(around.uri)) return folder;
    folder = parentUri(around.uri);
  }
}

/** Whether there is anything at `uri`. */
async function isThere(ctx: Ctx, uri: string): Promise<boolean> {
  const { mount, path } = ctx.workspace.resource(uri);
  return mount.require(ProjectFiles).files.exists(`/${path}`);
}

/** `templates` in the caller's language. */
const translated = async (ctx: Ctx, templates: ReturnType<typeof templatesOf>) => {
  const l10n = ctx.workspace.require(L10n);
  return Promise.all(
    templates.map(async ({ id, source, title, description }) => {
      const its = await l10n.translator(source);
      const key = ["template", ...id.slice(source.length).split("/").filter(Boolean)].join(".");
      return {
        id,
        title: its(`${key}.title`, title),
        description: its(`${key}.description`, description),
      };
    }),
  );
};

export const listTemplates = async (ctx: Ctx) => ({
  templates: await translated(ctx, templatesOf(ctx.workspace)),
});

type Choice = { name: string; template?: string };

/** The name and the template (unless it is `given`) that the person chooses; undefined when they
 * give up. */
async function ask(
  ctx: Ctx,
  parent: string,
  templates: ReturnType<typeof templatesOf>,
  given?: string,
): Promise<Choice | undefined> {
  const text = (key: keyof typeof NEW_PROJECT) => ctx.t(key, NEW_PROJECT[key]);
  const options = (await translated(ctx, templates)).map(({ id, title: name, description }) => ({
    value: id,
    name,
    label: `${name}: ${description}`,
  }));
  // a name that is free
  let name = "project";
  for (let n = 2; await isThere(ctx, childUri(parent, name)); n++) name = `project-${n}`;
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  const { choice, values } = await ctx.get(Workbench).ask({
    ...(user && { answeredBy: user }),
    // what is made of a chosen template says its name
    title: options.find((o) => o.value === given)?.name ?? (await text("new.title")),
    inputs: [
      { name: "name", label: await text("new.name"), value: name },
      ...(given === undefined
        ? [
            {
              name: "template",
              type: "select" as const,
              label: await text("new.template"),
              value: options[0]?.value ?? "",
              options: options.map(({ value, label }) => ({ value, label })),
            },
          ]
        : []),
    ],
    choices: [
      { id: "ok", label: await text("new.ok"), variant: "primary" },
      { id: "cancel", label: await text("new.cancel") },
    ],
  });
  if (choice !== "ok") return undefined;
  return { name: String(values?.name ?? ""), template: given ?? String(values?.template ?? "") };
}

export async function newProject(
  ctx: Ctx,
  given: { uri?: string; name?: string; template?: string },
) {
  const templates = templatesOf(ctx.workspace);
  const known = (id?: string) =>
    (id === undefined ? templates[0] : templates.find((t) => t.id === id)) ??
    fail(NewProject, "no-template", {
      template: id ?? "",
      templates: templates.map((t) => t.id).join(", "),
    });
  known(given.template);
  const parent = await parentOf(ctx, given.uri);
  if (!parent) return fail(NewProject, "no-storage", {});
  const chosen =
    given.name === undefined
      ? await ask(ctx, parent, templates, given.template)
      : { name: given.name, template: given.template };
  if (!chosen) return { cancelled: true };
  const template = known(chosen.template);
  const name = chosen.name.trim();
  if (!name || name.startsWith(".") || /[/\\]/.test(name))
    return fail(NewProject, "not-a-name", { name });
  const project = childUri(parent, name);
  if (await isThere(ctx, project)) return fail(NewProject, "exists", { uri: project });
  const write = ctx.command(WriteFile);
  const MANIFEST = ".project/manifest.json";
  const { [MANIFEST]: manifest, ...files } = template.files(name);
  // the manifest last: the project is whole when it is seen
  for (const [path, text] of Object.entries({ ...files, [MANIFEST]: manifest ?? "{}" }))
    await write({ uri: childUri(project, path), text });
  const its = await ctx.workspace.requireFor(Projects, undefined).of(project);
  // to the person who asked for it, not to an agent's
  if (given.name === undefined) {
    // what they run next is of this project, also while it is built for the first time
    if (its && ctx.caller) ctx.get(Workbench).workOn(its.uri, whose(ctx));
    await ctx.command(OpenFile)({ path: childUri(project, template.open) });
  }
  await ctx.command(Build)({ project: its?.uri ?? project });
  return { project, template: template.id };
}
