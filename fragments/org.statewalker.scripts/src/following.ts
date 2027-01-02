// The runtime half of the schedules (statewalker/statewalker-root#1150). It tells a project's
// instance the schedules its manifest has, when the manifest changed and when one is due; waits for
// the runs they start, which keeps the instance awake; and tells who turned one on that it fails.

import {
  type ChangeToken,
  type Ctx,
  childUri,
  isChangeEvent,
  Members,
  Projects,
  plainUri,
  Views,
  type VisitAnswer,
  type VisitRequest,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProblemsChanged } from "@statewalker/fragment.build/api";
import { PageChanged } from "@statewalker/fragment.preview/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { type Folders, think } from "./ai.js";
import {
  DEFAULT_LIMITS,
  ID,
  type Limits,
  MadeMoved,
  ResumeRuns,
  RunsWait,
  ScheduleFailing,
  ScheduleRan,
  ScriptsChanged,
  ShowScripts,
} from "./api.js";
import { hasScripts, scriptProjects } from "./commands.js";
import type { ScriptGrant } from "./grant.js";
import type { ActAsk, AiAsk } from "./harness.js";
import { answering, answeringVisitor } from "./page.js";
import { type Asked, act, secretsOf } from "./platform.js";
import { schedulesOf } from "./schedules.js";
import { ACTING, ANSWERING, Building, FOLLOWED, SECRETS, THINKING } from "./scripts.js";
import type { Followed } from "./server.js";
import { TEXTS } from "./texts.js";

const buildingOf = (workspace: Workspace) => workspace.requireFor(Building, undefined);

/** The limits of the runs, as the settings say. */
export async function limits(ctx: Ctx): Promise<Limits> {
  const of = async (key: keyof Limits) => {
    const set = Number(await ctx.setting(key));
    return set > 0 ? set : DEFAULT_LIMITS[key];
  };
  const [seconds, lines, days, minutes] = await Promise.all([
    of("seconds"),
    of("lines"),
    of("days"),
    of("minutes"),
  ]);
  return { seconds, lines, days, minutes };
}

/** What the project at `uri` has now; no schedule when it is gone, or is no project of scripts.
 * Rejects where that can't be told now: its storage does not answer, or its manifest is damaged. */
async function now(ctx: Ctx, uri: string): Promise<Followed> {
  const { workspace } = ctx;
  const there = workspace.mounts().some(({ root }) => uri === root || uri.startsWith(`${root}/`));
  const project = there ? await workspace.requireFor(Projects, undefined).of(uri) : undefined;
  if (project?.damaged) throw new Error(`The manifest of ${uri} is damaged`);
  const own = project?.uri === uri && hasScripts(project) ? project : undefined;
  return { triggers: schedulesOf(own?.manifest), limits: await limits(ctx) };
}

/** The same, for who has the workspace alone: a runtime that started follows its projects. */
export const nowOf = (workspace: Workspace, uri: string): Promise<Followed> => {
  const ctx = asked.get(workspace.id);
  if (!ctx) throw new Error("The scripts of this runtime have not started");
  return now(ctx, uri);
};

/** The limits, for who asks from another fragment. */
export const limitsNow = (workspace: Workspace): Promise<Limits> => {
  const ctx = asked.get(workspace.id);
  if (!ctx) throw new Error("The scripts of this runtime have not started");
  return limits(ctx);
};

/** What the scripts of the project at `uri` answer a visitor who has no account; undefined when none
 * is for that request. */
export async function visited(
  workspace: Workspace,
  uri: string,
  request: VisitRequest,
): Promise<VisitAnswer | undefined> {
  const ctx = asked.get(workspace.id);
  if (!ctx) throw new Error("The scripts of this runtime have not started");
  const { files } = await buildingOf(workspace).state(uri);
  const by = await answeringVisitor(ctx, uri, files, request);
  return by && buildingOf(workspace).answer(uri, request, by);
}

/** Tells the project's instance its schedules. */
export async function followSchedules(ctx: Ctx, uri: string): Promise<void> {
  await buildingOf(ctx.workspace).follow(uri, await now(ctx, uri));
}

