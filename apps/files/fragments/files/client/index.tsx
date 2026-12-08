// The client half of the files fragment: what its extensions reference (fragment.client.jsonc).
// The command handlers (commands.ts), the Explorer and File Properties views (A2UI surfaces of the
// user's), and the FilesTree catalog component. React, the client API and system.a2ui come from
// the shell's import map; the FilesApi packages are bundled here.
import { defineComponent } from "@statewalker/system.a2ui";
import { z } from "zod";
import { FILES } from "./files.js";
import { installEditorAreaDrops } from "./transfers.js";
import { FilesTreeView } from "./tree-view.js";

export * from "./commands.js";
export { ExplorerView } from "./explorer.js";
export { FilePanelView } from "./file-panel.js";
export { chooseLanguageCommand } from "./language.js";
export { PropertiesView } from "./properties.js";
export { copyToCommand, moveToCommand, newPanelCommand, openPanelCommand } from "./transfers.js";

// Files dropped on an editor open there (the window listens once this module loads).
installEditorAreaDrops();

/**
 * The explorer's tree as a catalog component: its `roots` (the mounts and their titles) bindable,
 * its event the files command `open`. A drop asks Copy or Move in a dialog and runs the
 * `copy-to`/`move-to` transfers itself.
 */
export const FilesTree = defineComponent({
  name: "FilesTree",
  description:
    "The files of the mounted storages as a tree: folders expand on click, a double click or " +
    "Enter opens a file in its editor, dragging an entry onto a folder copies or moves it there.",
  props: z.object({
    roots: z.array(z.object({ uri: z.string(), name: z.string() })).optional(),
  }),
  events: z.object({
    open: z.object({ uri: z.string() }),
  }),
  commands: { open: `${FILES}/open` },
  render: FilesTreeView,
});
