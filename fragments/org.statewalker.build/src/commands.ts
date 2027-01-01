// The build fragment's commands (statewalker/statewalker-root#859): build a project now, read
// where its builds stand and their problems, clean them, and open the Problems view. A project is
// named by its name or its folder's URI, among those the caller sees (`not-found` else, the same
// for one hidden from them); building and cleaning need write access to its folder (the output
// is written there), reading only that the caller sees it. Each in one declaration, with its menu
// items (ADR fragment-declaration-api).

import {
  Access,
  type CommandScope,
  type Ctx,
  childUri,
  command,
  fail,
  type ProjectData,
  Projects,
} from "@statewalker/core.sdk";
import { AuthError, notHeldToPart } from "@statewalker/core.sdk/access";
import { ProjectFiles, ProjectManifests } from "@statewalker/system.files/api";
import { STATUSBAR, Workbench } from "@statewalker/system.workbench/api";
import {
  Build,
  type BuilderInfo,
  type BuilderSpec,
  BuildJobs,
  BuildStatus,
  CleanBuild,
  ConfigureBuilder,
  ListBuilders,
  ListProblems,
  ListTemplates,
  NewProject,
  outputFolder,
  RebuildProject,
  ShowProblems,
} from "./api.js";
import { buildsOf, configured, entryIn } from "./builds.js";
import { chainOf } from "./chain.js";
import { listTemplates, newProject } from "./new-project.js";
import { showProblems } from "./views.js";

/** The caller's user; none for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The projects the caller sees. None of an agent held to a part of it: a build reads the whole
 * project, and its problems and its output tell of the rest. */
export async function visibleProjects(ctx: Ctx): Promise<ProjectData[]> {
  if (!ctx.workspace.registry.has(Projects.id)) return [];
  return notHeldToPart(ctx, await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {}));
}

/** The project a build is of when none is named: the one the caller works in, else the first of
 * theirs. */
async function workedIn(ctx: Ctx): Promise<string> {
  const { registry } = ctx.workspace;
  const uri = registry.has(Workbench.id)
    ? ctx.workspace.require(Workbench).projectOf(whose(ctx))
    : undefined;
  const all = await visibleProjects(ctx);
  return (all.find((p) => p.uri === uri) ?? all[0])?.uri ?? "";
}

/** The commands that name a project, each declaring `not-found`. */
type Named = typeof Build | typeof BuildStatus | typeof ListProblems | typeof CleanBuild;

/** The project a command names, by its name or URI, among those the caller sees (`not-found`
 * else: one hidden from them is answered as one that does not exist). */
export async function projectNamed(ctx: Ctx, token: Named, name: string): Promise<ProjectData> {
  const wanted = String(name ?? "").replace(/\/+$/, "");
  const found = (await visibleProjects(ctx)).find((p) => p.name === wanted || p.uri === wanted);
  if (!found) return fail(token, "not-found", { project: wanted });
  // the runtime's own data: its manifest whole, its natures as the runtime detected them
  const all = await buildsOf(ctx.workspace).projects();
  return all.find((p) => p.uri === found.uri) ?? found;
}

/** The project whose builders a command reads or chooses, as the caller sees it: a name that
 * several have is not guessed. */
async function chosenProject(
  ctx: Ctx,
  token: typeof ListBuilders | typeof ConfigureBuilder,
  name: string,
): Promise<ProjectData> {
  const wanted = name.replace(/\/+$/, "");
  const all = await visibleProjects(ctx);
  const named = all.filter((p) => p.name === wanted);
  const found = all.find((p) => p.uri === wanted) ?? named[0];
  if (!found) return fail(token, "not-found", { project: wanted });
  if (found.uri !== wanted && named.length > 1)
    return fail(token, "several-projects", { projects: named.map((p) => p.uri).join(", ") });
  return found;
}

const infoOf = (spec: BuilderSpec): BuilderInfo => ({
  id: spec.id,
  title: spec.title ?? spec.id,
  nature: spec.nature ?? spec.id,
});

/** What a builder is to a project: whether it builds it, as the status tells too, and the options,
 * for a caller who may read the manifest. */
async function buildsWith(ctx: Ctx, spec: BuilderSpec, seen: ProjectData): Promise<BuilderInfo> {
  const b = buildsOf(ctx.workspace);
  const own = (await b.projects()).find((p) => p.uri === seen.uri) ?? seen;
  const on = b.applies(spec, own) !== undefined;
  const entry = entryIn(own.manifest, spec.id);
  const config = entryIn(seen.manifest, spec.id)?.config;
  return {
    ...infoOf(spec),
    on,
    ...(entry ? { by: "manifest" as const } : on ? { by: "nature" as const } : {}),
    ...(config && Object.keys(config).length ? { config } : {}),
  };
}

const assertWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};

/** The caller may write the project's output folder and everything under it (a build rewrites
 * what it wrote there, Clean removes it): as moving a folder needs (system.files' ops). A refusal
 * names no entry: one hidden from the caller stays unnamed. */
async function assertOutput(ctx: Ctx, project: ProjectData) {
  if (!ctx.caller) return;
  let folder: string;
  try {
    folder = outputFolder(project);
  } catch {
    return; // refused anyway: the build does not start, Clean has nothing of its own
  }
  assertWrite(ctx, childUri(project.uri, folder));
  const access = ctx.get(Access).of({ caller: ctx.caller });
  const resource = ctx.workspace.resource(project.uri);
  const files = resource.mount.require(ProjectFiles).files;
  const root = `/${[resource.path, folder].filter(Boolean).join("/")}`;
  if (!(await files.exists(root))) return;
  for await (const e of files.list(root, { recursive: true })) {
    const at = access(childUri(resource.mount.root, e.path.replace(/^\/+/, "")));
    if (at !== "write" && at !== "admin")
      throw new AuthError(403, "You may not write everything in the project's output folder");
  }
}

