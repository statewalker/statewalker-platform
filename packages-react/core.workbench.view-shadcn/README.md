# @statewalker/core.workbench.view-shadcn

The platform's page: the workbench chrome (menu bar, status bar, activity bar, dialogs, notifications with their actions, settings, the vault's password or passkey), DockView or the phone stack, the files components and the transports to the app runtime, drawn with `@statewalker/webrun-views-react` and shadcn/ui. An application's page entry calls `startPage`.

## Provides

- `startPage(options)`: connects to the app runtime (creating it when it does not exist), serves this browser's storages to it, and draws every surface its view hub sends; its header shows the running application's brand (`branding.title` and `accent`, from the runtime's `describe`), and it opens the application's initial `layout` (each view's command, in its dock area) before drawing the dock (statewalker-platform#340). Options: `base`, `runtime`, `application`, `onCreate` (a new runtime's first data), `homeProject`, `afterStart`; both hooks get a `PageStart` (`rt`, `run`, `hasOpfs`, `application`).
- A layout per device mode (desktop, tablet, phone): DockView's arrangement, or the phone's tab in front, kept in this browser per runtime and mode, and restored with only the surfaces still open (`src/layouts.ts`).
- `pageRegistry`: the page's components (the basic types, the workbench's own surfaces and settings dialog, A2UI) and those the fragments' client halves add.
- `configurePage`, re-exported from `@statewalker/core.page.browser`.
- What client halves draw with: `useT`, `useModel`, `runOn`, `useContextMenu`, `MenuItem`, `useDrop`, `DRAG_TYPE`, `dragProps`, `useNarrow`, `useCoarse`.

## Requires

- `@statewalker/core.page.browser` (the page's runtime: host, `run`, storages, vault), `@statewalker/core.host.browser` (picked folders), `@statewalker/core.kernel` (`./a2ui`, the messages; `./client`, the client half's contract).
- `@statewalker/system.workbench` (the surfaces it draws: the workbench, its settings dialog, and the member's own dialogs, `workbench-dialogs-…`).
- `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views`, `@statewalker/webrun-views-react`, `dockview-react`; React and React DOM as peers.
- A browser.

## Use

An application's page is its `web/index.html`, its `web/styles.css` (Tailwind, scanning this package and the fragments) and a `web/main.tsx`:

```ts
import { startPage } from "@statewalker/core.workbench.view-shadcn";

startPage({ base: new URL(".", import.meta.url), runtime: "alice/files", application: "files" });
```

## Test

`tests/registry.test.tsx`: `pageRegistry` draws the basic types and the platform's, registers a client half's React component and what it says of its surfaces, adds a component a client half defines, and draws A2UI. `pnpm test`.
