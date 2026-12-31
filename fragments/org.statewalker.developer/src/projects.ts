// The projects as a call's own caller sees them.

import { type CommandScope, type Ctx, type ProjectData, Projects } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";

export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The project named (its name or its folder's URI), or by default the one the caller's user works
 * in, else the first they see; undefined when there is none, or they do not see it. */
export async function projectOf(ctx: Ctx, name?: string): Promise<ProjectData | undefined> {
  const { registry } = ctx.workspace;
  if (!registry.has(Projects.id)) return undefined;
  const all = await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {});
  const wanted = name?.replace(/\/+$/, "");
  if (wanted) return all.find((p) => p.uri === wanted) ?? all.find((p) => p.name === wanted);
  const inFront = registry.has(Workbench.id)
    ? ctx.workspace.require(Workbench).projectOf(whose(ctx))
    : undefined;
  return all.find((p) => p.uri === inFront) ?? all[0];
}