/** The runtimes assembled here, by id: an instance's question names only that. */
const asked = new Map<string, Ctx>();

/** What the server part asks the runtime of a project, by its folder. */
export const ASKED: readonly string[] = [FOLLOWED, ANSWERING, ACTING, SECRETS, THINKING];

/** The runtime's answer to an instance whose alarm came, to a request for a page, or to a run. */
export async function answerAsked(op: string, args: unknown[]): Promise<unknown> {
  const [runtime, uri] = args as [string, string];
  const ctx = ASKED.includes(op) ? asked.get(runtime) : undefined;
  if (!ctx) throw new Error(`Nothing answers "${op}" here`);
  if (op === ACTING) {
    const [, , grant, ask, source, agent] = args as [
      string,
      string,
      ScriptGrant,
      ActAsk,
      Asked?,
      string?,
    ];
    return act(ctx, uri, grant, ask, source, agent);
  }
  if (op === THINKING) {
    const [, , ask, folders, left, agent] = args as [
      string,
      string,
      AiAsk,
      Folders,
      number,
      string?,
    ];
    return think(ctx, uri, ask, folders, left, agent);
  }
  if (op === SECRETS) {
    const [, , names, quick] = args as [string, string, string[], boolean];
    return secretsOf(ctx, uri, names, quick);
  }
  if (op === ANSWERING) return answering(ctx, uri, String(args[2]));
  // an instance left behind by a project that is gone has no schedule of the one there now
  const its = (await buildingOf(ctx.workspace).key(uri)) === args[2];
  return its ? now(ctx, uri) : { triggers: [], limits: await limits(ctx) };
}

type Failing = typeof ScheduleFailing extends ChangeToken<infer T> ? T : never;

/** Tells who turned a schedule on that it fails, while a page of theirs is open: else the next
 * failure does. Takes it back when it goes well again. */
async function tell({ workspace }: Ctx, { project, file, by, run, failing }: Failing) {
  if (!by) return;
  const bench = workspace.require(Workbench);
  const key = `${ID}/failing/${childUri(project, file)}`;
  if (!failing) return bench.withdraw(key, by);
  const served = workspace.require(Views).members?.() ?? [];
  if (!served.some((m) => m.user === by && m.sees(childUri(project, file)))) return;
  const t = await workspace.require(L10n).translator(ID);
  const say = (k: keyof typeof TEXTS) => t(k, TEXTS[k], { file });
  bench.notify("warning", say("schedule.notice"), {
    user: by,
    key,
    actions: [
      { label: say("schedule.show"), command: ShowScripts.id, args: { project, file, run } },
    ],
  });
  await buildingOf(workspace).told(project, file);
}

/** The projects whose runs wait for a secret and whose owner had no page open to be told. */
const untold = new WeakMap<Workspace, Set<string>>();

/** Tells the owner, on their open page, that scheduled runs of a project wait for a secret: once,
 * with a way to unlock the vault. Takes it back when none waits any more. */
async function tellOwner(ctx: Ctx, project: string, waiting: boolean) {
  const { workspace, runtime } = ctx;
  const bench = workspace.require(Workbench);
  const key = `${ID}/waiting/${project}`;
  const waits = untold.get(workspace) ?? new Set();
  untold.set(workspace, waits);
  if (waiting) waits.add(project);
  else waits.delete(project);
  // only the runtime's owner has the vault, not another administrator; a team owns it by its members
  const owner = workspace.registry.has(Members.id)
    ? workspace
        .require(Members)
        .list()
        .find((m) => m.owner)?.name
    : undefined;
  const owners = (workspace.require(Views).members?.() ?? []).filter(({ user }) => {
    try {
      const { level, teams = [] } = runtime.member(user);
      return owner === undefined ? level === "admin" : [user, ...teams].includes(owner);
    } catch {
      return false;
    }
  });
  if (!waiting) {
    for (const { user } of owners) bench.withdraw(key, user);
    return;
  }
  if (!owners.length) return;
  waits.delete(project);
  await buildingOf(workspace).toldWaiting(project);
  const t = await workspace.require(L10n).translator(ID);
  const name = (await workspace.requireFor(Projects, undefined).of(project))?.name ?? project;
  for (const { user } of owners)
    bench.notify("warning", t("waiting.notice", TEXTS["waiting.notice"], { name }), {
      user,
      key,
      actions: [
        {
          label: t("waiting.resume", TEXTS["waiting.resume"]),
          command: ResumeRuns.id,
          args: { project },
        },
      ],
    });
}

