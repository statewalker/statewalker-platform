// The office fragment's public contract: types and tokens only.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.office";
const { command } = declare(ID);

/** The viewers' components, drawn by the client half (client/client.tsx). Each shows the file named
 * by the view's `uri`, its bytes read through the runtime's content route. */
export const DOCUMENT_VIEWER = "OfficeDocumentViewer";
export const SHEET_VIEWER = "OfficeSheetViewer";
export const SLIDES_VIEWER = "OfficeSlidesViewer";

const uri = s.string({
  pattern: /^resource:\/\/[^/]+\/./,
  description: "The document's URI (resource://<project>/<path>)",
});

/** Whether the caller may edit the document in its viewer: a Word document they may write. */
export const CanEdit = command("can-edit", {
  title: "Office: May Edit",
  access: "read",
  input: { uri },
  output: s.object({ editable: s.boolean() }),
});

/** Before an edited document is written: whether the file is still the one edited (`rev`), and a
 * version of it kept, where the application keeps versions. */
export const PrepareSave = command("prepare-save", {
  title: "Office: Before a Save",
  input: { uri, rev: s.string({ description: "The revision of the file that was edited" }) },
  output: s.object({
    /** `changed`: another one was written meanwhile, and nothing was done. */
    state: s.enum(["ready", "changed"]),
    /** `none`: the application keeps no versions; `failed`: one could not be kept. */
    version: s.optional(s.enum(["kept", "none", "failed"])),
  }),
});
