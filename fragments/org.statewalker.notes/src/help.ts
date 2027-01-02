// What the help says of the notes. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  DailyNote,
  LINKS_TYPE,
  MAP_TYPE,
  NewNote,
  NOTES_TYPE,
  ShowLinks,
  ShowLinksOf,
  ShowMap,
  ShowNotes,
  ShowTags,
  TAGS_TYPE,
} from "./api.js";

export const notesHelp: HelpContribution = {
  groups: [{ id: "notes", title: "Notes", order: 30 }],
  topics: [
    {
      id: "notes",
      group: "notes",
      title: "Quick notes",
      text: `The Notes view lists the Markdown files of one folder, **Quick notes** in the first project. Each quick note is one of them, so it is also in the explorer and in the search. Everyone in the workspace who may read the folder sees them.

- Write in the field of the view and add the note with its button or \`Ctrl+Enter\`.
- **New Note…** in the File menu adds one from anywhere. The message that follows has an **Undo** button.
- **Open** shows a note in its editor. Each can also be copied or removed.
- A Markdown file you put in the folder is in the list too, and so is the note of each day (**Today's Note** in the File menu).

Settings › Notes chooses the folder, sorts the list as added or by the alphabet, and hides the Copy buttons.`,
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

Choose an entry to open its note. Settings › Notes › **Links under each note** shows the same under the text of every note.

When you rename or move a file or a folder, the links to it change in the notes you may write, and a message says how many. Settings › Notes turns this off.`,
      keywords: ["backlinks", "wiki", "mention", "rename", "move", "reference"],
      views: [LINKS_TYPE],
      commands: [ShowLinks.id, ShowLinksOf.id],
    },
    {
      id: "map",
      group: "notes",
      title: "The map of links",
      text: `**Map of Links** in the View menu draws the note you work in at the centre, the notes it is linked with around it, and those they are linked with further out. It makes no difference which of two notes has the link.

Click a note to open it: the map then follows. With the keyboard, the arrows go from one note to the next and Enter opens it.

A map holds 60 notes at most, the nearest first.`,
      keywords: ["graph", "network", "neighbours", "connections", "overview"],
      views: [MAP_TYPE],
      commands: [ShowMap.id],
    },
    {
      id: "tags",
      group: "notes",
      title: "Tags",
      text: `Write a tag anywhere in a note: \`#roof\`. A tag can be under another: \`#roof/slate\`. The properties at the top of a note can hold some too: \`tags: [roof, work]\`.

**Tags** in the View menu opens a panel with the tags of the project you work in. The number beside a tag says how many notes have it, or one under it. Open a tag to see its notes, and choose one to open it.

- A tag has letters, digits, \`-\`, \`_\` and \`/\`, and at least one letter.
- \`#Roof\` and \`#roof\` are the same tag.
- Text in code has no tags.`,
      keywords: ["label", "category", "topic", "hashtag", "classify"],
      views: [TAGS_TYPE],
      commands: [ShowTags.id],
    },
    {
      id: "daily",
      group: "notes",
      title: "A note for each day",
      text: `**Today's Note** in the File menu opens the note of the day. It is made the first time, as a file with the date for a name.

Settings › Notes gives:

- **Folder of the daily notes**: where they are, in the first project.
- **Template of the daily notes**: a Markdown file each new one starts as. \`{{date}}\` in it becomes the day.`,
      keywords: ["journal", "diary", "today", "date", "template"],
      commands: [DailyNote.id],
    },
  ],
};
