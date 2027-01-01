// The schedule of the script shown (statewalker/statewalker-root#1150): when it runs, in which time
// zone, its last and next time; started, paused and removed. Nothing here edits the manifest: the
// view's actions do.

import { useViewState } from "@statewalker/core.shell.browser";
import { Button, Input } from "@statewalker/core.ui.view-shadcn";
import { useEffect } from "react";
import type { Schedule } from "../src/api.js";
import type { TEXTS } from "../src/texts.js";
import { TITLE, timeOf } from "./styles.js";

const CRON = /^\S+(\s+\S+){4}$/;
const HERE = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Whether the application, and so its schedules, run in this very tab. */
const inTab = () => new URLSearchParams(location.search).get("host") === "browser";

export function ScheduleOf(props: {
  /** Names what is typed in the view's state. */
  of: string;
  surfaceId: string;
  schedule?: Schedule;
  /** Whether scripts run on this host. */
  runs: boolean;
  say: (key: keyof typeof TEXTS, params?: Record<string, unknown>) => string;
  act: (action: string, input?: Record<string, unknown>) => void;
}) {
  const { of, surfaceId, schedule, runs, say, act } = props;
  const [typed, setTyped] = useViewState<Record<string, { every?: string; timeZone?: string }>>(
    surfaceId,
    "schedule",
    {},
  );
  const mine = typed[of] ?? {};
  const every = mine.every ?? schedule?.every ?? "";
  const cron = CRON.test(every.trim());
  // eight in the morning is the person's morning, until they say otherwise
  const timeZone = mine.timeZone ?? (schedule ? (schedule.timeZone ?? "") : HERE());
  const type = (more: typeof mine) => setTyped({ ...typed, [of]: { ...mine, ...more } });
  const changed =
    every !== (schedule?.every ?? "") || (cron && timeZone !== (schedule?.timeZone ?? ""));
  const save = (on: boolean) => {
    act("schedule", {
      ...(changed && { every: every.trim(), timeZone: cron ? timeZone.trim() : "" }),
      on,
    });
  };
  // what was typed stays until the schedule has it: a refused one is there to be corrected
  const saved = !!schedule && !changed && (mine.every ?? mine.timeZone) !== undefined;
  useEffect(() => {
    if (saved) setTyped({ ...typed, [of]: {} });
  }, [saved, typed, of, setTyped]);
  const on = schedule?.on ?? false;
  return (
    <section aria-label={say("schedule.title")}>
      <h3 className={TITLE}>{say("schedule.title")}</h3>
      <div className="flex flex-wrap gap-1 px-2">
        <Input
          className="h-7 min-w-32 flex-1 rounded-none font-mono text-xs"
          aria-label={say("schedule.every")}
          placeholder={say("schedule.every.hint")}
          value={every}
          onChange={(e) => type({ every: e.target.value })}
        />
        {cron ? (
          <Input
            className="h-7 min-w-28 flex-1 rounded-none text-xs"
            aria-label={say("schedule.zone")}
            placeholder="UTC"
            value={timeZone}
            onChange={(e) => type({ timeZone: e.target.value })}
          />
        ) : null}
      </div>
      <div className="flex items-center gap-1 px-2 py-1">
        {on && !changed ? (
          <Button size="xs" variant="outline" onClick={() => save(false)}>
            {say("schedule.pause")}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="outline"
            disabled={!runs || !every.trim()}
            onClick={() => save(true)}
          >
            {say(on ? "schedule.save" : "schedule.start")}
          </Button>
        )}
        {schedule ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              act("unschedule");
              setTyped({ ...typed, [of]: {} });
            }}
          >
            {say("schedule.remove")}
          </Button>
        ) : null}
        <span className="min-w-0 flex-1 text-end text-muted-foreground">
          {!schedule
            ? say("schedule.none")
            : on && schedule.next && runs
              ? say("schedule.next", { at: timeOf(schedule.next) })
              : say("schedule.paused")}
        </span>
      </div>
      {schedule?.last ? (
        <p className="px-2 pb-1 text-muted-foreground">
          {say("schedule.last", { at: timeOf(schedule.last) })}
        </p>
      ) : null}
      {!runs ? (
        <p role="note" className="px-2 pb-1 text-muted-foreground">
          {say("schedule.nohost")}
        </p>
      ) : schedule?.problem || schedule?.failing ? (
        <p className="px-2 pb-1 text-destructive">{schedule.problem ?? say("schedule.failing")}</p>
      ) : null}
      {on && inTab() ? (
        <p role="note" className="px-2 pb-1 text-muted-foreground">
          {say("schedule.tab")}
        </p>
      ) : null}
    </section>
  );
}
