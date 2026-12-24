// What the help says of the notes. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { NewNote, NOTES_TYPE, ShowNotes } from "./api.js";

export const notesHelp: HelpContribution = {
  groups: [{ id: "notes", title: "Notes", order: 30 }],
  topics: [
    {
      id: "notes",
      group: "notes",
      title: "Quick notes",
      text: `The Notes view keeps short texts, all in one list. Everyone in the workspace sees the same list.

- Write in the field of the view and add the note with its button.
- **New Note…** in the File menu adds one from anywhere. The message that follows has an **Undo** button.
- Each note can be copied or removed.

Settings › Notes sorts the list as added or by the alphabet, and hides the Copy buttons.`,
      keywords: ["memo", "list", "jot", "copy", "remember"],
      views: [NOTES_TYPE],
      commands: [ShowNotes.id, NewNote.id],
    },
  ],
};
