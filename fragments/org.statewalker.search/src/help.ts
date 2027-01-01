// What the help says of the search. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { INDEXES_TYPE, SEARCH_TYPE } from "./api.js";

export const searchHelp: HelpContribution = {
  topics: [
    {
      id: "search",
      group: "files",
      title: "Search in the files",
      text: `View › Search finds words in the files of every project you can see, or only under a folder: notes, code and data, and the Word, Excel, PowerPoint, OpenDocument and PDF files this application can read. A click on a result opens its file at the page, the slide, the rows, the heading or the lines found; with Ctrl, in a new tab.

- Files that hold the words themselves come first.
- **By meaning**: "car" finds a text on automobiles, in other languages too, where the application has a model for it. The texts stay here.
- **By parts of words**: "phone" finds "smartphones", and "fooBar(" what holds exactly that. It is off at first, as it needs more room: turn it on in File › Settings… › Search. A part has three letters or more.

When there are several ways to find, each result says which found it. With no words typed, the view lists what is read in each project, and which files are left out.

**Pattern** finds the lines that a regular expression matches: \`TODO|FIXME\` finds both, \`import .*react\` what has something between. Capital and small letters are the same until you turn on **Match case**. A click on a line opens its file there.

**Settings › Indexes** shows what the search looks in, project by project, and how far it is: there you turn a project's index on or off, choose how it finds, and which files it takes.`,
      keywords: [
        "search",
        "find",
        "words",
        "meaning",
        "parts of words",
        "pattern",
        "regular expression",
        "index",
      ],
      views: [SEARCH_TYPE, INDEXES_TYPE],
      order: 70,
    },
  ],
};
