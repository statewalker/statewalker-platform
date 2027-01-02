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
  type ProjectManifest,
  Projects,
  pathIn,
  toBase64,
  Vault,
  Views,
} from "@statewalker/core.sdk";
import { AuthError, heldToPart } from "@statewalker/core.sdk/access";
import { Build } from "@statewalker/fragment.build/api";
import { ProjectFiles, ProjectManifests } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { agentMay, confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import { showAccess } from "./access-view.js";
import { asksAi } from "./ai.js";
import {
  BUILT_NATURE,
  ChangeData,
  type Connection,
  CopyData,
  DeleteBlob,
  EraseData,
  ID,
  ListData,
  ListRuns,
  ListScripts,
  ListSources,
  ListVariables,
  ListVersions,
  MAX_SOURCES,
  QueryData,
  ReadBlob,
  ReadGrant,
  ReadRun,
  RemoveSchedule,
  RemoveSource,
  RemoveVariable,
  ResumeRuns,
  RunFile,
  RunScript,
  type ScriptRunDetails,
  Scripts,
  type ScriptsState,
  SetDeploy,
  SetGrant,
  SetPage,
  SetSchedule,
  SetSource,
  SetVariable,
  ShowAccess,
  ShowData,
  ShowScripts,
  type SourceKind,
  StopRun,
  scriptsView,
  UseVersion,
} from "./api.js";
import { lookForCommit } from "./commits.js";
import { showData } from "./data-view.js";
import { followSchedules, limits } from "./following.js";
import { folderOf, type ScriptGrant } from "./grant.js";
import { madeBy } from "./loaders.js";
import { pageOf, withPage } from "./page.js";
import { offeredCommands, secretKey } from "./platform.js";
import { nextRun, withSchedule } from "./schedules.js";
import { deployOf } from "./scripts.js";
import { addressOf, listed, sourcesOf, withSource } from "./sources.js";
import { TEXTS } from "./texts.js";
import { showScripts } from "./views.js";

export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

const as = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});

/** Whether a project has scripts, its own or those of a release. */
export const hasScripts = ({ natures }: Pick<ProjectData, "natures">) =>
  natures.includes(ID) || natures.includes(BUILT_NATURE);

/** The projects the caller sees that have scripts. An agent held to a part of a project sees none
 * there: a script reads all of the project, and what it answered or kept may tell of the rest. */
export async function scriptProjects(ctx: Ctx): Promise<ProjectData[]> {
  if (!ctx.workspace.registry.has(Projects.id)) return [];
  const all = await ctx.get(Projects).list(as(ctx));
  const { agent } = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }) : {};
  return all.filter((project) => hasScripts(project) && !heldToPart(agent, project.uri));
}

/** The project a command is about: the one it names, else the one the caller works in, else the
 * first of theirs. */
export async function chosen(ctx: Ctx, name?: string): Promise<ProjectData | undefined> {
  const all = await scriptProjects(ctx);
  if (name !== undefined) {
    const wanted = name.replace(/\/+$/, "");
    return all.find((p) => p.uri === wanted) ?? all.find((p) => p.name === wanted);
  }
  const at = ctx.get(Workbench).projectOf(whose(ctx));
  return all.find((p) => p.uri === at) ?? all[0];
}

type Named =
  | typeof ListVariables
  | typeof SetVariable
  | typeof RemoveVariable
  | typeof ListSources
  | typeof SetSource
  | typeof RemoveSource
  | typeof ReadGrant
  | typeof SetGrant
  | typeof ResumeRuns
  | typeof ListScripts
  | typeof RunScript
  | typeof ListRuns
  | typeof ReadRun
  | typeof StopRun
  | typeof ListVersions
  | typeof UseVersion
  | typeof SetDeploy
  | typeof SetPage
  | typeof SetSchedule
  | typeof RemoveSchedule;

/** What a command works on: the project, its scripts, and which of its files the caller sees. */
export async function scriptsOf(ctx: Ctx, token: Named, name?: string) {
  const project = await chosen(ctx, name);
  if (!project) return fail(token, "not-found", { project: name ?? "" });
  const access = ctx.get(Access).of(as(ctx));
  const sees = ({ file }: { file: string }) => access(childUri(project.uri, file)) !== "hidden";
  return { project, scripts: await ctx.get(Scripts).of(project.uri), sees };
}

