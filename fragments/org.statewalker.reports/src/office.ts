// A report as the text of an Office file: its page without what only a page shows.

/** A number that names a source, with its address: a file has no way to a document of a project. */
const CITED = / ?\[(\d+)\]\((?!https?:)(?:<[^>\n]*>|[^\s()]*)(?: "(?:\\.|[^"\\\n])*")?\)/g;
/** A mind map's diagram; the list under it says the same. */
const DIAGRAM = /^```mermaid\n[\s\S]*?\n```\n*/m;

/** The Markdown an Office file is made of. A workbook's cells hold values, so the numbers of their
 * sources are left out there. */
export const textFor = (page: string, format: string): string =>
  page
    .replace(/\r\n?/g, "\n")
    .replace(DIAGRAM, "")
    .replace(CITED, (_, n) => (format === "xlsx" ? "" : ` \\[${n}\\]`));
