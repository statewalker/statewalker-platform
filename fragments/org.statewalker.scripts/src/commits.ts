// The git commit of a version (statewalker/statewalker-root#1149): a person saves, which builds a
// version, and commits later, which builds nothing. So when git wrote in a project's repository and
// nothing is left to commit, its last version, once its build is over, is that commit's.

import type { Ctx, Workspace } from "@statewalker/core.sdk";
import { Build } from "@statewalker/fragment.build/api";
import { GetStatus } from "@statewalker/fragment.git/api";
import { FileInfoChanged } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { scriptProjects } from "./commands.js";
import { Building } from "./scripts.js";

/** The commit whose files the project's folder holds, all of them and no others. */
async function headOf({ runtime }: Ctx, project: string): Promise<string | undefined> {
  // not a repository: no commit
  const status = await runtime.run(GetStatus, { project }).catch(() => undefined);
  return status?.clean ? status.head : undefined;
}

async function note(ctx: Ctx, project: string): Promise<void> {
  const building = ctx.workspace.requireFor(Building, undefined);
  const newest = async () => (await building.versions(project))[0];
  const version = await newest();
  if (!version || version.commit) return;
  const commit = await headOf(ctx, project);
  if (!commit) return;
  const { builds } = await ctx.runtime.run(Build, { project, builder: ID });
  if (!builds.length || builds.some((b) => b.state !== "ok")) return;
  const built = await newest();
  if (built && !built.commit && (await headOf(ctx, project)) === commit)
    await building.committed(project, built.id, commit);
}

/** By workspace: looks at a project's commit, one look at a time. */
const looks = new WeakMap<Workspace, (project: string) => void>();

/** Looks for the commit of the project's last version, in the background. */
export const lookForCommit = ({ workspace }: Ctx, project: string): void =>
  looks.get(workspace)?.(project);

/** Follows the commits of the projects with scripts, where the application has git. */
export function followCommits(scope: Ctx): () => void {
  const { workspace } = scope;
  if (!workspace.registry.command(GetStatus.id)) return () => {};
  /** Looks under way: `true` when something was heard since. */
  const under = new Map<string, boolean>();
  const look = async (project: string) => {
    if (under.has(project)) {
      under.set(project, true);
      return;
    }
    do {
      under.set(project, false);
      await note(scope, project).catch((e) => console.error(`${ID}: no commit of a version:`, e));
    } while (under.get(project));
    under.delete(project);
  };
  looks.set(workspace, (project) => void look(project));
  return workspace.onPublish((change, payload) => {
    if (change !== FileInfoChanged.id) return;
    const { uris } = payload as { uris: string[] };
    void scriptProjects(scope).then((projects) => {
      for (const { uri } of projects)
        if (uris.some((at) => uri === at || uri.startsWith(`${at.replace(/\/$/, "")}/`)))
          void look(uri);
    });
  });
}
