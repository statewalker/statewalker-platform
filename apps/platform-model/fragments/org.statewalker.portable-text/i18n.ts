// The rich-text editor's texts, as apps/files' `textIn(fragment)` takes them: (key, values,
// English). This prototype's client halves have no translator of their own (their components'
// fixed labels come from the runtime as props), so the toolbar speaks English.

export const t = (_key: string, values: Record<string, unknown>, english: string) =>
  english.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
