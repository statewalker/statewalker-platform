// Every text of the view, by key, in English: its data model carries them translated (`labels`), and
// the sidecar has the other languages under the same keys.

import type { Ctx } from "@statewalker/core.sdk";

export const TEXTS = {
  "view.title": "SQL: {name}",
  "view.reading": "Reading the files…",
  "view.unread": "The file could not be read.",
  "view.nodatabase": "This file is no database of files: {reason}",
  "view.nofiles": "There are no data files beside this query.",
  "view.large": "The files are too large to be asked here: at most {megabytes} MB together.",
  "view.noengine": "The SQL engine could not be loaded: {reason}",
  "view.again": "Try Again",
  "tables.title": "Tables",
  "tables.add": "Add a File…",
  "tables.find": "Find a data file",
  "tables.rename": "Rename",
  "tables.name": "Name",
  "tables.remove": "Remove from the Database",
  "tables.empty": "This tab is empty.",
  "tables.more": "More for {name}",
  "tables.failed": "The database could not be changed: {reason}",
  "tables.gone": "The file has no such tab any more.",
  "tables.missing": "The file is not there, or you may not read it: {file}",
  "tables.oldexcel":
    "This is an old Excel file (.xls) or a protected one: save it in Excel as .xlsx, without a password.",
  "tables.astext": "Read as texts, as they hold values of several kinds: {columns}.",
  "tables.unsaved":
    "Formulas saved without their results: {count}. They read as NULL; Excel writes the results when it saves the file.",
  "tables.range": "Cells",
  "tables.range.hint": "The cells of this tab's table, for example A3:F120",
  "tables.range.use": "Read these cells",
  "query.title": "SQL",
  "query.run": "Run",
  "query.stop": "Stop",
  "query.running": "Running…",
  "query.stopped": "It was stopped.",
  "query.memory": "It needs more memory than there is.",
  "query.save": "Save",
  "query.changed": "The file was changed elsewhere, and your changes are not saved yet.",
  "query.mine": "Keep Mine",
  "query.theirs": "Take Theirs",
  "answer.table": "Table",
  "answer.chart": "Chart",
  "answer.kind": "Kind of Chart",
  "answer.kind.auto": "Automatic",
  "answer.kind.bar": "Bars",
  "answer.kind.line": "Lines",
  "answer.kind.area": "Areas",
  "answer.kind.dot": "Dots",
  "save.open": "Save As…",
  "save.kind": "Save as",
  "save.csv": "CSV: the rows",
  "save.parquet": "Parquet: the rows",
  "save.sql": "SQL: the query",
  "save.name": "File Name",
  "save.answer": "answer",
  "save.exists": "There is a file {name} already.",
  "save.replace": "Replace It",
  "save.cancel": "Cancel",
  "save.saving": "Saving…",
  "save.saved": "Saved as",
  "save.failed": "It could not be saved: {reason}",
  "answer.title": "Rows",
  "answer.none": "No rows.",
  "answer.count": "Rows: {count}",
  "answer.more": "The first {count} rows; there are more",
  "answer.took": "{time} ms",
} as const;
export type TextKey = keyof typeof TEXTS;

/** The texts of `keys` in the language of who reads. */
export const labelsOf = async (ctx: Ctx, keys: readonly TextKey[]) =>
  Object.fromEntries(
    await Promise.all(keys.map(async (key) => [key, await ctx.t(key, TEXTS[key])] as const)),
  );
