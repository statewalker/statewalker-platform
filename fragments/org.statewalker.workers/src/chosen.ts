// The project a command or a view is about, with its Worker.

import { type Ctx, type ProjectData, Projects } from "@statewalker/core.sdk";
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
