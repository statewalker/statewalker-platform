// The projects as a call's own caller sees them.

import { type CommandScope, type Ctx, type ProjectData, Projects } from "@statewalker/core.sdk";
import { notHeldToPart } from "@statewalker/core.sdk/access";
import { Workbench } from "@statewalker/system.workbench/api";

export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The project named (its name or its folder's URI), or by default the one the caller's user works
 * in, else the first they see; undefined when there is none, or they do not see it. An agent held to
 * a part of a project has no answer on it: its checks and its builds tell of the rest. */
export async function projectOf(ctx: Ctx, name?: string): Promise<ProjectData | undefined> {
  const { registry } = ctx.workspace;
  if (!registry.has(Projects.id)) return undefined;
  const all = notHeldToPart(
    ctx,
    await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {}),
  );
  const wanted = name?.replace(/\/+$/, "");
  if (wanted) return all.find((p) => p.uri === wanted) ?? all.find((p) => p.name === wanted);
  const inFront = registry.has(Workbench.id)
    ? ctx.workspace.require(Workbench).projectOf(whose(ctx))
    : undefined;
  return all.find((p) => p.uri === inFront) ?? all[0];
}
