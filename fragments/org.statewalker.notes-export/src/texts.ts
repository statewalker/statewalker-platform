// The notes-export fragment's texts in English, by key: its sidecar
// (`org.statewalker.notes-export.l10n`) has them in German, French and Russian, with the same
// placeholders.

export const TEXTS = {
  exported: "Exported {count} notes",
  "error.batch": "A batch of 1 to {max} notes",
  "error.delay": "A pause of 0 to {max} ms",
  "job.title": "Export {count} notes",
  "job.batch": "Notes {from} to {to} of {total}",
  "job.done": "Exported {count} notes",
  "view.title": "Exports",
  "view.exportNow": "Export Now",
  "view.exportJob": "Export as a job",
  "view.empty": "No exports yet",
  "view.summary": "{count} notes, version {version}, {at}",
} as const;

export type TextKey = keyof typeof TEXTS;

/** Fills a text's `{name}` placeholders. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => (name in values ? String(values[name]) : all));
