// The texts the runtime writes, in the workspace's language.

import type { Workspace } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";

export const TEXTS = {
  "job.fill": "Tables from files: {name}",
  "told.begun": "The tables of {name} are being filled. Files to read: {files}.",
  "told.done": "The tables of {name} are filled: {rows} rows from {files} files.",
  "told.empty": "Nothing was found for: {fields}.",
  "told.unread": "{count} files could not be read: the table _files says why.",
  "told.open": "Open the Tables",
  "job.left-out": "Files left out, as some who may read the tables may not read them ({count}):",
  "view.none":
    "No file matches {files}. A path begins with the project's name, as in notes/offers/*.pdf, and Copy Path in the menu of a file gives it.",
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

/** What the grid says (client/): the view gives them as `/labels`. */
export const LABELS = {
  "view.fill": "Fill…",
  "view.allow": "Allow automatic updates…",
  "view.change-limit": "Change the limit…",
  "view.forbid": "Stop automatic updates",
  "view.folder": "Show the tables",
  "view.edit": "Edit the definition",
  "grid.rows": "The rows of {table}",
  "grid.table": "Table",
  "grid.file": "File",
  "grid.open": "Open {name}",
  "grid.place": "Show in the file: {quote}",
  "grid.gone": "These words are not in {name} any more: it was changed since.",
  "grid.more": "More",
  "grid.none": "The definition names no file with these masks.",
  "grid.loading": "Reading the rows…",
  "grid.unreachable": "{projects} can't be read now: their files are missing here.",
  "grid.again": "Read the Rows Again",
  "grid.old": "Changed since it was read",
  "grid.empty": "Not said",
  "grid.problem": "Not usable: {why}",
  "grid.doubt": "Look at it: {why}",
  "grid.yes": "yes",
  "grid.no": "no",
  "grid.nothing": "Nothing found",
  "state.waiting": "Not read yet",
  "state.not-opened": "Not opened",
  "state.no-text": "No text",
  "state.failed": "Failed",
  "state.partly": "With problems",
  "state.other-kind": "Of another kind",
  "column.add": "Add Column…",
  "column.new": "New Column",
  "column.change": "Change…",
  "column.title": "Change the Column “{name}”",
  "column.menu": "Column {name}",
  "column.left": "Move Left",
  "column.right": "Move Right",
  "column.remove": "Remove…",
  "column.name": "Name",
  "column.named": "In the tables: {name}",
  "column.latin": "A name needs Latin letters.",
  "column.prompt": "What to find",
  "column.prompt.hint": "The model reads it as you write it.",
  "column.type": "Type",
  "column.type.text": "Text",
  "column.type.integer": "Whole number",
  "column.type.decimal": "Number",
  "column.type.boolean": "Yes or no",
  "column.type.date": "Date",
  "column.type.datetime": "Date and time",
  "column.type.choice": "Choice",
  "column.options": "Options, one a line",
  "column.unit": "Unit",
  "column.digits": "Digits after the point",
  "column.minimum": "At least",
  "column.maximum": "At most",
  "column.example": "Example",
  "column.list": "Several values",
  "column.required": "Report files without it",
  "column.again":
    "The files are read again for a column that is new or was changed. You see what it costs before anything is read.",
  "column.save": "Save",
  "column.cancel": "Cancel",
  "try.do": "Try on Three Files",
  "try.hint": "Reads three files again with the columns as they are now. Nothing is kept.",
  "try.going": "Trying…",
  "try.shown": "A trial on {count} files: nothing of it is kept. Tokens used: {tokens}.",
  "try.close": "Close the Trial",
  "suggest.open": "Suggest Columns…",
  "suggest.title": "Suggest Columns",
  "suggest.hint": "The model reads up to three of the files and proposes what else they say.",
  "suggest.wish": "What you would like to know (optional)",
  "suggest.do": "Suggest",
  "suggest.going": "Reading the files…",
  "suggest.none": "It proposes no other column.",
  "suggest.add": "Add the Chosen Ones",
  "export.csv": "Export This Table as CSV",
  "export.excel": "Export as Excel",
} as const;
export type Label = keyof typeof LABELS;

export type Say = (key: keyof typeof TEXTS, vars?: Record<string, string | number>) => string;

export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key, vars = {}) =>
    t
      ? t(key, TEXTS[key], vars)
      : TEXTS[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}
