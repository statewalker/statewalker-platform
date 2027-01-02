// The texts the runtime writes, in the workspace's language.

import type { Workspace } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";

export const TEXTS = {
  "job.fill": "Tables from files: {name}",
  "told.begun": "The tables of {name} are being filled: {files} files to read.",
  "told.done": "The tables of {name} are filled: {rows} rows from {files} files.",
  "told.empty": "Nothing was found for: {fields}.",
  "told.unread": "{count} files could not be read: the table _files says why.",
  "told.open": "Open the Tables",
  "job.left-out": "Files left out, as some who may read the tables may not read them ({count}):",
  "problem.files": "Files whose tables miss something, or that could not be read: {count}",
  "problem.permission":
    "The tables do not follow their files: an administrator has to allow automatic updates",
  "problem.run":
    "The tables do not follow their files: the definition was changed, so fill them once by hand",
  "problem.limit":
    "The tables do not follow their files: the tokens allowed for this month are used up",
  "problem.model": "The tables do not follow their files: no model is ready",
  "problem.unsent": "Rows wait to be written to the database “{name}”: {why}",
  "problem.stopped": "The last automatic update stopped: {why}",
} as const;

export type Say = (key: keyof typeof TEXTS, vars?: Record<string, string | number>) => string;

export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key, vars = {}) =>
    t
      ? t(key, TEXTS[key], vars)
      : TEXTS[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}
