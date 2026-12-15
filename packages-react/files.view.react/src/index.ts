// The files views as React components over @statewalker/files.core (statewalker/statewalker-root#627):
// the explorer's tree over an `ExplorerModel`, the file panel, the file properties, the entry
// icons and the files' drag payload. No client API and no workbench: hosts (the files fragment)
// wire the callbacks to their commands, menus and panels, and pass their texts as `label`.
export * from "./dnd.js";
export * from "./file-panel.js";
export * from "./file-properties.js";
export * from "./files-tree.js";
export * from "./icons.js";
export * from "./labels.js";
export * from "./touch.js";
