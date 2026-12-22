// The shell's React part: what a page starts, and what fragments' client halves draw with (the
// explorer's FilesTree, FilePanel, MountsTable): the workbench's texts, view models, actions, menus,
// drag and drop, the page's breakpoints.

export { pageRegistry } from "./components.js";
export { type PageOptions, type PageStart, startPage } from "./page.js";
export {
  DRAG_TYPE,
  dragProps,
  type MenuItem,
  runCommand,
  runOn,
  useCoarse,
  useContextMenu,
  useDrop,
  useModel,
  useNarrow,
  useT,
} from "./workbench.js";
