// What the help says of the notes. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { LINKS_TYPE, NewNote, NOTES_TYPE, ShowLinks, ShowNotes } from "./api.js";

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
    {
      id: "links",
      group: "notes",
      title: "Links between notes",
      text: `A note links to another with the address of its file: \`[the lamp room](Project/Lamp%20room.md)\`. \`[[Lamp room]]\` works too: it names the note.

**Links** in the View menu opens a panel that follows the note you work in:

- **Links to this note**: where other notes link to it.
- **Links in this note**: where it leads. A file that isn't there is marked.
- **Named without a link**: the lines that hold its name.

Choose an entry to open its note.

When you rename or move a file or a folder, the links to it change in the notes you may write, and a message says how many. Settings › Notes turns this off.`,
      keywords: ["backlinks", "wiki", "mention", "rename", "move", "reference"],
      views: [LINKS_TYPE],
      commands: [ShowLinks.id],
    },
  ],
};
