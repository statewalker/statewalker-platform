// The platform's page: the workbench chrome (menu bar, dialogs, notifications, settings), DockView
// or the phone stack, the files components, and the transports to the app runtime, drawn with
// @statewalker/webrun-views-react and shadcn/ui. An application's page entry calls `startPage`.

export { configurePage } from "@statewalker/core.page.browser";
export { pageRegistry } from "./components.js";
export { type PageOptions, type PageStart, startPage } from "./page.js";
// What fragments' client halves draw with (the explorer's FilesTree, FilePanel, MountsTable):
// the workbench's texts, view models, actions, menus, drag and drop, the page's breakpoints.
export {
  DRAG_TYPE,
  dragProps,
  type MenuItem,
  runOn,
  useCoarse,
  useContextMenu,
  useDrop,
  useModel,
  useNarrow,
  useT,
} from "./workbench.js";
