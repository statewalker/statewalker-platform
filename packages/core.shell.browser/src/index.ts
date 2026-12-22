// @statewalker/core.shell.browser: the platform's shell in a browser page: the workbench chrome
// (menu bar, dialogs, notifications, settings), DockView or the phone stack, and the components
// fragments' client halves give, drawn with @statewalker/webrun-views-react and shadcn/ui
// (./shell). It draws on two React-free parts, each an entry of its own: ./connection (how a page
// reaches its app runtime, and the storages it serves) and ./vault (the vault's client half).
// An application's page entry calls `startPage`.

export { configurePage } from "./connection/index.js";
export * from "./shell/index.js";
