// The runtime half of the schedules (statewalker/statewalker-root#1150). It tells a project's
// instance the schedules its manifest has, when the manifest changed and when one is due; waits for
// the runs they start, which keeps the instance awake; and tells who turned one on that it fails.

import {
  type ChangeToken,
  type Ctx,
  childUri,
  isChangeEvent,
  Projects,
  Views,
  type Workspace,
} from "@statewalker/core.sdk";
import { PageChanged } from "@statewalker/fragment.preview/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  DEFAULT_SECONDS,
  ID,
  ScheduleFailing,
  ScheduleRan,
  ScriptsChanged,
  ShowScripts,
} from "./api.js";
import { scriptProjects } from "./commands.js";
import { answering } from "./page.js";
import { schedulesOf } from "./schedules.js";
import { ANSWERING, Building, FOLLOWED } from "./scripts.js";
import type { Followed } from "./server.js";
import { TEXTS } from "./texts.js";

const buildingOf = (workspace: Workspace) => workspace.requireFor(Building, undefined);

/** How long a run may take, as the setting says. */
export async function seconds(ctx: Ctx): Promise<number> {
  const set = Number(await ctx.setting("seconds"));
  return set > 0 ? set : DEFAULT_SECONDS;
}

/** What the project at `uri` has now; no schedule when it is gone, or is no project of scripts.
 * Rejects where that can't be told now: its storage does not answer, or its manifest is damaged. */
async function now(ctx: Ctx, uri: string): Promise<Followed> {
  const { workspace } = ctx;
  const there = workspace.mounts().some(({ root }) => uri === root || uri.startsWith(`${root}/`));
  const project = there ? await workspace.requireFor(Projects, undefined).of(uri) : undefined;
  if (project?.damaged) throw new Error(`The manifest of ${uri} is damaged`);
  const own = project?.uri === uri && project.natures.includes(ID) ? project : undefined;
  return { triggers: schedulesOf(own?.manifest), seconds: await seconds(ctx) };
}

/** Tells the project's instance its schedules. */
export async function followSchedules(ctx: Ctx, uri: string): Promise<void> {
  await buildingOf(ctx.workspace).follow(uri, await now(ctx, uri));
}

/** The runtimes assembled here, by id: an instance's question names only that. */
const asked = new Map<string, Ctx>();

/** The runtime's answer to an instance whose alarm came, or a request for a page. */
export async function answerAsked(op: string, args: unknown[]): Promise<unknown> {
  const [runtime, uri] = args as [string, string];
  const ctx = op === FOLLOWED || op === ANSWERING ? asked.get(runtime) : undefined;
  if (!ctx) throw new Error(`Nothing answers "${op}" here`);
  return op === ANSWERING ? answering(ctx, uri) : now(ctx, uri);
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

/** Follows the manifests and the scheduled runs of this runtime's projects. */
export function following(
  ctx: Ctx,
  on: (listener: (event: unknown) => void) => () => void,
): () => void {
  const { workspace } = ctx;
  const failed = (what: string) => (e: unknown) => console.error(`${ID}: ${what}:`, e);
  asked.set(workspace.id, ctx);
  const pageChanged = (project: string) => workspace.publish(PageChanged, { project });
  const stops = [
    workspace.onChange((uri) => {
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
      if (event.change === ScheduleRan.id) {
        const { project, runs } = event.payload as { project: string; runs: string[] };
        for (const run of runs)
          buildingOf(workspace)
            .wait(project, run)
            .catch(failed("a scheduled run was not waited for"));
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
    if (asked.get(workspace.id) === ctx) asked.delete(workspace.id);
  };
}
