// Every text of a page and of its view, by key, in English: the view's data carry them translated
// (`labels`), and the sidecar has the other languages under the same keys.

export const TEXTS = {
  "view.reading": "Reading the files…",
  "view.running": "Asking…",
  "view.stop": "Stop",
  "view.stopped": "It was stopped.",
  "view.again": "Try Again",
  "view.edit": "Edit the SQL",
  "view.unread": "“{file}” could not be read.",
  "view.unbuilt":
    "A script makes the data of this page, and its project “{project}” is not built yet.",
  "view.build": "Build Project",
  "view.nodatabase": "The database beside this page can't be read: {reason}",
  "view.nofiles": "There are no data files beside this page.",
  "view.large": "The files are too large to be asked here: at most {megabytes} MB together.",
  "view.noengine": "The SQL engine could not be loaded: {reason}",
  "view.memory": "It needs more memory than there is.",
  "view.line": "Line {line}",
  "view.norows": "No rows.",
  "view.more": "The first {count} rows; there are more",
  "view.empty":
    "This file has no query yet. A query names a component, and the next one gives its rows: select 'table' as component, 'Costs' as title; from costs;",
  "page.component":
    "There is no component “{name}”: title, text, number, choice, input, pages, form, chart, table and link are.",
  "page.choice.name": "It needs a name of letters, digits and _: 'room' as name",
  "page.choice.twice": "There is a choice or an input named {name} already.",
  "page.choice.none": "No choice or input above this query gives a value for {name}.",
  "page.table":
    "There is no table “{name}” in the folder of this page, which has: {tables}. A page asks the data files of its own folder: if the table is in another one, move the page there.",
  "page.table.none":
    "There is no table “{name}” in the folder of this page. A page asks the data files of its own folder: if the table is in another one, move the page there.",
  "page.column": "The chart's query answers no column {name}.",
  "page.numbers": "The chart's query answers no column of numbers.",
  "page.series": "These are more series than a chart shows apart, 8 at the most.",
  "page.time": "This query was not run: the page took its {seconds} s before it.",
  "page.queries": "A page has at most {count} queries: the rest is not shown.",
  "page.input": "There is no input of the kind “{name}”: {kinds} are.",
  "page.action":
    "“{name}” is no action of this project: a form names a file <name>.action.ts of the page's own project.",
  "page.fields": "A form has at most {count} fields.",
  "view.page": "Page {page} of {last}",
  "view.rows": "{count} rows",
  "view.previous": "Previous Page",
  "view.next": "Next Page",
  "view.send": "Save",
  "view.sending": "Saving…",
  "view.sent": "Saved.",
  "view.reader": "Only who may write in this project can send this form.",
  "view.older": "An older version of the action ran: its files do not build as they are now.",
} as const;
export type TextKey = keyof typeof TEXTS;
/** A text of `key`, in the language of who reads it. */
export type Say = (key: TextKey, params?: Record<string, string | number>) => string;

/** Says the texts of `labels`, in English what they lack. */
export const sayer =
  (labels: Partial<Record<TextKey, string>> = {}): Say =>
  (key, params = {}) =>
    (labels[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
