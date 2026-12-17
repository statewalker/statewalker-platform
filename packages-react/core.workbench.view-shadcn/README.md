# @statewalker/core.workbench.view-shadcn

The platform's page: the workbench chrome (menu bar, dialogs, notifications, settings), DockView or the phone stack, the files components and the transports to the app runtime, drawn with @statewalker/webrun-views-react and shadcn/ui. An application's page entry calls `startPage`.

Split out of `apps/platform-model/web`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S11). An application's page is its `web/index.html`, its `web/styles.css` (Tailwind, scanning this package and the fragments) and a `web/main.tsx` that calls `startPage({ base, runtime, application, seed })`.
