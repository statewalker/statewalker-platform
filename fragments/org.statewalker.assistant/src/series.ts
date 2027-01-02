// What an outside agent (an MCP client) changes, taken back in one step
// (statewalker/statewalker-platform#909). It has no turn: its calls come one by one. Those of one
// client for one person are a series until it rests: the run hooks are called before its first write,
// as before a turn's first tool call (the git fragment's checkpoint), and once it has rested its person
// is told which files it changed, with Undo.
//
// A series lives in the runtime's memory. When the runtime stops before the agent rested, nobody is
// told; the checkpoint taken before the series is there all the same.

import {
  type ArgsOf,
  CommandFailure,
  type CommandScope,
  type Ctx,
  fail,
} from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { Workbench } from "@statewalker/system.workbench/api";
import { type RunChanges, UndoRun, UndoSeries } from "./api.js";
import { beforeRun, changesOf, type Told, textsOf, turnsUser, use } from "./session.js";

/** How long an agent makes no writing call before its series is over (ms). */
export const REST = 60_000;
/** The most files a notice or a question names. */
const NAMED = 5;

interface Series {
  told: Promise<Told[]>;
  /** Its calls that go on. */
  calls: number;
  timer?: ReturnType<typeof setTimeout>;
}
const going = new WeakMap<object, Map<string, Series>>();
function seriesOf({ workspace }: CommandScope) {
  const all = going.get(workspace) ?? new Map<string, Series>();
  going.set(workspace, all);
  return all;
}

/** Before a writing call of an outside agent, which calls itself `client`: what can be taken back is
 * kept first. Answers what is called once the call ended. */
export async function inSeries(scope: CommandScope, client?: string): Promise<() => void> {
  const user = turnsUser(scope);
  const token = scope.caller && scope.runtime.principal({ caller: scope.caller }).agent;
  const agent = token === undefined ? undefined : agentOf(token).name;
  const all = seriesOf(scope);
  const key = JSON.stringify([user, token, client]);
  const title = client ?? agent;
  const series: Series = all.get(key) ?? {
    calls: 0,
    // the agent's work goes on where nothing could be kept: it is not asked for one call after another
    told: beforeRun(scope, "", {
      title: title ?? "an agent",
      ...(agent === undefined ? {} : { agent }),
    }).catch((e: unknown) => {
      console.error("What an agent changes now can't be taken back in one step:", e);
      return [];
    }),
  };
  all.set(key, series);
  clearTimeout(series.timer);
  series.calls++;
  await series.told;
  return () => {
    if (--series.calls) return;
    clearTimeout(series.timer);
    series.timer = setTimeout(() => {
      all.delete(key);
      series.told
        .then(changesOf)
        .then((changes) => changes && tell(scope, changes, title))
        .catch((e: unknown) => console.error("What an agent changed was not told:", e));
    }, REST);
    // (a process that is done does not wait for it)
    (series.timer as { unref?(): void }).unref?.();
  };
}

/** The first of `files`, by their paths. */
const named = (files: readonly string[], count = files.length): string[] => [
  ...files.slice(0, NAMED).map((uri) => {
    const path = uri.replace("resource://", "");
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  }),
  ...(count > NAMED ? ["…"] : []),
];

/** A notice for the person alone, with the button `label` that undoes `run`. */
function offer(scope: CommandScope, said: string, label: string, run: ArgsOf<typeof UndoSeries>) {
  const user = turnsUser(scope);
  use(scope, Workbench).notify("info", said, {
    ...(user ? { user } : {}),
    actions: [{ label, command: UndoSeries.id, args: { ...run } }],
  });
}

/** Tells the person what was changed for them, with Undo. */
async function tell(scope: CommandScope, changes: RunChanges, title?: string) {
  if (!scope.workspace.registry.has(Workbench.id)) return;
  const t = await textsOf(scope);
  const { by, mark, count, files, undone } = changes;
  const said = undone
    ? t("series.undone", "Files put back as they were: {count}", { count })
    : title
      ? t("series.changed", "Files changed by {agent}: {count}", { agent: title, count })
      : t("series.changedBySome", "Files changed by an agent: {count}", { count });
  offer(scope, `${said} (${named(files, count).join(", ")}).`, t("series.undo", "Undo"), {
    by,
    mark,
  });
}

/** Puts back what a series changed; what may not be the agent's alone is asked about first. */
export async function undoSeries(ctx: Ctx, run: ArgsOf<typeof UndoSeries>) {
  const undo = async (more: { over?: string[]; leave?: string[] }) => {
    try {
      return await ctx.runtime.run(UndoRun, { ...run, ...more });
    } catch (e) {
      const code = e instanceof CommandFailure ? e.code : undefined;
      if (code === "unknown-run" || code === "nothing-to-undo") return fail(UndoSeries, code, {});
      throw e;
    }
  };
  const over: string[] = [];
  const leave: string[] = [];
  for (;;) {
    const { since = [], undone } = await undo({ over, leave });
    if (undone) {
      await tell(ctx, undone);
      return { count: undone.count };
    }
    const asked = since.filter((uri) => !over.includes(uri) && !leave.includes(uri));
    // (what is left stays as it is, as they chose)
    if (!asked.length) return { count: 0 };
    const t = await textsOf(ctx);
    const { choice } = await ctx.get(Workbench).ask({
      ...(ctx.caller ? { answeredBy: turnsUser(ctx) as string } : {}),
      title: t("series.since", "Put these files back too?"),
      message: `${t(
        "series.sinceText",
        "They may have been changed by you or somebody else as well, at the same time or since. What is there now would be replaced:",
      )}\n\n${named(asked)
        .map((path) => `- ${path}`)
        .join("\n")}`,
      choices: [
        { id: "over", label: t("series.over", "Put Back"), variant: "destructive" },
        { id: "leave", label: t("series.leave", "Leave Them") },
        { id: "cancel", label: t("series.cancel", "Cancel") },
      ],
    });
    if (choice !== "over" && choice !== "leave") {
      // the notice closed with its button: the undo is offered again
      offer(ctx, t("series.kept", "Nothing was put back."), t("series.undo", "Undo"), run);
      return { count: 0 };
    }
    (choice === "over" ? over : leave).push(...asked);
  }
}
