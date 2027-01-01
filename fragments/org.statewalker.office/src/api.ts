// The office fragment's public contract: types and tokens only.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.office";
const { command } = declare(ID);

/** The viewers' components, drawn by the client half (client/client.tsx). Each shows the file named
 * by the view's `uri`, its bytes read through the runtime's content route. */
export const DOCUMENT_VIEWER = "OfficeDocumentViewer";
export const DOCX_EDITOR = "OfficeDocxEditor";
export const SHEET_VIEWER = "OfficeSheetViewer";
export const SLIDES_VIEWER = "OfficeSlidesViewer";
export const PPTX_EDITOR = "OfficePptxEditor";

const uri = s.string({
  pattern: /^resource:\/\/[^/]+\/./,
  description: "The document's URI (resource://<project>/<path>)",
});

/** Whether the caller may edit the document in the page: a Word document or a presentation they may
 * write. */
export const CanEdit = command("can-edit", {
  title: "Office: May Edit",
  categories: ["Files"],
  tags: ["files.read.info"],
  access: "read",
  input: { uri },
  output: s.object({ editable: s.boolean() }),
});

/** Before an edited document is written: whether the file is still the one edited (`rev`), and a
 * version of it kept, where the application keeps versions. */
export const PrepareSave = command("prepare-save", {
  title: "Office: Before a Save",
  categories: ["Files"],
  tags: ["files.write.content"],
  input: { uri, rev: s.string({ description: "The revision of the file that was edited" }) },
  output: s.object({
    /** `changed`: another one was written meanwhile, and nothing was done. */
    state: s.enum(["ready", "changed"]),
    /** `none`: the application keeps no versions; `failed`: one could not be kept. */
    version: s.optional(s.enum(["kept", "none", "failed"])),
  }),
});

/** The cells of a workbook or a CSV file by their names, with formulas as formulas: what
 * `edit-document` needs to change them. */
export const ReadCells = command("read-cells", {
  title: "Read the Cells of a Sheet",
  description:
    "Reads the cells of an Excel workbook (.xlsx, .xlsm) or a CSV file by their names: a table with the columns' letters and the rows' numbers. A cell with a formula says the formula and its result (=SUM(B2:B6) → 120). Use it before changing cells with edit-document; to read what a sheet says, read-document is shorter.",
  categories: ["Files"],
  tags: ["files.read.content"],
  keywords: ["excel", "xlsx", "csv", "sheet", "cell", "formula", "spreadsheet"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    uri,
    sheet: s.optional(s.string({ description: "The sheet's name; the first when absent" })),
    range: s.optional(
      s.string({ description: 'Which cells: "A1:F40", "A:C", "10:60"; all when absent' }),
    ),
  }),
  output: s.object({
    /** All its sheets' names; empty for a CSV file. */
    sheets: s.array(s.string()),
    sheet: s.optional(s.string()),
    /** Markdown; empty when no cell holds anything. */
    cells: s.string(),
    next: s.optional(
      s.integer({ description: "The row at which the rest begins: read on from there by `range`" }),
    ),
  }),
  errors: {
    "not-a-table": s.object(
      { uri: s.string() },
      { description: "{uri} is no Excel workbook (.xlsx, .xlsm) or CSV file, or there is none" },
    ),
    "no-sheet": s.object(
      { uri: s.string(), sheet: s.string(), sheets: s.string() },
      { description: '{uri} has no sheet "{sheet}"; it has: {sheets}' },
    ),
    "no-range": s.object(
      { range: s.string() },
      { description: '"{range}" names no cells: say "A1:F40"' },
    ),
    unreadable: s.object(
      { uri: s.string(), reason: s.string() },
      { description: "{uri} can't be read: {reason}" },
    ),
  },
});