/** How long changes of files are gathered before they are told (ms). */
const REST = 200;

/** Follows the manifests and the scheduled runs of this runtime's projects. */
export function following(
  ctx: Ctx,
  on: (listener: (event: unknown) => void) => () => void,
): () => void {
  const { workspace } = ctx;
  const failed = (what: string) => (e: unknown) => console.error(`${ID}: ${what}:`, e);
  asked.set(workspace.id, ctx);
  const pageChanged = (project: string) => workspace.publish(PageChanged, { project });
  // the data that a script made of a file is made again once the file changed: the page asks for it
  const news = new Set<string>();
  let resting: ReturnType<typeof setTimeout> | undefined;
  const tellChanged = async () => {
    resting = undefined;
    const uris = [...news];
    news.clear();
    const byProject = new Map<string, string[]>();
    for (const uri of uris) {
      const project = await workspace.requireFor(Projects, undefined).of(uri);
      if (!project || project.damaged || project.uri === uri || !hasScripts(project)) continue;
      const path = plainUri(uri.slice(project.uri.length + 1));
      byProject.set(project.uri, [...(byProject.get(project.uri) ?? []), path]);
    }
    for (const [project, paths] of byProject)
      if (await buildingOf(workspace).touched(project, paths)) pageChanged(project);
  };
  const stops = [
    // the owner's page may come later
    ...(workspace.registry.has(Members.id)
      ? [
          workspace.require(Members).onChange(() => {
            for (const project of untold.get(workspace) ?? [])
              tellOwner(ctx, project, true).catch(failed("runs that wait were not told"));
          }),
        ]
      : []),
    workspace.onChange((uri) => {
      // (what begins with a dot is closed to scripts)
      if (!/\/\./.test(uri)) {
        news.add(uri);
        resting ??= setTimeout(() => {
          tellChanged().catch(failed("changed files were not told to the scripts"));
        }, REST);
      }
      const project = /^(.*)\/\.project\/manifest\.json$/.exec(uri)?.[1];
      if (!project) return;
      followSchedules(ctx, project).catch(failed("schedules were not read"));
      pageChanged(project);
    }),
    on((event) => {
      if (!isChangeEvent(event)) return;
      if (event.change === ScriptsChanged.id) {
        const { project, version } = event.payload as { project: string; version?: string };
        if (version) pageChanged(project);
      }
      if (event.change === MadeMoved.id) {
        const { project } = event.payload as { project: string };
        workspace.publish(ProblemsChanged, { project });
        pageChanged(project);
      }
      if (event.change === ScheduleRan.id) {
        const { project, runs } = event.payload as { project: string; runs: string[] };
        for (const run of runs)
          buildingOf(workspace)
            .wait(project, run)
            .catch(failed("a scheduled run was not waited for"));
      }
      if (event.change === RunsWait.id) {
        const { project, waiting } = event.payload as { project: string; waiting: boolean };
        tellOwner(ctx, project, waiting).catch(failed("runs that wait were not told"));
      }
      if (event.change === ScheduleFailing.id)
        tell(ctx, event.payload as Failing).catch(failed("a failing schedule was not told"));
    }),
  ];
  // in a tab, the alarm of an instance that nobody called since the page opened does not come
  void scriptProjects(ctx)
    .then((projects) =>
      Promise.all(
        projects
          .filter(({ manifest }) => schedulesOf(manifest).length)
          .map(({ uri }) => followSchedules(ctx, uri)),
      ),
    )
    .catch(failed("the schedules were not looked at"));
  return () => {
    for (const stop of stops) stop();
    clearTimeout(resting);
    if (asked.get(workspace.id) === ctx) asked.delete(workspace.id);
  };
}
