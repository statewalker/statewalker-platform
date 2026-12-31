// Every text of the view, by key, in English: its data model carries them translated (`labels`), and
// the sidecar has the other languages under the same keys.

export const TEXTS = {
  "view.title": "SQL: {name}",
  "view.reading": "Reading the file…",
  "view.unread": "The file could not be read.",
  "view.large": "The file is too large to be asked here: at most {megabytes} MB.",
  "view.noengine": "The SQL engine could not be loaded: {reason}",
  "view.again": "Try Again",
  "tables.title": "Tables",
  "tables.empty": "This tab is empty.",
  "tables.astext": "All its values are texts: a column holds values of several kinds.",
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
  "answer.title": "Rows",
  "answer.none": "No rows.",
  "answer.count": "Rows: {count}",
  "answer.more": "The first {count} rows; there are more",
  "answer.took": "{time} ms",
} as const;
export type TextKey = keyof typeof TEXTS;
