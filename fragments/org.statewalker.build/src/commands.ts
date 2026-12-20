// The build fragment's commands (statewalker/statewalker-root#859): build a project now, read
// where its builds stand and their problems, clean them, and open the Problems view. A project is
// named by its name or its folder's URI, among those the caller sees; building and cleaning need
// write access to its folder (the output is written there), reading only that the caller sees it.

import { AuthError } from "@statewalker/core.app-runtime/access";
import {
  Access,
  type CommandScope,
  command,
  menu,
  type ProjectData,
  Projects,
} from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { STATUSBAR } from "@statewalker/system.workbench/api";
import { Build, BuildStatus, CleanBuild, ListProblems, outputFolder, ShowProblems } from "./api.js";
import { buildsOf } from "./builds.js";
import type { BuildLink } from "./server.js";
import { showProblems } from "./views.js";

/** The caller's user; none for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The projects the caller sees. */
export async function visibleProjects(scope: CommandScope): Promise<ProjectData[]> {
  const { workspace, caller } = scope;
  if (!workspace.registry.has(Projects.id)) return [];
  return workspace.require(Projects).list(caller ? { caller } : {});
}

/** The project a command names, by its name or URI, among those the caller sees (a 404 else). */
export async function projectNamed(scope: CommandScope, name: string): Promise<ProjectData> {
  const wanted = String(name ?? "").replace(/\/+$/, "");
  const found = (await visibleProjects(scope)).find((p) => p.name === wanted || p.uri === wanted);
  if (!found) throw new AuthError(404, `No project "${wanted}"`);
  // the runtime's own data: its manifest whole, its natures as the runtime detected them
  const all = await buildsOf(scope.workspace).projects();
  return all.find((p) => p.uri === found.uri) ?? found;
}

const assertWrite = (scope: CommandScope, uri: string) => {
  if (scope.caller) scope.workspace.require(Access).assert(uri, "write", { caller: scope.caller });
};

/** The caller may write the project's output folder and everything under it (a build rewrites
 * what it wrote there, Clean removes it): as moving a folder needs (system.files' ops). A refusal
 * names no entry: one hidden from the caller stays unnamed. */
async function assertOutput(scope: CommandScope, project: ProjectData) {
  if (!scope.caller) return;
  let folder: string;
  try {
    folder = outputFolder(project);
  } catch {
    return; // refused anyway: the build does not start, Clean has nothing of its own
  }
  assertWrite(scope, `${project.uri}/${folder}`);
  const access = scope.workspace.require(Access).of({ caller: scope.caller });
  const resource = scope.workspace.resource(project.uri);
  const files = resource.mount.require(ProjectFiles).files;
  const root = `/${[resource.path, folder].filter(Boolean).join("/")}`;
  if (!(await files.exists(root))) return;
  for await (const e of files.list(root, { recursive: true })) {
    const at = access(`${resource.mount.root}/${e.path.replace(/^\/+/, "")}`);
    if (at !== "write" && at !== "admin")
      throw new AuthError(403, "You may not write everything in the project's output folder");
  }
}

export const commands = (f: BuildLink) => [
  command(
    Build,
    async (scope, { project, builder, full }) => {
      const p = await projectNamed(scope, project);
      assertWrite(scope, p.uri);
      await assertOutput(scope, p);
      const b = buildsOf(scope.workspace, f);
      // a job of the caller's: theirs to follow and cancel in the Jobs views
      return { builds: await b.build(b.entriesOf([p], builder), full === true, scope.caller) };
    },
    "Build: Build a Project",
  ),
  command(
    BuildStatus,
    async (scope, { project }) => {
      const b = buildsOf(scope.workspace, f);
      b.activate();
      const projects = project
        ? [await projectNamed(scope, project)]
        : await visibleProjects(scope);
      const all = await b.projects();
      const own = projects.map((p) => all.find((a) => a.uri === p.uri) ?? p);
      // its counts as the caller reads the problems: one about a file hidden from them is not
      // counted (#373: a count alone would tell them that file exists)
      return {
        builds: (await b.load(b.entriesOf(own))).map((e) => {
          const seen = b.problemsFor([e], scope);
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
    },
    "Build: Status",
  ),
  command(
    ListProblems,
    async (scope, { project }) => {
      const b = buildsOf(scope.workspace, f);
      b.activate();
      const projects = project
        ? [await projectNamed(scope, project)]
        : await visibleProjects(scope);
      const all = await b.projects();
      const own = projects.map((p) => all.find((a) => a.uri === p.uri) ?? p);
      return { problems: b.problemsFor(await b.load(b.entriesOf(own)), scope) };
    },
    "Build: Problems",
  ),
  command(
    CleanBuild,
    async (scope, { project, builder }) => {
      const p = await projectNamed(scope, project);
      assertWrite(scope, p.uri);
      await assertOutput(scope, p);
      const b = buildsOf(scope.workspace, f);
      return { cleaned: await b.clean(b.entriesOf([p], builder)) };
    },
    "Build: Clean",
  ),
  command(
    ShowProblems,
    async (scope) => ({ surfaceId: await showProblems(scope, whose(scope)) }),
    "Problems",
  ),
];

export const menus = () => [
  menu(ShowProblems, { menu: "view", title: "Problems", group: "5", icon: "alert" }),
  // the status: the builds' problems a click away, at the page's foot
  menu(ShowProblems, { menu: STATUSBAR, title: "Problems", icon: "alert", align: "end" }),
];
