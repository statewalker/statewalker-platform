// What the help says of the files: the explorer, its panels, and the files commands in its menus.
// English here; the other languages are the sidecar's, under `help.*`.

import {
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  Cut,
  Delete,
  Duplicate,
  NewFile,
  NewFolder,
  OpenResource,
  OpenWith,
  Paste,
  Rename,
  Unmount,
  Upload,
} from "@statewalker/system.files/api";
import { ANY_EDITOR, type HelpContribution } from "@statewalker/system.workbench/api";
import { NewExplorer, NewPanel, Properties, ShowExplorer } from "./api.js";
import { EXPLORER_TYPE, PANEL_TYPE, PROPERTIES_TYPE } from "./state.js";

export const explorerHelp: HelpContribution = {
  groups: [{ id: "files", title: "Files", order: 10 }],
  topics: [
    {
      id: "explorer",
      group: "files",
      title: "Files explorer",
      text: `The explorer lists your storages, and in each its folders and files. A click opens a folder or a file.

- The row of icons makes a file or a folder, sorts, follows the open file and closes all folders.
- The **"…"** menu switches between tree and list, uploads, downloads and refreshes.
- A right click on a file or a folder lists what can be done with it.
- A badge on a file tells its state, and a thin line at the foot of its row shows work in progress.

Files whose name starts with a dot are hidden. Settings › Files › Explorer shows them.`,
      keywords: ["tree", "folder", "directory", "browse", "sort", "hidden files", "upload"],
      views: [EXPLORER_TYPE],
      commands: [ShowExplorer.id, NewExplorer.id, NewFile.id, NewFolder.id, Upload.id],
      related: ["storages"],
    },
    {
      id: "change",
      group: "files",
      title: "Copy, move, rename and delete",
      text: `Choose a file or a folder in the explorer, or several with Ctrl or Shift. The Edit menu, the right-click menu and the keys act on them.

- Drag files onto a folder: a question lets you copy or move them. It works from one storage to another too.
- Deleting asks first. **A deleted file can't be brought back.**`,
      keywords: ["duplicate", "remove", "erase", "trash", "drag", "drop", "clipboard"],
      commands: [Cut.id, Copy.id, Paste.id, Duplicate.id, Rename.id, Delete.id, CopyPath.id],
    },
    {
      id: "open",
      group: "files",
      title: "Open and edit a file",
      text: `Click a file, or press \`Ctrl+O\` and type a part of its name. It opens in the editor or viewer for its kind.

- **Open With…**, in the right-click menu, opens it in another one, beside the first.
- **Configure Default Editor…** chooses what opens files of that kind from now on.
- An editor saves as you type.
- If someone else changed the file meanwhile, the editor says so and lets you choose which text to keep.`,
      keywords: ["editor", "viewer", "save", "autosave", "conflict", "text", "quick open"],
      views: [ANY_EDITOR],
      commands: [OpenResource.id, OpenWith.id, ConfigureDefaultEditor.id],
    },
    {
      id: "panels",
      group: "files",
      title: "File panels and properties",
      text: `A file panel shows one folder as a list, with sizes and dates. Open two side by side and drag files from one to the other. **Thumbnails**, in its **"…"** menu, shows pictures and first pages instead.

**Properties** follows the file you choose: its size and dates, a preview, and what other parts of the application know about it, such as its versions.`,
      keywords: ["details", "size", "date", "preview", "thumbnails", "two panels", "commander"],
      views: [PANEL_TYPE, PROPERTIES_TYPE],
      commands: [NewPanel.id, Properties.id],
      related: ["explorer"],
    },
    {
      id: "storages",
      group: "files",
      title: "Add a storage",
      text: `A storage is a place that holds files. File › Storage adds one:

- a folder of your computer, in a browser that allows it. The files stay in that folder;
- the browser's own storage. Clearing the browser's data deletes it.

After a restart the browser may ask again for access to a folder: File › Storage › Grant Folder Access Again.

Settings › Files › Mounts renames a storage. **Unmount…** takes it out of the list and leaves its files where they are.`,
      keywords: ["mount", "disk", "drive", "local folder", "connect", "unmount", "permission"],
      commands: [Unmount.id],
    },
  ],
  terms: [
    {
      id: "storage",
      term: "Storage",
      definition: "A place that holds files: a folder of your computer, the browser, a server.",
      synonyms: ["mount", "drive", "disk", "volume"],
    },
  ],
};
