# packages-react

**The platform model's React packages:** [`core.workbench.view-shadcn`](core.workbench.view-shadcn), the page's renderer (the workbench chrome, DockView or the phone stack, the components fragments' client halves give), and [`ui.view.shadcn`](ui.view.shadcn), the shadcn/ui kit. Both are in the core (statewalker-root ADR minimal-core); the root README's map lists them. The rest of this page describes the packages this folder held before.

React packages of the platform: the shell (`dockview-react`, shadcn, Tailwind v4), views and the A2UI renderer. Only here may code import React; `packages/` stays UI-free, and its lint fails any React import there.

The six core React packages (`ui.view.react`, `ui.view.shadcn`, `shell.view.react`, `render.view.react`, `settings.view.react`, `inline.view.react`) came from statewalker-shell-react (statewalker/statewalker-root#245) with their published names and versions. All but `ui.view.shadcn` belonged to the 0.9 shell line that the platform model (then apps/platform-model) replaced and are deleted; their versions stay on npm (statewalker/statewalker-root#760). The views of integration fragments (explorer, MIME viewers, workspace, web app, AI configuration) stay in statewalker-shell-react for now.
