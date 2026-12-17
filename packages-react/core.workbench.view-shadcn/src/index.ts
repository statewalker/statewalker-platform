// The platform's page: the workbench chrome (menu bar, dialogs, notifications, settings), DockView
// or the phone stack, the files components, and the transports to the app runtime, drawn with
// @statewalker/webrun-views-react and shadcn/ui. An application's page entry calls `startPage`.

export { configurePage } from "@statewalker/core.page.browser";
export { pageRegistry } from "./components.js";
export { type PageOptions, type PageStart, startPage } from "./page.js";
