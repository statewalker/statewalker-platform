// The tests' commands: run a project's tests, read what they said, open the Tests view. Which
// projects a caller names and sees is the builds' answer (`Build`, `BuildStatus`); of their test
// files, only those the caller sees are told of.

import {
  Access,
  type CommandScope,
  type Ctx,
  childUri,
  command,
  fail,
  pathIn,
} from "@statewalker/core.sdk";
import { Build, type BuildInfo, BuildStatus } from "@statewalker/fragment.build/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import {
  ID,
  ListTests,
  type ProjectFileResult,
  RunTests,
  ShowTests,
  State,
  type TestReport,
} from "./api.js";
import { kept } from "./results.js";
import { showTests } from "./views.js";

/** The caller's user; none for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The builds of the tests of the projects the caller sees, or of `project`. */
export async function testBuilds(ctx: Ctx, project?: string): Promise<BuildInfo[]> {
  const { builds } = await ctx.runtime.run(BuildStatus, project ? { project } : {});
  return builds.filter((b) => b.builder === ID);
}

/** What the test files of `projects` said last, of those the caller sees and that are still
 * there. */
export async function resultsOf(ctx: Ctx, projects: string[]): Promise<ProjectFileResult[]> {
  const access = ctx.caller ? ctx.get(Access).of({ caller: ctx.caller }) : undefined;
  const { storage } = ctx.get(State);
  const all = await Promise.all(
    projects.map(async (project) => {
      const { mount } = ctx.workspace.resource(project);
      const { files } = mount.require(ProjectFiles);
      const own = await kept(storage, project);
      const there = await Promise.all(
        own.map(async (result): Promise<ProjectFileResult[]> => {
          const uri = childUri(project, result.path);
          if (access?.(uri) === "hidden") return [];
          if (!(await files.exists(`/${pathIn(mount.root, uri)}`))) return [];
          // a failure may be in another file, one that this caller does not see
          const tests = result.tests.map((t) => ({
            ...t,
            ...(t.failures
              ? {
                  failures: t.failures.filter(
                    (f) => !f.path || access?.(childUri(project, f.path)) !== "hidden",
                  ),
                }
              : {}),
          }));
          return [{ ...result, project, uri, tests }];
        }),
      );
      return there.flat();
    }),
  );
  return all.flat();
}

const reportOf = (
  builds: BuildInfo[],
  files: ProjectFileResult[],
  failed?: boolean,
): TestReport => {
  const count = (state: string) =>
    files.reduce((n, f) => n + f.tests.filter((t) => t.state === state).length, 0);
  return {
    files: failed ? files.filter((f) => f.state === "fail") : files,
    passed: count("pass"),
    failed: count("fail"),
    skipped: count("skip"),
    running: builds.some((b) => b.state === "queued" || b.state === "running"),
    ...(builds.some((b) => b.waits) ? { waits: true } : {}),
  };
};

/** `read`'s answer; a project the builds do not know is this command's own `not-found`. */
async function named<T>(
  token: typeof RunTests | typeof ListTests,
  project: string | undefined,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if ((e as { code?: string }).code !== "not-found") throw e;
    return fail(token, "not-found", { project: project ?? "" });
  }
}

export const commands = () => [
  command(
    RunTests,
    async (ctx, { project }) => {
      const { builds } = await named(RunTests, project, () =>
        ctx.runtime.run(Build, { ...(project ? { project } : {}), builder: ID, full: true }),
      );
      return reportOf(
        builds,
        await resultsOf(
          ctx,
          builds.map((b) => b.project),
        ),
      );
    },
    {
      menu: { menu: "run", title: "Run All Tests", group: "build", order: 4, icon: "list-checks" },
    },
  ),
  command(ListTests, async (ctx, { project, failed }) => {
    const builds = await named(ListTests, project, () => testBuilds(ctx, project));
    return reportOf(
      builds,
      await resultsOf(
        ctx,
        builds.map((b) => b.project),
      ),
      failed,
    );
  }),
  command(ShowTests, async (ctx) => ({ surfaceId: await showTests(ctx, whose(ctx)) }), {
    menu: { menu: "view", group: "development", order: 3, icon: "list-checks" },
  }),
];
