// What the help says of the collections. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { COLLECTION_TYPE, COLLECTIONS_TYPE } from "./api.js";

export const collectionsHelp: HelpContribution = {
  topics: [
    {
      id: "collections",
      group: "files",
      title: "Collections of documents",
      text: `A collection names the documents of one subject, from any project you can see, so that you can work with them alone. View › Collections lists yours and makes new ones: a title is enough, and its documents may come later.

Each line of a collection is a path, the project first:

- \`notes/plan.md\` is one file, \`notes/papers\` a folder with all it holds;
- \`notes/papers/*.pdf\` is the PDF files of a folder, \`notes/**/*.pdf\` of all its folders too;
- a line that starts with \`!\` leaves out: \`!notes/papers/drafts\`.

Open a collection to see its documents and whether the search has read each. A document that can't be read says why: it is scanned, protected by a password, too large, or holds no text.

Files that you drop on an open collection, or add there, go to its own folder, beside its file. So do web pages and pasted text that you add there.

A collection is a small file in the folder \`collections\` of a project. Whoever may read that file sees the collection, and in it only the documents they may read.`,
      keywords: ["collection", "documents", "sources", "folder", "mask", "scope", "subject"],
      views: [COLLECTIONS_TYPE, COLLECTION_TYPE],
      order: 75,
    },
  ],
};