/** The projects a reading command covers: the one it names, else all the caller sees, each as
 * the runtime has it. */
async function covered(ctx: Ctx, token: Named, project: string | undefined) {
  const b = buildsOf(ctx.workspace);
  b.activate();
  const projects = project ? [await projectNamed(ctx, token, project)] : await visibleProjects(ctx);
  const all = await b.projects();
  return projects.map((p) => all.find((a) => a.uri === p.uri) ?? p);
}

export const commands = () => [
  command(
    Build,
    async (ctx, { project, builder, full, unasked }) => {
      const p = await projectNamed(ctx, Build, project ?? (await workedIn(ctx)));
      assertWrite(ctx, p.uri);
      await assertOutput(ctx, p);
      const b = buildsOf(ctx.workspace);
      // a job of the caller's: theirs to follow and cancel in the Jobs views; one they did not ask
      // for is the runtime's own, as those that follow their edits
      const entries = b.entriesOf([p], builder);
      return {
        builds: await b.build(entries, full === true, unasked ? undefined : ctx.get(BuildJobs)),
      };
    },
    {
      menu: [
        {
          menu: "run",
          title: "Build Project",
          group: "build",
          order: 1,
          key: "Ctrl+Shift+B",
          icon: "hammer",
        },
      ],
    },
  ),
  command(RebuildProject, (ctx) => ctx.runtime.run(Build, { full: true }), {
    menu: { menu: "run", title: "Rebuild Project", group: "build", order: 2 },
  }),
  command(BuildStatus, async (ctx, { project }) => {
    const b = buildsOf(ctx.workspace);
    const own = await covered(ctx, BuildStatus, project);
    // its counts as the caller reads the problems: one about a file hidden from them is not
    // counted (#373: a count alone would tell them that file exists)
    return {
      builds: (await b.load(b.entriesOf(own))).map((e) => {
        const seen = b.problemsFor([e], ctx);
        const errors = seen.filter((p) => p.severity === "error").length;
        return {
          ...e.info,
          // failed for a run that could not start (its error is the build's, shown to all),
          // else only for errors the caller sees: a hidden file's error would show (#373)
          state: e.info.state === "failed" && errors === 0 && !e.info.error ? "ok" : e.info.state,
          problems: seen.length,
          errors,
        };
      }),
    };
  }),
  command(ListProblems, async (ctx, { project }) => {
    const b = buildsOf(ctx.workspace);
    const own = await covered(ctx, ListProblems, project);
    const built = b.problemsFor(await b.load(b.entriesOf(own)), ctx);
    return { problems: [...built, ...(await b.problemsBeside(own, ctx))] };
  }),
  command(
    CleanBuild,
    async (ctx, { project, builder }) => {
      const p = await projectNamed(ctx, CleanBuild, project ?? (await workedIn(ctx)));
      assertWrite(ctx, p.uri);
      await assertOutput(ctx, p);
      const b = buildsOf(ctx.workspace);
      return { cleaned: await b.clean(await b.builtIn([p], builder)) };
    },
    { menu: { menu: "run", title: "Clean Project", group: "build", order: 3, icon: "trash-2" } },
  ),
  command(ListBuilders, async (ctx, { project }) => {
    const specs = buildsOf(ctx.workspace).specs();
    const { steps } = chainOf(ctx.workspace);
    if (project === undefined) return { builders: specs.map(infoOf), steps };
    const p = await chosenProject(ctx, ListBuilders, project);
    return { builders: await Promise.all(specs.map((spec) => buildsWith(ctx, spec, p))), steps };
  }),
  command(ConfigureBuilder, async (ctx, { project, builder, on, config }) => {
    const p = await chosenProject(ctx, ConfigureBuilder, project);
    const b = buildsOf(ctx.workspace);
    const spec = b.specs().find((s) => s.id === builder);
    if (!spec) return fail(ConfigureBuilder, "no-builder", { builder });
    const as = ctx.caller ? { caller: ctx.caller } : {};
    // as the runtime has it: the caller may not see the files that show its nature
    const used = b.applies(spec, (await b.projects()).find((x) => x.uri === p.uri) ?? p);
    // from now on the change stream builds it, this change of its manifest first
    b.activate();
    const refused = await ctx.workspace.require(ProjectManifests).update(
      p.uri,
      (manifest) => {
        if (on === undefined && !config) return manifest;
        return configured(manifest, builder, {
          // options alone, of a builder the project does not use, do not turn it on
          on: on ?? (entryIn(manifest, builder) ? undefined : used !== undefined),
          config,
        });
      },
      as,
    );
    if (refused === "not-a-project") return fail(ConfigureBuilder, "not-found", { project });
    if (refused) return fail(ConfigureBuilder, refused, {});
    const now = await ctx.get(Projects).of(p.uri, as);
    return { builder: await buildsWith(ctx, spec, now ?? p) };
  }),
  command(ListTemplates, listTemplates),
  command(NewProject, newProject, {
    menu: { menu: "file", group: "new", order: 3, icon: "folder-plus" },
  }),
  command(ShowProblems, async (ctx) => ({ surfaceId: await showProblems(ctx, whose(ctx)) }), {
    menu: [
      { menu: "view", group: "development", order: 2, icon: "alert" },
      // the status: the builds' problems a click away, at the page's foot
      { menu: STATUSBAR, icon: "alert", align: "end" },
    ],
  }),
];