type OnData =
  | typeof ListData
  | typeof QueryData
  | typeof ChangeData
  | typeof ReadBlob
  | typeof DeleteBlob
  | typeof EraseData
  | typeof CopyData;

/** The data a command works on: whoever sees the project reads what its scripts keep. */
async function dataOf(ctx: Ctx, token: OnData, name?: string) {
  const project = await chosen(ctx, name);
  if (!project) return fail(token, "not-found", { project: name ?? "" });
  if (token.access === "write") mayWrite(ctx, project.uri);
  return { project, data: await ctx.get(Scripts).data(project.uri) };
}

const mayWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};

/** What the scripts are given and may do is for a person to change, never for an agent, whichever way
 * its call came; the grant, for an administrator. */
function asPerson(ctx: Ctx, level: "write" | "admin" = "write") {
  if (!ctx.caller) return;
  const who = ctx.runtime.principal({ caller: ctx.caller });
  if (who.agent !== undefined || (level === "admin" && who.level !== "admin"))
    throw new AuthError(403, "The variables and the grant of scripts are set by people");
}

/** Starts a script, as the caller, who may write its project. */
export async function start(ctx: Ctx, name: string | undefined, file: string, input: unknown) {
  const { project, scripts, sees } = await scriptsOf(ctx, RunScript, name);
  mayWrite(ctx, project.uri);
  if (!sees({ file })) return fail(RunScript, "no-script", { file });
  const json = input === undefined ? undefined : JSON.stringify(input);
  const started = await scripts.start(file, json, await limits(ctx));
  if (!isFailed(started)) return { project, scripts, run: started };
  const { code } = started["~failed"];
  if (code === "not-built" || code === "not-used")
    return fail(RunScript, code, { project: project.name });
  if (code === "no-script") return fail(RunScript, code, { file });
  if (code === "locked") return fail(RunScript, code, started["~failed"].data);
  return fail(RunScript, code, {});
}

/** How long a run waits for the build of its scripts: one that a restart cut may never
 * end (under `wrangler dev`), and holds no script back. */
const BUILT_WITHIN = 30_000;

/** Waits for the build of the scripts as their files are now, and tells whether it holds: a script just
 * written runs as it was written. Where a version is put in use by hand, or the application has no
 * builders (a deployment on its own), the one that is there runs. */
async function builtNow(ctx: Ctx, { uri, manifest }: ProjectData): Promise<boolean> {
  if (deployOf(manifest) === "hand" || !ctx.workspace.registry.command(Build.id)) return true;
  const waited = new AbortController();
  const late = new Promise<undefined>((r) => {
    const timer = setTimeout(r, BUILT_WITHIN);
    waited.signal.addEventListener("abort", () => clearTimeout(timer));
  });
  const built = ctx.command(Build)({ project: uri, builder: ID });
  built.catch(() => {}); // it may fail after nobody waits for it
  try {
    const done = await Promise.race([built, late]);
    return !!done && done.builds.every((b) => b.errors === 0 && !b.error);
  } finally {
    waited.abort();
  }
}

/** Starts a script that nobody waits for: the call that waits keeps its instance awake. */
export async function startAlone(...[ctx, ...which]: Parameters<typeof start>) {
  const started = await start(ctx, ...which);
  started.scripts.wait(started.run.id).catch(() => {});
  return started;
}

/** Runs a script as its files are now, and waits for its start alone; `error` says that the files do
 * not build, and that the last version that did was run. */
