// The data files that scripts make, for the application's other fragments
// (statewalker/statewalker-root#1228): read as whoever asks, and made anew for a person alone.

import { Access, type Ctx, Projects, pathIn, type Workspace } from "@statewalker/core.sdk";
import { type MadeDataApi, Scripts } from "./api.js";
import { hasScripts } from "./commands.js";
import { limitsNow } from "./following.js";
import { madeBy } from "./loaders.js";

/** Whether the caller is a person, not an agent of theirs nor the runtime's own work. */
const isPerson = ({ caller, runtime }: Ctx) =>
  !!caller && runtime.principal({ caller }).agent === undefined;

export const madeData = (workspace: Workspace): MadeDataApi => {
  const script: MadeDataApi["script"] = async (uri) => {
    // most files are none: no project is looked for
    if (!madeBy(uri)) return undefined;
    const project = await workspace.requireFor(Projects, undefined).of(uri);
    const file = project && hasScripts(project) ? pathIn(project.uri, uri) : undefined;
    const makes = file && madeBy(file);
    return project && file && makes ? { project: project.uri, file, makes } : undefined;
  };
  return {
    script,
    async read(ctx, uri) {
      const its = await script(uri);
      if (!its) return undefined;
      if (ctx.caller) {
        const access = ctx.get(Access).of({ caller: ctx.caller });
        if ([its.project, uri].some((at) => access(at) === "hidden")) return undefined;
      }
      const scripts = await ctx.get(Scripts).of(its.project);
      return scripts.made(its.file, isPerson(ctx) ? await limitsNow(workspace) : null);
    },
  };
};
