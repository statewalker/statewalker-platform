// The Scripts view (statewalker/statewalker-root#1143, point 23): a member's (`params.user`), its
// data read as that member through the commands, by the Show command and by each of its actions. Its
// `load`, the runtime's, sets the labels and moves `stale` on when something changed, on which its
// panel reads it again as the member (as the Problems view does).

import {
  type Contribution,
  type Ctx,
  changeWhen,
  type ProjectData,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { Build, BuildStatus, NewProject } from "@statewalker/fragment.build/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { ProjectChosen, Workbench } from "@statewalker/system.workbench/api";
import {
  ID,
  ListRuns,
  ListScripts,
  ListVersions,
  NOTES_TEMPLATE,
  ReadRun,
  RemoveSchedule,
  SCRIPTS_PANEL,
  SCRIPTS_TYPE,
  ScriptsChanged,
  SetDeploy,
  SetPage,
  SetSchedule,
  ShowAccess,
  ShowData,
  ShowScripts,
  StopRun,
  scriptsView,
  UseVersion,
} from "./api.js";
import { runNow, scriptProjects, whose } from "./commands.js";
import { TEXTS } from "./texts.js";

/** How often the scripts moved since the runtime woke, by workspace: the open views are read again
 * when it grew. */
const moves = new WeakMap<Workspace, number>();

/** Counts the changes the server part announces (`defineFragment`'s `start`). */
export const counting = (workspace: Workspace, on: (hear: () => void) => () => void) =>
  on(() => moves.set(workspace, (moves.get(workspace) ?? 0) + 1));

/** How often they moved so far. */
export const movesOf = (workspace: Workspace): number => moves.get(workspace) ?? 0;

/** What the view shows: a project, one of its scripts, one of that script's runs. */
interface Shown {
  /** What to say with it. */
  error?: string;
  project?: string;
  file?: string;
  run?: string;
}

/** Whose view it is. */
export const memberOf = ({ params }: { params?: unknown }): string =>
  String((params as { user?: string } | undefined)?.user ?? "");

/** The member of a view turned to another project. */
export const mineChosen = changeWhen(ProjectChosen, ({ user }, p) => user === (p.user ?? ""));

/** The project a view's member works in, which their view follows; "" when none is known. */
export const currentOf = (ctx: Ctx, user: string): string =>
  ctx.workspace.require(Workbench).projectOf(user) ?? "";

/** The project a view turns to for `input`: the one its member picked in it, which is from then on
 * the one they work in, the one they turned to elsewhere (`follow`), or the one it shows. */
export async function turned(
  ctx: Ctx,
  user: string,
  { project, follow }: Record<string, unknown>,
  shown: unknown,
): Promise<string | undefined> {
  const has = async (uri: string) => (await scriptProjects(ctx)).some((p) => p.uri === uri);
  const picked = word(project);
  if (picked && picked !== shown && (await has(picked)))
    ctx.workspace.require(Workbench).workOn(picked, user);
  if (picked || !follow) return picked ?? word(shown);
  const current = currentOf(ctx, user);
  // one without scripts: the view stays where it is
  return current && (await has(current)) ? current : word(shown);
}

export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)] as const),
    ),
  );
}

/** Whether the scripts of `project` wait for a build: "none" yet, one "running", "" when it ended. */
async function buildOf(ctx: Ctx, project: string): Promise<"none" | "running" | ""> {
  if (!ctx.workspace.registry.command(BuildStatus.id)) return "";
  const { builds } = await ctx.runtime.run(BuildStatus, { project }).catch(() => ({ builds: [] }));
  const state = builds.find((b) => b.builder === ID)?.state;
  return state === "idle" ? "none" : state === "queued" || state === "running" ? "running" : "";
}

/** The view's data on `shown`, read as the caller; what is gone gives way to the first there is. */
async function dataOf(ctx: Ctx, shown: Shown): Promise<Record<string, unknown>> {
  const run = ctx.runtime.run.bind(ctx.runtime);
  const projects = (await scriptProjects(ctx)).map(({ uri, name }) => ({ uri, name }));
  const project = (projects.find((p) => p.uri === shown.project) ?? projects[0])?.uri;
  const none = {
    ...{ projects, project: "", scripts: [], runs: [], file: "", run: null, host: "on" },
    ...{ versions: [], deploy: "save", schedules: [], page: "", opens: false, build: "" },
  };
  if (!project) return none;
  const { host, scripts, schedules, page = "" } = await run(ListScripts, { project });
  const { versions, deploy } = await run(ListVersions, { project });
  const file = (scripts.find((s) => s.file === shown.file) ?? scripts[0])?.file;
  // no script: there is none, or the project's build has yet to find them
  if (!file)
    return { ...none, project, host, versions, deploy, build: await buildOf(ctx, project) };
  const { runs } = await run(ListRuns, { project, file, limit: 20 });
  const id = (runs.find((r) => r.id === shown.run) ?? runs[0])?.id;
  return {
    projects,
    project,
    host,
    versions,
    deploy,
    schedules,
    page,
    // an application may have no preview
    opens: !!ctx.workspace.registry.command(ShowPreview.id),
    scripts,
    build: "",
    file,
    runs,
    run: id ? await run(ReadRun, { project, run: id }) : null,
  };
}

/** Opens (or brings back) the caller's Scripts view on what is given. */
export async function showScripts(
  ctx: Ctx,
  user: string,
  { project, file, run }: { project?: ProjectData; file?: string; run?: string },
  error = "",
): Promise<string> {
  const views = ctx.get(Views);
  const id = scriptsView(user);
  const surfaceId = await views.open({ id, type: SCRIPTS_TYPE, params: user ? { user } : {} });
  const shown = { project: project?.uri, file, run };
  await views.update(id, { ...(await dataOf(ctx, shown)), error, seen: currentOf(ctx, user) });
  return surfaceId;
}

