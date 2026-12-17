// The platform's page renderer: the workbench chrome (menu bar, dialogs, notifications, settings),
// DockView or the phone stack, and the components fragments' client halves give, drawn with
// @statewalker/webrun-views-react and shadcn/ui over @statewalker/core.page.browser (transports,
// storages, vault). An application's page entry calls `startPage`.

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