export async function runNow(ctx: Ctx, name: string | undefined, file: string, input?: unknown) {
  const { project } = await scriptsOf(ctx, RunScript, name);
  mayWrite(ctx, project.uri);
  const built = await builtNow(ctx, project);
  const { run } = await startAlone(ctx, project.uri, file, input);
  return { project, run, error: built ? "" : await ctx.t("run.outdated", TEXTS["run.outdated"]) };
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

/** The file in front of the caller, else the script their Scripts view shows, and the project with
 * scripts that holds it. */
async function inFront(ctx: Ctx, uri?: string) {
  let at = uri;
  if (at === undefined) {
    const { active } = ctx.get(Workbench);
    const params = active && (await ctx.get(Views).get(active))?.params;
    at = (params as { uri?: string } | undefined)?.uri;
    // the panels in front, not a file: the script they were at
    if (!at) {
      const data = (await ctx.get(Views).get(scriptsView(whose(ctx))))?.data;
      if (data?.project && data.file) at = childUri(String(data.project), String(data.file));
    }
  }
  if (!at) return undefined;
  const project = (await scriptProjects(ctx)).find((p) => at.startsWith(`${p.uri}/`));
  const file = project && pathIn(project.uri, at);
  return project && file ? { project, file } : undefined;
}

/** Changes the project's manifest as the caller. */
const changeManifest = (
  ctx: Ctx,
  uri: string,
  change: (manifest: ProjectManifest) => ProjectManifest,
) => ctx.get(ProjectManifests).update(uri, change, ctx.caller ? { caller: ctx.caller } : {});

/** The script that answers the requests of the project at `uri`. */
const pageIn = async (ctx: Ctx, uri: string) =>
  pageOf((await ctx.workspace.requireFor(Projects, undefined).of(uri))?.manifest);

/** What a person gave of a source, as it is kept; throws for what can't be one. */
function connectionOf(
  workspace: Ctx["workspace"],
  given: {
    kind: SourceKind;
    address?: string;
    protocol?: "libsql" | "d1" | "postgres";
    header?: string;
    writes?: boolean;
  },
  key: boolean,
): Connection {
  const { kind, address = "", protocol = "libsql", header, writes = false } = given;
  if (kind === "folder") {
    const uri = address.trim().replace(/\/+$/, "");
    if (!uri.startsWith("resource://")) throw new Error("A folder's address is resource://…");
    try {
      workspace.resource(uri).mount.require(ProjectFiles);
    } catch {
      throw new Error(`No storage is mounted at "${uri}"`);
    }
    return { kind, uri, writes };
  }
  if (kind === "service")
    return { kind, url: addressOf(address, key), ...(header && { header }), writes, key };
  // its connection string has the address
  if (protocol === "postgres" && !key) throw new Error("Postgres needs its connection string");
  const url = protocol === "postgres" ? {} : { url: addressOf(address, key) };
  return { kind, protocol, ...url, key };
}

/** What `SetSource` takes to connect `to` again. */
function givenOf(to: Connection) {
  if (to.kind === "folder") return { kind: to.kind, address: to.uri, writes: to.writes };
  const address = to.url ?? "";
  if (to.kind === "database") return { kind: to.kind, address, protocol: to.protocol };
  return { kind: to.kind, address, writes: to.writes, ...(to.header && { header: to.header }) };
}

/** The data file that a script makes, as a list shows it. */
const makesOf = (file: string, made: ScriptsState["made"][string] = { failed: false }) => {
  const path = madeBy(file);
  const { moved: _, ...told } = made;
  return path ? { makes: { path, ...told } } : {};
};

export const commands = (): Contribution[] => [
  command(ListScripts, async (ctx, { project: name }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, ListScripts, name);
    // a manifest changed while the runtime did not hear it
    await followSchedules(ctx, project.uri);
    const { host, version, built, files, last, made, schedules } = await scripts.state();
    const page = await pageIn(ctx, project.uri);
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
          ...makesOf(file, made[file]),
        })),
      schedules: schedules.filter(sees),
      ...(page && sees({ file: page }) && { page }),
    };
  }),
  command(RunScript, async (ctx, { project: name, file, input }) => {
    const { project, sees } = await scriptsOf(ctx, RunScript, name);
    mayWrite(ctx, project.uri);
    if (!sees({ file })) return fail(RunScript, "no-script", { file });
    const outdated = !(await builtNow(ctx, project));
    const { scripts, run } = await start(ctx, project.uri, file, input);
    return { ...((await scripts.wait(run.id)) ?? run), ...(outdated && { outdated }) };
  }),
  command(
    RunFile,
    async (ctx, { uri }) => {
      const at = await inFront(ctx, uri);
      if (!at)
        return uri ? fail(RunFile, "no-script", { file: uri }) : fail(RunFile, "no-file", {});
      const { project, run, error } = await runNow(ctx, at.project.uri, at.file);
      const shown = { project, file: at.file, run: run.id };
      return { surfaceId: await showScripts(ctx, whose(ctx), shown, error) };
    },
    {
      menu: [{ menu: "run", title: "Run Script", group: "start", key: "Ctrl+Alt+R", icon: "play" }],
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
  command(ListVersions, async (ctx, { project: name }) => {
    const { project, scripts } = await scriptsOf(ctx, ListVersions, name);
    const versions = await scripts.versions();
    // a commit made while the runtime did not hear it
    if (versions[0] && !versions[0].commit) lookForCommit(ctx, project.uri);
    const own = await ctx.workspace.requireFor(Projects, undefined).of(project.uri);
    return { deploy: deployOf(own?.manifest), versions };
  }),
  command(UseVersion, async (ctx, { project: name, version }) => {
    const { project, scripts } = await scriptsOf(ctx, UseVersion, name);
    mayWrite(ctx, project.uri);
    const used = await scripts.use(version);
    return isFailed(used) ? fail(UseVersion, "no-version", used["~failed"].data) : used;
  }),
  command(SetDeploy, async (ctx, { project: name, deploy }) => {
    const { project, scripts } = await scriptsOf(ctx, SetDeploy, name);
    mayWrite(ctx, project.uri);
    const refused = await changeManifest(ctx, project.uri, (manifest) => ({
      ...manifest,
      scripts: { ...(manifest.scripts as object | undefined), deploy },
    }));
    if (refused === "not-a-project") return fail(SetDeploy, "not-found", { project: project.name });
    if (refused) return fail(SetDeploy, refused, {});
    if (deploy === "save" && (await scripts.versions()).length) await scripts.use();
    return { deploy };
  }),
  command(SetSchedule, async (ctx, { project: name, file, every, timeZone, on = true }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, SetSchedule, name);
    mayWrite(ctx, project.uri);
    const { files, schedules } = await scripts.state();
    if (!sees({ file }) || (on && !files.includes(file)))
      return fail(SetSchedule, "no-script", { file });
    const had = schedules.find((s) => s.file === file);
    if (every === undefined && !had) return fail(SetSchedule, "no-schedule", { file });
    const zone = timeZone ?? (every === undefined ? had?.timeZone : undefined);
    const trigger = { file, every: every ?? had?.every ?? "", ...(zone && { timeZone: zone }) };
    if (on)
      try {
        nextRun(trigger, Date.now());
      } catch (e) {
        return fail(SetSchedule, "bad-schedule", { reason: (e as Error).message });
      }
    if (every !== undefined || timeZone !== undefined) {
      const refused = await changeManifest(ctx, project.uri, (m) => withSchedule(m, file, trigger));
      if (refused === "not-a-project")
        return fail(SetSchedule, "not-found", { project: project.name });
      if (refused) return fail(SetSchedule, refused, {});
    }
    await followSchedules(ctx, project.uri);
    const turned = await scripts.turn(file, on);
    return isFailed(turned) ? fail(SetSchedule, "no-schedule", { file }) : turned;
  }),
  command(RemoveSchedule, async (ctx, { project: name, file, confirm = true }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, RemoveSchedule, name);
    mayWrite(ctx, project.uri);
    const { schedules } = await scripts.state();
    if (!sees({ file }) || !schedules.some((s) => s.file === file))
      return fail(RemoveSchedule, "no-schedule", { file });
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("schedule.remove.title", TEXTS["schedule.remove.title"], { file }),
        message: await ctx.t("schedule.remove.message", TEXTS["schedule.remove.message"]),
        undo: true,
        yes: await ctx.t("schedule.remove.yes", TEXTS["schedule.remove.yes"]),
      }))
    )
      return { cancelled: true as const };
    const refused = await changeManifest(ctx, project.uri, (m) => withSchedule(m, file, undefined));
    if (refused === "not-a-project")
      return fail(RemoveSchedule, "not-found", { project: project.name });
    if (refused) return fail(RemoveSchedule, refused, {});
    await followSchedules(ctx, project.uri);
    const had = schedules.find((s) => s.file === file);
    if (had)
      await offerUndo(
        ctx,
        await ctx.t("schedule.removed", TEXTS["schedule.removed"], { file }),
        SetSchedule,
        {
          project: project.uri,
          file,
          every: had.every,
          ...(had.timeZone && { timeZone: had.timeZone }),
          on: had.on,
        },
      );
    return {};
  }),
  command(SetPage, async (ctx, { project: name, file, on = true }) => {
    const { project, scripts, sees } = await scriptsOf(ctx, SetPage, name);
    mayWrite(ctx, project.uri);
    const { files } = await scripts.state();
    if (!sees({ file }) || (on && !files.includes(file)))
      return fail(SetPage, "no-script", { file });
    const page = await pageIn(ctx, project.uri);
    if (on === (page === file)) return page && sees({ file: page }) ? { page } : {};
    const refused = await changeManifest(ctx, project.uri, (m) =>
      withPage(m, on ? file : undefined),
    );
    if (refused === "not-a-project") return fail(SetPage, "not-found", { project: project.name });
    if (refused) return fail(SetPage, refused, {});
    return on ? { page: file } : {};
  }),
  command(
    ShowScripts,
    async (ctx, { project: name, file }) => {
      const project = await chosen(ctx, name);
      return { surfaceId: await showScripts(ctx, whose(ctx), { project, file }) };
    },
    { menu: [{ menu: "view", order: 3, icon: "square-terminal" }] },
  ),
  command(ListVariables, async (ctx, { project }) => {
    const { scripts } = await scriptsOf(ctx, ListVariables, project);
    return { variables: await scripts.variables() };
  }),
  command(SetVariable, async (ctx, { project: name, ...given }) => {
    const { project, scripts } = await scriptsOf(ctx, SetVariable, name);
    asPerson(ctx);
    mayWrite(ctx, project.uri);
    const had = (await scripts.variables()).find((v) => v.name === given.name);
    const secret = given.secret ?? had?.secret ?? false;
    const key = await secretKey(ctx, project.uri, given.name);
    // the vault refuses anyone but the owner
    if (secret)
      try {
        await ctx.get(Vault).put(key, given.value, as(ctx));
      } catch (e) {
        if (e instanceof AuthError) throw e;
        return fail(SetVariable, "still-locked", { reason: String((e as Error)?.message ?? e) });
      }
    else if (had?.secret) await ctx.get(Vault).remove(key, as(ctx));
    const its = { name: given.name, secret, ...(!secret && { value: given.value }) };
    return (await scripts.setVariable(its)) ? its : fail(SetVariable, "too-many", {});
  }),
  command(RemoveVariable, async (ctx, { project: name, name: variable, confirm = true }) => {
    const { project, scripts } = await scriptsOf(ctx, RemoveVariable, name);
    asPerson(ctx);
    mayWrite(ctx, project.uri);
    const had = (await scripts.variables()).find((v) => v.name === variable);
    if (!had) return fail(RemoveVariable, "no-variable", { name: variable });
    const its = { name: variable };
    if (
      confirm &&
      !(await confirmed(
        ctx,
        had.secret
          ? {
              title: await ctx.t("variable.forget.title", TEXTS["variable.forget.title"], its),
              message: await ctx.t("variable.forget.message", TEXTS["variable.forget.message"]),
              yes: await ctx.t("variable.forget.yes", TEXTS["variable.forget.yes"]),
            }
          : {
              title: await ctx.t("variable.remove.title", TEXTS["variable.remove.title"], its),
              undo: true,
              yes: await ctx.t("variable.remove.yes", TEXTS["variable.remove.yes"]),
            },
      ))
    )
      return {};
    if (had.secret) {
      await ctx.get(Vault).remove(await secretKey(ctx, project.uri, variable), as(ctx));
    }
    await scripts.removeVariable(variable);
    if (had.value !== undefined)
      await offerUndo(
        ctx,
        await ctx.t("variable.removed", TEXTS["variable.removed"], { name: variable }),
        SetVariable,
        { project: project.uri, name: variable, value: had.value, secret: false },
      );
    return {};
  }),
  command(ListSources, async (ctx, { project: name }) => {
    const { project, scripts } = await scriptsOf(ctx, ListSources, name);
    const own = await ctx.workspace.requireFor(Projects, undefined).of(project.uri);
    const all = listed(sourcesOf(own?.manifest), await scripts.sources());
    const who = ctx.caller && ctx.runtime.principal({ caller: ctx.caller });
    if (!who || (who.level === "admin" && who.agent === undefined)) return { sources: all };
    // where a source is may tell more than its name does
    return { sources: all.map(({ to: _, ...source }) => source) };
  }),
  command(SetSource, async (ctx, { project: at, name, ...given }) => {
    const { project, scripts } = await scriptsOf(ctx, SetSource, at);
    asPerson(ctx, "admin");
    const all = await scripts.sources();
    const had = all[name];
    // before its key is kept
    if (!had && Object.keys(all).length >= MAX_SOURCES) return fail(SetSource, "many-sources", {});
    const kept = !!had && had.kind === given.kind && "key" in had && had.key;
    const hasKey = given.key === undefined ? kept : given.key !== "";
    const named = sourcesOf(
      (await ctx.workspace.requireFor(Projects, undefined).of(project.uri))?.manifest,
    );
    // a release's manifest is as it was deployed
    if (project.natures.includes(BUILT_NATURE) && named[name] !== given.kind)
      return fail(SetSource, "bad-source", {
        reason: "A deployed project has the data sources that its manifest names",
      });
    let to: Connection;
    try {
      to = connectionOf(ctx.workspace, given, hasKey);
      // a key is for the address it was given with
      const urls = [had, to].map((it) => (it && "url" in it ? it.url : ""));
      if (kept && given.key === undefined && urls[0] !== urls[1])
        throw new Error("Another address takes its key anew");
    } catch (e) {
      return fail(SetSource, "bad-source", { reason: (e as Error).message });
    }
    const vaultKey = await secretKey(ctx, project.uri, name);
    if (given.key)
      try {
        // no run may find the new key with the old address
        if (had) await scripts.setSource(name, undefined);
        await ctx.get(Vault).put(vaultKey, given.key, as(ctx));
      } catch (e) {
        if (had) await scripts.setSource(name, had);
        if (e instanceof AuthError) throw e;
        return fail(SetSource, "still-locked", { reason: String((e as Error)?.message ?? e) });
      }
    else if (had && "key" in had && had.key && !hasKey)
      await ctx.get(Vault).remove(vaultKey, as(ctx));
    if (!(await scripts.setSource(name, to))) return fail(SetSource, "many-sources", {});
    const refused =
      named[name] !== to.kind &&
      (await changeManifest(ctx, project.uri, (m) => withSource(m, name, to.kind)));
    if (refused === "not-a-project") return fail(SetSource, "not-found", { project: project.name });
    if (refused) return fail(SetSource, refused, {});
    return { name, kind: to.kind, connected: true, to };
  }),
  command(RemoveSource, async (ctx, { project: at, name, confirm = true }) => {
    const { project, scripts } = await scriptsOf(ctx, RemoveSource, at);
    asPerson(ctx, "admin");
    const had = (await scripts.sources())[name];
    const own = await ctx.workspace.requireFor(Projects, undefined).of(project.uri);
    const named = Object.hasOwn(sourcesOf(own?.manifest), name);
    if (!had && !named) return fail(RemoveSource, "no-source", { name });
    const keyed = !!had && "key" in had && had.key;
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("source.forget.title", TEXTS["source.forget.title"], { name }),
        // connected without a key: it comes back whole
        ...(had && !keyed
          ? { undo: true }
          : {
              message: keyed
                ? await ctx.t("source.forget.key", TEXTS["source.forget.key"])
                : await ctx.t("source.forget.name", TEXTS["source.forget.name"]),
            }),
        yes: await ctx.t("source.forget.yes", TEXTS["source.forget.yes"]),
      }))
    )
      return {};
    if (keyed) await ctx.get(Vault).remove(await secretKey(ctx, project.uri, name), as(ctx));
    await scripts.setSource(name, undefined);
    const refused =
      named &&
      !project.natures.includes(BUILT_NATURE) &&
      (await changeManifest(ctx, project.uri, (m) => withSource(m, name, undefined)));
    if (refused === "not-a-project")
      return fail(RemoveSource, "not-found", { project: project.name });
    if (refused) return fail(RemoveSource, refused, {});
    if (had && !keyed)
      await offerUndo(
        ctx,
        await ctx.t("source.removed", TEXTS["source.removed"], { name }),
        SetSource,
        { project: project.uri, name, ...givenOf(had) },
      );
    return {};
  }),
  command(ReadGrant, async (ctx, { project }) => {
    const { scripts, project: its } = await scriptsOf(ctx, ReadGrant, project);
    const own = await ctx.workspace.requireFor(Projects, undefined).of(its.uri);
    const { month, tokens } = await scripts.aiUsed();
    return {
      grant: await scripts.grant(),
      offered: offeredCommands(ctx.workspace),
      ai: { asked: asksAi(own?.manifest), month, used: tokens },
    };
  }),
  command(SetGrant, async (ctx, { project: name, folder, commands = [], ai }) => {
    const { scripts } = await scriptsOf(ctx, SetGrant, name);
    asPerson(ctx, "admin");
    const offered = offeredCommands(ctx.workspace);
    const other = commands.find((id) => !offered.some((c) => c.id === id));
    if (other !== undefined) return fail(SetGrant, "not-offered", { command: other });
    let grant: ScriptGrant = { commands: [...new Set(commands)], ...(ai && { ai }) };
    try {
      if (folder !== undefined) grant = { ...grant, folder: folderOf(folder) };
    } catch (e) {
      return fail(SetGrant, "bad-folder", { reason: (e as Error).message });
    }
    await scripts.setGrant(grant);
    return { grant };
  }),
  command(ResumeRuns, async (ctx, { project: name }) => {
    const { project, scripts } = await scriptsOf(ctx, ResumeRuns, name);
    mayWrite(ctx, project.uri);
    const { runs, locked } = await scripts.resume();
    return locked === undefined ? { runs } : fail(ResumeRuns, "still-locked", { reason: locked });
  }),
  command(
    ShowAccess,
    async (ctx, { project: name }) => {
      const project = await chosen(ctx, name);
      return { surfaceId: await showAccess(ctx, whose(ctx), project?.uri) };
    },
    { menu: [{ menu: "view", order: 5, icon: "lock" }] },
  ),
  command(ListData, async (ctx, { project }) => {
    const { data } = await dataOf(ctx, ListData, project);
    return { tables: await data.tables(), blobs: await data.blobs() };
  }),
  command(QueryData, async (ctx, { project, sql, values }) => {
    const { data } = await dataOf(ctx, QueryData, project);
    const rows = await data.query(sql, values ?? [], false);
    if (!isFailed(rows)) return rows;
    const refused = rows["~failed"];
    return refused.code === "writes"
      ? fail(QueryData, refused.code, {})
      : fail(QueryData, refused.code, refused.data);
  }),
  command(ChangeData, async (ctx, { project, sql, values }) => {
    const { data } = await dataOf(ctx, ChangeData, project);
    // a word in a text asks too: once too often is better than once too few
    if (/\b(delete|update|drop|alter|replace)\b/i.test(sql))
      await agentMay(ctx, async () => ({
        title: await ctx.t("change.title", TEXTS["change.title"]),
        message: `${await ctx.t("change.message", TEXTS["change.message"])}\n\n${sql}`,
        yes: await ctx.t("change.ok", TEXTS["change.ok"]),
      }));
    const rows = await data.query(sql, values ?? [], true);
    if (!isFailed(rows)) return rows;
    const refused = rows["~failed"];
    return fail(ChangeData, "bad-sql", refused.code === "writes" ? { reason: "" } : refused.data);
  }),
  command(ReadBlob, async (ctx, { project, key }) => {
    const { data } = await dataOf(ctx, ReadBlob, project);
    const bytes = await data.getBlob(key);
    if (!bytes) return fail(ReadBlob, "no-blob", { key });
    return { name: key.split("/").at(-1) || key, base64: toBase64(bytes) };
  }),
  command(DeleteBlob, async (ctx, { project, key }) => {
    const { data } = await dataOf(ctx, DeleteBlob, project);
    await agentMay(ctx, async () => ({
      title: await ctx.t("delete.title", TEXTS["delete.title"], { name: key }),
      message: await ctx.t("delete.message", TEXTS["delete.message"]),
      yes: await ctx.t("delete.ok", TEXTS["delete.ok"]),
    }));
    if (!(await data.deleteBlob(key))) return fail(DeleteBlob, "no-blob", { key });
    return {};
  }),
  command(EraseData, async (ctx, { project: name }) => {
    const { project } = await dataOf(ctx, EraseData, name);
    await ctx.get(Scripts).erase(project.uri);
    return {};
  }),
  command(CopyData, async (ctx, { project: name, from }) => {
    const source = await chosen(ctx, from);
    if (!source) return fail(CopyData, "not-found", { project: from });
    const { project, data } = await dataOf(ctx, CopyData, name);
    const kept = async () => ({ tables: await data.tables(), blobs: await data.blobs() });
    const now = await kept();
    if (now.tables.length || now.blobs.length) return fail(CopyData, "has-data", {});
    await ctx.get(Scripts).copy(source.uri, project.uri);
    return kept();
  }),
  command(
    ShowData,
    async (ctx, { project: name }) => {
      const project = await chosen(ctx, name);
      return { surfaceId: await showData(ctx, whose(ctx), project?.uri) };
    },
    { menu: [{ menu: "view", order: 4, icon: "database" }] },
  ),
];
