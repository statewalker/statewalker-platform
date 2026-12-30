// The scripts fragment's commands (statewalker/statewalker-root#1147). A project is named by its
// name or its folder's URI among those the caller sees; running and stopping need write access to
// its folder. A script whose file is hidden from the caller, and its runs, are left out.

import {
  Access,
  type Contribution,
  type Ctx,
  childUri,
  command,
  fail,
  isFailed,
  type ProjectData,
  Projects,
  pathIn,
  Views,
} from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  DEFAULT_SECONDS,
  ID,
  ListRuns,
  ListScripts,
  ReadRun,
  RunFile,
  RunScript,
  type ScriptRunDetails,
  Scripts,
  ShowScripts,
  StopRun,
} from "./api.js";
import { showScripts } from "./views.js";

const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

const as = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});

/** The projects the caller sees that have scripts. */
export async function scriptProjects(ctx: Ctx): Promise<ProjectData[]> {
  if (!ctx.workspace.registry.has(Projects.id)) return [];
  const all = await ctx.get(Projects).list(as(ctx));
  return all.filter((p) => p.natures.includes(ID));
}

/** The project a command is about: the one it names, else the one the caller works in, else the
 * first of theirs. */
export async function chosen(ctx: Ctx, name?: string): Promise<ProjectData | undefined> {
  const all = await scriptProjects(ctx);
  if (name !== undefined) {
    const wanted = name.replace(/\/+$/, "");
    return all.find((p) => p.uri === wanted) ?? all.find((p) => p.name === wanted);
  }
  const { registry } = ctx.workspace;
  const at = registry.has(Workbench.id)
    ? ctx.workspace.require(Workbench).projectOf(whose(ctx))
    : undefined;
  return all.find((p) => p.uri === at) ?? all[0];
}

type Named =
  | typeof ListScripts
  | typeof RunScript
  | typeof ListRuns
  | typeof ReadRun
  | typeof StopRun;

/** What a command works on: the project, its scripts, and which of its files the caller sees. */
export async function scriptsOf(ctx: Ctx, token: Named, name?: string) {
  const project = await chosen(ctx, name);
  if (!project) return fail(token, "not-found", { project: name ?? "" });
  const access = ctx.get(Access).of(as(ctx));
  const sees = ({ file }: { file: string }) => access(childUri(project.uri, file)) !== "hidden";
  return { project, scripts: await ctx.get(Scripts).of(project.uri), sees };
}

const mayWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};

/** How long a run may take, as the setting says. */
async function seconds(ctx: Ctx): Promise<number> {
  const set = Number(await ctx.setting("seconds"));
  return set > 0 ? set : DEFAULT_SECONDS;
}

/** Starts a script, as the caller, who may write its project. */
export async function start(ctx: Ctx, name: string | undefined, file: string, input: unknown) {
  const { project, scripts, sees } = await scriptsOf(ctx, RunScript, name);
  mayWrite(ctx, project.uri);
  if (!sees({ file })) return fail(RunScript, "no-script", { file });
  const json = input === undefined ? undefined : JSON.stringify(input);
  const started = await scripts.start(file, json, await seconds(ctx));
  if (!isFailed(started)) return { project, scripts, run: started };
  const { code } = started["~failed"];
  if (code === "not-built") return fail(RunScript, code, { project: project.name });
  if (code === "no-script") return fail(RunScript, code, { file });
  return fail(RunScript, code, {});
}

/** Starts a script that nobody waits for: the call that waits keeps its instance awake. */
export async function startAlone(...[ctx, ...which]: Parameters<typeof start>) {
  const started = await start(ctx, ...which);
  started.scripts.wait(started.run.id).catch(() => {});
  return started;
}

/** A run, for a caller who sees its script. */
async function seen(
  token: typeof ReadRun | typeof StopRun,
  run: string,
  sees: (run: { file: string }) => boolean,
  read: Promise<ScriptRunDetails | null>,
): Promise<ScriptRunDetails> {
  const found = await read;
  return found && sees(found) ? found : fail(token, "no-run", { run });
}

/** The file in front of the caller, and the project with scripts that holds it. */
async function inFront(ctx: Ctx, uri?: string) {
  let at = uri;
  if (at === undefined && ctx.workspace.registry.has(Workbench.id)) {
    const { active } = ctx.workspace.require(Workbench);
    const params = active && (await ctx.get(Views).get(active))?.params;
    at = (params as { uri?: string } | undefined)?.uri;
  }
  if (!at) return undefined;
  const project = (await scriptProjects(ctx)).find((p) => at.startsWith(`${p.uri}/`));
  const file = project && pathIn(project.uri, at);
  return project && file ? { project, file } : undefined;
}

export const commands = (): Contribution[] => [
  command(ListScripts, async (ctx, { project: name }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, ListScripts, name);
    const { host, version, built, files, last } = await scripts.state();
    return {
      project: project.uri,
      name: project.name,
      host,
      ...(version !== undefined && { version, built }),
      scripts: files
        .filter((file) => sees({ file }))
        .map((file) => ({
          file,
          uri: childUri(project.uri, file),
          ...(last[file] && { last: last[file] }),
        })),
    };
  }),
  command(RunScript, async (ctx, { project, file, input }) => {
    const { scripts, run } = await start(ctx, project, file, input);
    return (await scripts.wait(run.id)) ?? run;
  }),
  command(
    RunFile,
    async (ctx, { uri }) => {
      const at = await inFront(ctx, uri);
      if (!at) return fail(RunFile, "no-script", { file: uri ?? "" });
      const { project, file } = at;
      const { run } = await startAlone(ctx, project.uri, file, undefined);
      return { surfaceId: await showScripts(ctx, whose(ctx), { project, file, run: run.id }) };
    },
    {
      menu: [
        { menu: "run", title: "Run Script", group: "start", key: "Ctrl+Alt+R", icon: "play" },
      ],
    },
  ),
  command(ListRuns, async (ctx, { project, file, limit }) => {
    const { scripts, sees } = await scriptsOf(ctx, ListRuns, project);
    return { runs: (await scripts.runs(file, limit ?? 50)).filter(sees) };
  }),
  command(ReadRun, async (ctx, { project, run }) => {
    const { scripts, sees } = await scriptsOf(ctx, ReadRun, project);
    return seen(ReadRun, run, sees, scripts.run(run));
  }),
  command(StopRun, async (ctx, { project: name, run }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, StopRun, name);
    mayWrite(ctx, project.uri);
    await seen(StopRun, run, sees, scripts.run(run));
    return seen(StopRun, run, sees, scripts.stop(run));
  }),
  command(
    ShowScripts,
    async (ctx, { project: name, file }) => {
      const project = await chosen(ctx, name);
      return { surfaceId: await showScripts(ctx, whose(ctx), { project, file }) };
    },
    { menu: [{ menu: "view", group: "development", order: 3, icon: "square-terminal" }] },
  ),
];

