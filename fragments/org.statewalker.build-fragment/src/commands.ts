// What a person does with a fragment's builds: a stable version made of committed sources, and the
// development builds run in this workspace, once its owner agrees.

import { type Ctx, childUri, command, Fragments, fail, nameOf } from "@statewalker/core.sdk";
import { Build, type BuildInfo, NewProject } from "@statewalker/fragment.build/api";
import { GetStatus, ListRemotes } from "@statewalker/fragment.git/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import {
  BUILDS_FOLDER,
  type BuildsPlace,
  FragmentBuilds,
  ProposeFragment,
  ShowFragments,
} from "@statewalker/system.fragments/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { ID, NewFeature, Release, RunHere } from "./api.js";
import { FEATURE } from "./templates.js";

const no = (reason: string): never => {
  throw new Error(reason);
};

/** How a refusal names the project a command was about: the one given, else the one worked in. */
function calledOf(ctx: Ctx, given: string | undefined): string {
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  const about = given ?? ctx.get(Workbench).projectOf(user ?? "");
  return about ? `The project ${nameOf(about)}` : "This project";
}

/** Builds `project` now; throws when it is no fragment, or has errors. */
async function built(ctx: Ctx, project: string | undefined): Promise<BuildInfo> {
  const r = await ctx.command(Build).settle({ ...(project ? { project } : {}), builder: ID });
  if (!("value" in r)) return no(r.error.message);
  const [build] = r.value.builds;
  if (!build)
    return no(
      `${calledOf(ctx, project)} is no fragment: its hidden file .project/manifest.json has to say "builders": ["${ID}"]. "New Feature (Fragment)…" in the File menu makes a project that has it`,
    );
  if (build.state !== "ok")
    return no(build.error ?? `${build.name} was not built: the Problems view says why`);
  return build;
}

/** The project's repository of builds, as the caller may reach it. */
function buildsOf(ctx: Ctx, project: string): BuildsPlace {
  const { path, mount } = ctx.workspace.resource(project);
  const files = mount.require(ProjectFiles);
  return {
    uri: childUri(project, BUILDS_FOLDER),
    files: new CompositeFilesApi(
      ctx.caller ? files.as(ctx.caller) : files.files,
      `/${[path, BUILDS_FOLDER].filter(Boolean).join("/")}`,
    ),
  };
}

/** The commit that holds the sources of the project `uri` as they are now. */
async function sourcesOf(ctx: Ctx, uri: string, name: string): Promise<string> {
  const only = "only development builds can be made of it";
  if (!ctx.workspace.registry.command(GetStatus.id))
    return no(
      `This workspace has no git, and a stable version needs its sources committed: ${only}`,
    );
  const r = await ctx.command(GetStatus).settle({ project: uri });
  if (!("value" in r))
    return no(
      r.error.code === "not-a-repository"
        ? `${name} is no git repository, and a stable version needs its sources committed: ${only}`
        : r.error.message,
    );
  const { clean, head, entries } = r.value;
  if (!clean || !head) {
    const paths = entries.map((e) => e.path);
    return no(
      `Commit the sources first: ${paths.slice(0, 5).join(", ")}${paths.length > 5 ? ", …" : ""}`,
    );
  }
  return head;
}

/** The address of the sources: the project's remote, else its folder. */
async function addressOf(ctx: Ctx, uri: string): Promise<string> {
  const { remotes } = await ctx.command(ListRemotes)({ project: uri });
  const url = (remotes.find((r) => r.name === "origin") ?? remotes[0])?.url;
  if (!url || !/^https?:/.test(url)) return url ?? uri;
  const address = new URL(url);
  [address.username, address.password] = ["", ""]; // everyone who has the fragment reads it
  return address.href;
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const commands = [
  command(
    NewFeature,
    async (ctx) => {
      const r = await ctx.command(NewProject).settle({ template: FEATURE.id });
      if (!("value" in r)) return fail(NewFeature, "refused", { reason: r.error.message });
      return "project" in r.value ? { project: r.value.project } : {};
    },
    { menu: { menu: "file", group: "new", order: 4, icon: "package" } },
  ),
  command(
    Release,
    async (ctx, { project: given }) => {
      try {
        const { project, name } = await built(ctx, given);
        const source = await sourcesOf(ctx, project, name);
        // built once more, from what is committed: nothing runs again when nothing changed
        await built(ctx, project);
        if ((await sourcesOf(ctx, project, name)) !== source)
          return no("The sources changed while they were built: try again");
        const place = buildsOf(ctx, project);
        const by = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? ID) : ID;
        const from = { repository: await addressOf(ctx, project), commit: source };
        const release = await ctx.get(FragmentBuilds).release(place, from, by);
        return { ...release, source, repository: place.uri };
      } catch (e) {
        return fail(Release, "refused", { reason: reasonOf(e) });
      }
    },
    { menu: { menu: "run", title: "Make a Stable Version", group: "build", order: 5 } },
  ),
  command(
    RunHere,
    async (ctx, { project: given }) => {
      let build: BuildInfo;
      let id: string;
      try {
        const { installs } = ctx.get(Fragments);
        if (installs === "none") no("This host runs only the fragments it was built with");
        if (installs === "off") no("Installing is off on this server: its operator can turn it on");
        build = await built(ctx, given);
        const newest = await ctx.get(FragmentBuilds).newest(buildsOf(ctx, build.project));
        id = newest?.id ?? no("Nothing is built yet");
      } catch (e) {
        return fail(RunHere, "refused", { reason: reasonOf(e) });
      }
      const repository = childUri(build.project, BUILDS_FOLDER);
      await ctx.command(ProposeFragment)({
        id,
        build: repository,
        reason: await ctx.t("run.reason", "Built from the project {project}", {
          project: build.name,
        }),
      });
      // the view where the owner agrees, for the page to bring in front
      const { surfaceId } = await ctx.command(ShowFragments)({});
      return { id, repository, surfaceId };
    },
    { menu: { menu: "run", title: "Run in This Workspace", group: "build", order: 4 } },
  ),
];
