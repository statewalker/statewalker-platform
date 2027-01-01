// The schedules of a project's scripts (statewalker/statewalker-root#1143, points 4, 5, 12 and 13).
// The manifest says which file runs and when, one schedule a file; whether it is on is not in it, so
// a copied project runs nothing by itself. When it runs next is worked out here, with no clock.

import type { ProjectManifest } from "@statewalker/core.sdk";
import { Cron } from "croner";

/** What the manifest says: `scripts.triggers`, those with `"on": "schedule"`. */
export interface Trigger {
  file: string;
  /** "15 minutes", or a cron expression of five fields. */
  every: string;
  /** The time zone of a cron expression ("Europe/Paris"); UTC without one. */
  timeZone?: string;
}

const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
/** "15 minutes", "every 2 h", "every hour". */
const INTERVAL =
  /^(?:(?:every\s+)?(\d{1,6})\s*(m|min|minutes?|h|hours?|d|days?)|every\s+(minute|hour|day))$/i;

/** When a schedule due at `due` (or, never run, turned on then) runs next, after `now`. Throws for
 * an expression or a time zone that is none. */
export function nextRun(
  { every, timeZone }: Omit<Trigger, "file">,
  now: number,
  due = now,
): number {
  const interval = INTERVAL.exec(every.trim());
  if (interval) {
    const [, count = "1", unit = interval[3] as string] = interval;
    const step = Number(count) * UNITS[unit[0]?.toLowerCase() as "m"];
    if (!step) throw new Error("A schedule runs at most once a minute");
    return due + step * (Math.floor(Math.max(0, now - due) / step) + 1);
  }
  let next: Date | null;
  try {
    const cron = new Cron(every.trim(), { mode: "5-part", timezone: timeZone ?? "UTC" });
    next = cron.nextRun(new Date(now));
  } catch {
    throw new Error(
      `"${every}"${timeZone ? ` in ${timeZone}` : ""} is no schedule. Write "15 minutes", "1 hour", or a cron expression such as "0 8 * * *"`,
    );
  }
  if (!next) throw new Error(`"${every}" never comes`);
  return next.getTime();
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

interface Entry {
  file?: unknown;
  on?: unknown;
  every?: unknown;
  timeZone?: unknown;
}
export const entriesOf = (manifest: ProjectManifest | undefined): Entry[] => {
  const { triggers } = (manifest?.scripts ?? {}) as { triggers?: unknown };
  return Array.isArray(triggers) ? triggers.filter((t) => t && typeof t === "object") : [];
};
const isOf = (file: string) => (t: Entry) => t.on === "schedule" && text(t.file) === file;

/** The schedules a manifest has: the first of each file. */
export function schedulesOf(manifest: ProjectManifest | undefined): Trigger[] {
  const byFile = new Map<string, Trigger>();
  for (const t of entriesOf(manifest)) {
    const [file, every, timeZone] = [text(t.file), text(t.every), text(t.timeZone)];
    if (t.on !== "schedule" || !file || byFile.has(file)) continue;
    byFile.set(file, { file, every, ...(timeZone && { timeZone }) });
  }
  return [...byFile.values()];
}

/** `manifest` with the schedule of `file` as `trigger` says, or without any; the rest stays. */
export function withSchedule(
  manifest: ProjectManifest,
  file: string,
  trigger: Trigger | undefined,
): ProjectManifest {
  const all = entriesOf(manifest);
  const at = all.findIndex(isOf(file));
  const others = all.filter((t) => !isOf(file)(t));
  const entry = trigger && {
    file,
    on: "schedule",
    every: trigger.every,
    timeZone: trigger.timeZone,
  };
  const triggers = entry ? others.toSpliced(at < 0 ? others.length : at, 0, entry) : others;
  return { ...manifest, scripts: { ...(manifest.scripts as object | undefined), triggers } };
}
