// What the help says of a document's versions. English here; the other languages are the sidecar's,
// under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { SaveVersion, ShowVersions, VERSIONS_TYPE } from "./api.js";

export const versionsHelp: HelpContribution = {
  groups: [{ id: "documents", title: "Office documents", order: 20 }],
  topics: [
    {
      id: "versions",
      group: "documents",
      order: 10,
      title: "Versions of a document",
      text: `Word, Excel, PowerPoint and OpenDocument files can keep their earlier versions. Right-click one in the explorer and choose **Versions…**.

- **Save a version** keeps the document as it is now, with a name if you give one.
- Once a document has a version, each later change is kept as one too.
- A click on a version compares it with the document as it is now.
- The **"…"** menu of a version compares it with another, names it, saves a copy, downloads it or restores it.

Restoring saves the present document as a version first, so you can undo it. Older versions are removed beyond the number set in Settings › Versioned documents, but never one with a name.`,
      keywords: ["history", "restore", "compare", "undo", "earlier", "backup", "revision"],
      views: [VERSIONS_TYPE],
      commands: [ShowVersions.id, SaveVersion.id],
    },
  ],
  terms: [
    {
      id: "version",
      term: "Version",
      definition: "A document as it was at one moment, kept so that you can compare or restore it.",
      synonyms: ["revision", "history", "snapshot", "backup"],
    },
  ],
};
