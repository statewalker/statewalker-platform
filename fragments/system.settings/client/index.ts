// The client half of system.settings: the settings view and dialog (React), the props a
// category's view gets, and the fragment's client module the host resolves its own references
// (`./index.js`) to.

export type { CategorySecrets } from "../src/index.js";
export * from "./settings-view.js";
export type { SettingsCategoryProps } from "./settings-window.js";
