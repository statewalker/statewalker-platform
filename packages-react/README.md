# packages-react

React packages of the platform: the shell (`dockview-react`, shadcn, Tailwind v4), views and the A2UI renderer. Only here may code import React; `packages/` stays UI-free, and its lint fails any React import there.

The six core React packages (`ui.view.react`, `ui.view.shadcn`, `shell.view.react`, `render.view.react`, `settings.view.react`, `inline.view.react`) came from statewalker-shell-react (statewalker/statewalker-root#245) with their published names and versions. All but `ui.view.shadcn` belong to the 0.9 shell line that `apps/platform-model` replaces, and moved to `packages-attic/` (statewalker/statewalker-root#760). The views of integration fragments (explorer, MIME viewers, workspace, web app, AI configuration) stay in statewalker-shell-react for now.

`files.view.react` holds the files views of `apps/files` (the explorer's tree, the file panel, the file properties) as components over `@statewalker/files.core`, with no client API: the files fragment wraps them with its commands, menus and workbench panels (statewalker/statewalker-root#627).
