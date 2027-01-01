// The daily note: one Markdown file a day, named after it ("2026-12-25.md"), in the folder the
// settings give, made from the template they give when it isn't there yet.

import { type Ctx, fail } from "@statewalker/core.sdk";
import { ListFiles, OpenFile, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { DailyNote } from "./api.js";

export const DAILY_FOLDER = "daily-folder";
export const DAILY_TEMPLATE = "daily-template";

/** `path` as an address: one already, or a path in the first project. */
export const addressIn = (root: string, path: string) =>
  /^resource:\/\//.test(path)
    ? path.replace(/\/+$/, "")
    : [root.replace(/\/+$/, ""), ...path.split("/").filter((part) => part)]
        .join("/")
        .replace(/[%#?]/g, encodeURIComponent);

/** The day a file is the note of, by its name, in ms; undefined for any other file. */
export function dayOf(name: string): number | undefined {
  const date = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name)?.[1];
  const day = Date.parse(`${date}T00:00:00Z`);
  return date && !Number.isNaN(day) && new Date(day).toISOString().startsWith(date)
    ? day
    : undefined;
}

/** Opens the note of `date` (the caller's own day, which only their page knows), made when it isn't
 * there. */
export async function openDaily(ctx: Ctx, date = new Date().toISOString().slice(0, 10)) {
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date)
    return fail(DailyNote, "not-a-day", { date });
  const { runtime } = ctx;
  const [folder, template] = await Promise.all(
    [DAILY_FOLDER, DAILY_TEMPLATE].map(async (key) =>
      String((await ctx.setting<string>(key)) ?? "").trim(),
    ),
  );
  const { entries } = await runtime.run(ListFiles, {});
  const root = entries[0]?.uri;
  if (!root) return fail(DailyNote, "no-project", {});
  const uri = `${addressIn(root, folder ?? "")}/${date}.md`;
  const { exists } = await runtime.run(StatFile, { uri });
  if (!exists) {
    const from = template && addressIn(root, template);
    if (from && !(await runtime.run(StatFile, { uri: from })).exists)
      return fail(DailyNote, "no-template", { uri: from });
    const text = from ? String((await runtime.run(ReadFile, { uri: from })).text ?? "") : TEXT;
    await runtime.run(WriteFile, {
      uri,
      text: text.replace(/\{\{[ \t]*(?:date|title)[ \t]*\}\}/g, date),
    });
  }
  const shown = await runtime.run(OpenFile, { path: uri });
  // the page that asked gives the keys to what its command shows
  return { uri, created: !exists, ...("surfaceId" in shown ? shown : {}) };
}
const TEXT = "# {{date}}\n\n";
