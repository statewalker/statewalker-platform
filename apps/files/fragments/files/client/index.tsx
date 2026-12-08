// The client half of the files fragment: what its extensions reference (fragment.client.jsonc).
// The command handlers (commands.ts), the Explorer and File Properties views (A2UI surfaces of the
// user's), and the FilesTree catalog component. React, the client API and system.a2ui come from
// the shell's import map; the FilesApi packages are bundled here.
import { defineComponent } from "@statewalker/system.a2ui";
import { z } from "zod";
import { FILES } from "./files.js";
import { FilesTreeView } from "./tree-view.js";

export * from "./commands.js";
export { ExplorerView } from "./explorer.js";
export { PropertiesView } from "./properties.js";

/**
 * The explorer's tree as a catalog component: its `roots` (the mounts and their titles) bindable,
 * its events the files commands: `open` a file, `move` an entry into a folder (drag and drop).
 */
export const FilesTree = defineComponent({
  name: "FilesTree",
  description:
    "The files of the mounted storages as a tree: folders expand on click, a double click or " +
    "Enter opens a file in its editor, dragging an entry onto a folder moves it there.",
  props: z.object({
    roots: z.array(z.object({ uri: z.string(), name: z.string() })).optional(),
  }),
  events: z.object({
    open: z.object({ uri: z.string() }),
    move: z.object({ from: z.string(), to: z.string() }),
  }),
  commands: { open: `${FILES}/open`, move: `${FILES}/move` },
  render: FilesTreeView,
});
