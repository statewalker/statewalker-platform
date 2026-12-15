# @statewalker/files.view.react

The files views as React components over `@statewalker/files.core`: the explorer's tree, the file
panel and the file properties. They take a model or its state, callbacks and labels; they know no
client API and no workbench, so a host wires them to its own commands, menus and panels (the files
fragment of `apps/files` does).

```tsx
import { composeFiles, ExplorerModel } from "@statewalker/files.core";
import { FilesTree } from "@statewalker/files.view.react";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

const files = composeFiles([{ id: "notes", files: new MemFilesApi() }]);
const model = new ExplorerModel({
  storage: { files, mounts: [{ id: "notes", title: "Notes", backend: "memory", status: "ready" }] },
});

<FilesTree
  model={model}
  onOpen={(uri) => console.log("open", uri)}
  onDrop={(target, uris, op) => console.log(op ?? "ask", uris, "to", target)}
/>;
```

- **`FilesTree`** renders an `ExplorerModel` (`role="tree"`, a `treeitem` per mount root, folder
  and file, `data-uri` on each). It starts the model, expands folders on click, moves the
  selection with the keys, and tells the host about `onOpen`, `onContextMenu(item)`,
  `onSelectionChange(item)`, `onDrop(target, uris, op)`, `onDragStart(uri)` and `onActivate()`.
- **`FilePanel`** shows one folder: breadcrumb, sortable columns, a `..` row, a selection with
  Ctrl and Shift. The host keeps the folder, its entries, the sort and the selection
  (`PanelSelection`) and gets `onEnter`, `onOpen`, `onGoUp`, `onSortChange`, `onSelectionChange`,
  `onContextMenu(uri, uris)`, `onDrop` and `onRetry`.
- **`FileProperties`** shows a file's properties (`FilePropertiesInfo`, text the host formats) and
  the buttons Open, Copy Path and Reveal in Explorer.
- **Drag payload and icons:** `setDragData`, `dragUris`, `isFilesDrag`, `modifierOp`;
  `EntryIcon`, `iconName`, `MountIcon`.
- **Touch:** on a touch screen a tap on a file opens it (on the panel, a tap on a folder enters
  it), and a long press (`LONG_PRESS_MS`) selects its row and calls `onContextMenu` before a
  host's menu opens on the press (`rowTouch` tracks it). Rows, headers and the breadcrumb are
  44 px tall on a coarse pointer, and a `FilePanel` narrower than 28rem shows the name and size
  columns only.

Each component takes `label(key, params, english)`, the texts in the interface language; without
it they are English. Peer dependencies: `react` and `react-dom` (`>=18`). The utility classes are
Tailwind v4's: a host's CSS `@import`s `@statewalker/files.view.react/styles` (or `@source`s this
package's `src`).
