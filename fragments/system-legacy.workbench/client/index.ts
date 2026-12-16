// The client half of system.workbench (React): the workbench rendered as one dockview. Its
// prebuilt CSS is `@statewalker/system-legacy.workbench/client.css`, the token values `theme.css`.
export type { OpenView, ViewPanel } from "../src/index.js";
export { Icon, WORKBENCH_ICONS } from "./icons.js";
export {
  type KeyboardShortcutsProps,
  KeyboardShortcutsSettings,
  workbenchSettingsModule,
} from "./keyboard-shortcuts.js";
export { WorkbenchView } from "./workbench-view.js";