export type ActionContext = Parameters<
  NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]
>[0];

export const word = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

/** What a person typed: JSON, else the text as it is; nothing for nothing. */
function typed(text: unknown): unknown {
  const given = String(text ?? "").trim();
  if (!given) return undefined;
  try {
    return JSON.parse(given);
  } catch {
    return given;
  }
}

export const views = (): Contribution[] => {
  /** Runs an action as the member, then reads the view again as them, on what the action answers; a
   * refusal shows as `error`. */
  const acting =
    (act: (ctx: Ctx, shown: Shown, input: Record<string, unknown>) => Promise<Shown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      const { data } = object;
      const given = (input ?? {}) as Record<string, unknown>;
      let shown: Shown = {
        project: await turned(ctx, memberOf(object), given, data.project),
        file: word(given.file) ?? word(data.file),
        run: word(given.run) ?? word((data.run as { id?: string } | null)?.id),
      };
      let error = "";
      try {
        shown = await act(ctx, shown, given);
        error = shown.error ?? "";
      } catch (e) {
        error = String((e as Error)?.message ?? e);
      }
      const seen = currentOf(ctx, memberOf(object));
      Object.assign(data, await dataOf(ctx, shown), { error, seen });
    };
  return [
    viewType({
      type: SCRIPTS_TYPE,
      title: "Scripts",
      icon: "square-terminal",
      on: [ScriptsChanged, mineChosen],
      data: [
        "title",
        "labels",
        "projects",
        "project",
        "host",
        "versions",
        "deploy",
        "schedules",
        "page",
        "opens",
        "scripts",
        "build",
        "file",
        "runs",
        "run",
        "error",
        "stale",
        "current",
        "seen",
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        object.data.labels = labels;
        object.data.title = labels["view.title"];
        object.data.stale = movesOf(ctx.workspace);
        object.data.current = currentOf(ctx, memberOf(object));
      },
      components: () => [{ id: "root", component: SCRIPTS_PANEL }],
      actions: {
        /** Reads the view again, on the project, the script or the run given, or (`follow`) the
         * project worked in now. */
        show: acting(async (_, shown) => shown),
        run: acting(async (ctx, shown, { input }) => {
          const file = shown.file ?? "";
          const { project, run, error } = await runNow(ctx, shown.project, file, typed(input));
          return { project: project.uri, file: run.file, run: run.id, error };
        }),
        /** Builds the project shown, whose scripts nobody has looked for yet. */
        build: acting(async (ctx, shown) => {
          await ctx.runtime.run(Build, { project: shown.project, builder: ID });
          return shown;
        }),
        stop: acting(async (ctx, shown) => {
          await ctx.runtime.run(StopRun, { project: shown.project, run: shown.run ?? "" });
          return shown;
        }),
        use: acting(async (ctx, shown, { version }) => {
          await ctx.runtime.run(UseVersion, { project: shown.project, version: String(version) });
          return shown;
        }),
        deploy: acting(async (ctx, shown, { deploy }) => {
          await ctx.runtime.run(SetDeploy, {
            project: shown.project,
            deploy: deploy === "hand" ? "hand" : "save",
          });
          return shown;
        }),
        /** Gives the script shown a schedule and turns it on, or turns the one it has on or off. */
        schedule: acting(async (ctx, shown, { every, timeZone, on }) => {
          await ctx.runtime.run(SetSchedule, {
            project: shown.project,
            file: shown.file ?? "",
            ...(typeof every === "string" && { every }),
            ...(typeof timeZone === "string" && { timeZone }),
            on: on !== false,
          });
          return shown;
        }),
        unschedule: acting(async (ctx, shown) => {
          await ctx.runtime.run(RemoveSchedule, {
            project: shown.project,
            file: shown.file ?? "",
          });
          return shown;
        }),
        /** Makes the script shown the project's page, or takes that away. */
        page: acting(async (ctx, shown, { on }) => {
          await ctx.runtime.run(SetPage, {
            project: shown.project,
            file: shown.file ?? "",
            on: on !== false,
          });
          return shown;
        }),
        /** Opens the project's page in the preview. */
        open: acting(async (ctx, shown) => {
          const { surfaceId } = await ctx.runtime.run(ShowPreview, { project: shown.project });
          ctx.get(Workbench).focus(surfaceId, { user: whose(ctx) });
          return shown;
        }),
        /** Opens the variables and the grant of the project shown. */
        access: acting(async (ctx, shown) => {
          const { surfaceId } = await ctx.runtime.run(ShowAccess, { project: shown.project });
          ctx.get(Workbench).focus(surfaceId, { user: whose(ctx) });
          return shown;
        }),
        /** Makes a project from the template, its name asked for. */
        create: acting(async (ctx, shown) => {
          const made = await ctx.runtime.run(NewProject, { template: NOTES_TEMPLATE });
          if (!("project" in made)) return shown;
          const now = { project: made.project, file: "main.ts" };
          // its file was opened, on a phone over this view: back here, where it is run
          const { surfaceId } = await ctx.runtime.run(ShowScripts, now);
          ctx.get(Workbench).focus(surfaceId, { user: whose(ctx) });
          return now;
        }),
        /** Opens the Data view of the project shown. */
        data: acting(async (ctx, shown) => {
          const { surfaceId } = await ctx.runtime.run(ShowData, { project: shown.project });
          ctx.get(Workbench).focus(surfaceId, { user: whose(ctx) });
          return shown;
        }),
      },
    }),
  ];
};
