// The project a command or a view is about, with its Worker.

import { Access, type Ctx, type ProjectData, Projects } from "@statewalker/core.sdk";
import { notHeldToPart } from "@statewalker/core.sdk/access";
import { Workbench } from "@statewalker/system.workbench/api";
import { Workers } from "./api.js";
import { siteOf } from "./site.js";

/** The one `name` names of `all`, else the one at `at`, else the first with a Worker. */
export async function chosenOf(ctx: Ctx, all: ProjectData[], name?: string, at?: string) {
  const withSite = async (project: ProjectData | undefined) => {
    const site = project && (await siteOf(ctx.workspace, project));
    return (
      site && {
        project,
        site,
        worker: await ctx.workspace.requireFor(Workers, undefined).of(project.uri),
      }
    );
  };
  if (name !== undefined) {
    const wanted = name.replace(/\/+$/, "");
    return withSite(all.find((p) => p.uri === wanted) ?? all.find((p) => p.name === wanted));
  }
  const its = all.find((p) => p.uri === at);
  if (its) return withSite(its);
  for (const project of all) {
    const found = await withSite(project);
    if (found) return found;
  }
  return undefined;
}
export type Chosen = NonNullable<Awaited<ReturnType<typeof chosenOf>>>;

/** The projects there are, as the runtime reads them: `sees` leaves out the others. */
export async function projectsOf(ctx: Ctx, sees: (uri: string) => boolean): Promise<ProjectData[]> {
  if (!ctx.workspace.registry.has(Projects.id)) return [];
  const all = await ctx.workspace.requireFor(Projects, undefined).list();
  return all.filter(({ uri }) => sees(uri));
}

export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** The project a command is about: the one it names, else the one the caller works in, else the first
 * of theirs with a Worker. None of an agent held to a part of a project: its Worker is built from all
 * of it. */
export async function chosen(ctx: Ctx, name?: string) {
  const access = ctx.caller ? ctx.get(Access).of({ caller: ctx.caller }) : undefined;
  const all = notHeldToPart(ctx, await projectsOf(ctx, (uri) => access?.(uri) !== "hidden"));
  return chosenOf(ctx, all, name, ctx.get(Workbench).projectOf(whose(ctx)));
}

export const mayWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};
