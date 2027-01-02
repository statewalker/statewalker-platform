// What the help says of the files: the explorer, its panels, and the files commands in its menus.
// English here; the other languages are the sidecar's, under `help.*`.

import {
  ConfigureDefaultEditor,
  ConfigureMount,
  Copy,
  CopyPath,
  Cut,
  Delete,
  DeleteForGood,
  Duplicate,
  MountStorage,
  NewFile,
  NewFolder,
  OpenResource,
  OpenWith,
  Paste,
  Reconnect,
  Rename,
  ShowTrash,
  Unmount,
  Upload,
} from "@statewalker/system.files/api";
import { ANY_EDITOR, type HelpContribution } from "@statewalker/system.workbench/api";
import { NewExplorer, NewPanel, Properties, ShowExplorer, ShowPanes } from "./api.js";
import { EXPLORER_TYPE, PANE_TYPE, PANEL_TYPE, PROPERTIES_TYPE } from "./state.js";

export const explorerHelp: HelpContribution = {
  groups: [{ id: "files", title: "Files", order: 10 }],
  topics: [
    {
      id: "explorer",
      group: "files",
      title: "Files explorer",
      text: `The explorer shows your storages as one tree of folders and files. A click opens a folder or a file.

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

- Drag files onto a folder: a question lets you copy or move them. It works from one storage to another too, and with several files selected.
- Drag files or folders from your computer onto a folder to upload them. If some names are taken, one question lets you replace them, keep both or skip them.
- Deleting asks first. **Delete** moves to the trash for 30 days: press **Undo** in the message, or open **Trash** in the **View** menu. **Delete for Good** frees the space at once, and nothing brings the file back.`,
      keywords: ["duplicate", "remove", "erase", "trash", "drag", "drop", "clipboard"],
      commands: [
        Cut.id,
        Copy.id,
        Paste.id,
        Duplicate.id,
        Rename.id,
        Delete.id,
        DeleteForGood.id,
        ShowTrash.id,
        CopyPath.id,
      ],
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

**Two File Panes**, in the **File** menu, puts two folders side by side. A file opened from one shows in the other, over its list, and the keys stay in the first:

- \`Enter\` opens, \`F4\` opens to edit, \`Ctrl+Enter\` opens a folder in the opposite pane or a file in one more tab.
- \`Escape\` closes the file, and the list it covered is back. In a file, it returns to the list.
- \`Tab\` goes to the opposite pane.
- \`F5\` copies and \`F6\` moves what is picked to the opposite folder. The buttons under the list do the same.

The names come first: sizes, dates and other details show as there is room beside them. **File Properties**, in the right-click menu, tells everything about a file or a folder.

**File Properties**, in the **View** menu, follows the file you choose: its size and dates, a preview, and what other parts of the application know about it, such as its versions.`,
      keywords: [
        "details",
        "size",
        "date",
        "preview",
        "thumbnails",
        "two panels",
        "two panes",
        "commander",
      ],
      views: [PANEL_TYPE, PANE_TYPE, PROPERTIES_TYPE],
      commands: [NewPanel.id, ShowPanes.id, Properties.id],
      related: ["explorer"],
    },
    {
      id: "storages",
      group: "files",
      title: "Mount a storage",
      text: `A storage is a place that holds files. The explorer shows all of them as one tree, and a new one can go into any folder of it.

- Point at a folder and press its **Mount storage here** button, or open its right-click menu. The button above the tree does the same at the top.
- Choose a kind: in memory, this browser's storage, a folder of your computer, a database, an S3 bucket and others. A form asks for what that kind needs.
- **Reconnect**, on a storage, opens it again. After a restart the browser may ask again for access to a folder of your computer.
- **Configure…** shows the same form again, to change its name, its place or its access.

Settings › Files › Mounts lists every storage, with the same buttons. **Unmount…** takes one out of the tree and leaves its files where they are.`,
      keywords: ["mount", "disk", "drive", "local folder", "connect", "unmount", "permission"],
      commands: [MountStorage.id, ConfigureMount.id, Reconnect.id, Unmount.id],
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
