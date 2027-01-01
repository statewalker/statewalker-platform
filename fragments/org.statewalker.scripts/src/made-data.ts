// The data files that scripts make, for the application's other fragments
// (statewalker/statewalker-root#1228): read as whoever asks, and made anew for a person alone.

import { Access, type Ctx, Projects, pathIn, type Workspace } from "@statewalker/core.sdk";
import { heldToPart } from "@statewalker/core.sdk/access";
import { type MadeFile, Scripts } from "./api.js";
import { hasScripts } from "./commands.js";
import { limitsNow } from "./following.js";
import { madeBy } from "./loaders.js";

export interface MadeDataApi {
  /** The script at `uri`, when its name says that it makes a data file, and that file's path in its
   * project. Whether the caller sees it is not asked. */
  script(uri: string): Promise<{ project: string; file: string; makes: string } | undefined>;
  /** Whether the caller of `ctx` may read what scripts of `project` make, as far as an agent of theirs
   * is held: one held to a part of the project may not, for a script reads all of it. */
  open(ctx: Ctx, project: string): boolean;
  /** The data that the script at `uri` makes, as the caller of `ctx` may read it; undefined for
   * another file, and for a caller who may not read the script and its project. For a person it is made
   * anew when it is old. An agent, and the runtime's own work, get what is there: no agent runs a
   * script unseen, and a script would wait for itself. `refused`: why there is none. */
  read(ctx: Ctx, uri: string): Promise<MadeFile | { refused: string } | undefined>;
}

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
  const open: MadeDataApi["open"] = ({ caller, runtime }, project) =>
    !caller || !heldToPart(runtime.principal({ caller }).agent, project);
  return {
    script,
    open,
    async read(ctx, uri) {
      const its = await script(uri);
      if (!its) return undefined;
      if (!open(ctx, its.project)) return undefined;
      if (ctx.caller) {
        const access = ctx.get(Access).of({ caller: ctx.caller });
        if ([its.project, uri].some((at) => access(at) === "hidden")) return undefined;
      }
      const scripts = await ctx.get(Scripts).of(its.project);
      return scripts.made(its.file, isPerson(ctx) ? await limitsNow(workspace) : null);
    },
  };
};
