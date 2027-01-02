# @statewalker/core.shell.browser

The page of an application: its menus, tabs, dialogs, notifications and settings around the views that the fragments provide. An application calls one function, `startPage`, and gets all of it, on a desktop and on a phone, in light and dark, in left-to-right and right-to-left languages, under its own name and colours.

## Provides

| Entry | What you use it for |
| --- | --- |
| `.` | `startPage(options)`, which starts the page. `pageRegistry`, the components views can use. Hooks for the fragments' own React components: `useT` (texts), `useModel` (a view's data), `runOn` (a view's actions), `useViewState` and `useInstanceState` (what a view drawn again starts from), `useWorkedFile` (the file worked in, for a panel that follows it), `PlacedDocument` (a document worked in inside another view, with its own tools), `usePanelTools` (the tools of a panel at the side, in the toolbox and the menu bar while it is in front), `openFile` (opens a file in the tab last worked in, or in a new one, at a place of it: a page, a slide, rows, lines, a section), `showView` (brings an open view to the front and leaves the keys where they are), `useContextMenu`, `useDrop` and `dragProps`, `useNarrow` and `useCoarse` (small and touch screens). `CopyValue`, a value with its Copy button. `openPicker`, the page's dialog to find one thing by typing, and `recentFiles`, the files last opened on this page |
| `./connection` | How a page talks to its runtime, without React: `run`, `call`, `content`, `connect`, `narrow`, `servePageStorages` |
| `./vault` | The user's vault for secrets, on the page's side: `createVault`, `unlockVault`, `seal`, `unseal`, and passkeys. It needs only Web Crypto, so it works outside a page too |
| `./styles.css` | The page's styles, for the application's Tailwind stylesheet |
| `./styles` | The named styles an application may start from (`STYLES`), and `lookOf`, which lays its brand over one |

### `startPage`

| Option | Meaning |
| --- | --- |
| `base` | Where the page's build is |
| `runtime` | The runtime to open, `<user>/<name>`. It is created when it does not exist |
| `application` | The application it runs |
| `homeProject` | The mount point, such as `notes` in `resource://notes/plan.md`, that is left out of the titles of its files' tabs |
| `onCreate(start)` | Runs once for a new runtime, to give it its first data |
| `afterStart(start)` | Runs each time the page has started |

The page writes the ID of the application it shows into its address (`#app=<id>`), and that address opens it again. Without one, it opens the application this browser had open last. The menu beside the brand lists the person's applications, makes another, renames one, and deletes or leaves it.

Somebody who has no name on the server can press **Start in This Browser**: the application then runs in the page alone, also without a network, and File > Move This Application… takes it to the server later. The menu lists both, those of the server and those in this browser.

The address can choose another runtime or application (`?runtime=`, `?app=`) and where it runs (`?host=server` or `?host=browser`).

[The core.shell.browser reference](../../docs/reference/core.shell.browser.md) covers branding, layouts, the connection and the vault.

## Requires

- A current browser. Storage in the browser and picked folders are used where it has them.
- React and React DOM, installed by the application.
- The [`system.workbench`](../../fragments/system.workbench/README.md) fragment in the application: it describes the menus, bars and dialogs that this package draws.
- `@statewalker/core.ui.view-shadcn` for the components, `@statewalker/webrun-views-react` to draw views, and DockView for the panels.
- Tailwind 4 in the application's build. [`devkit.app.node`](../devkit.app.node/README.md) runs it.

## Use

### An application's page

```ts
// web/main.tsx
import { startPage } from "@statewalker/core.shell.browser";

startPage({
  base: new URL(".", import.meta.url), // the build is beside this module
  runtime: "alice/notes",
  application: "notes",
});
```

```css
/* web/styles.css */
@import "tailwindcss";
@import "@statewalker/core.shell.browser/styles.css";
@source "../../../fragments/org.example.notes/src"; /* where your components use classes */
```

The name, colours and logo come from the application itself:

```ts
export const notes = {
  id: "notes",
  version: "1.0.0",
  title: "Notes",
  fragments: ["system.workbench", "org.example.notes"],
  branding: { title: "Field Notes", accent: "#0f766e", logo: "assets/logo.svg" },
};
```

### A list to choose from

A bar of icons at the page's start has one for each view around the documents: at the start, at the end and below. An icon shows its view, one at a time on each side, and a second press closes the side. What the application's layout opens at the end and below starts closed. The bar's foot has All Views, which finds and opens any other view, and the settings. A button at each end of the header folds a side away and brings it back as wide as it was; the View menu has the same under Appearance, and a view asked for in a folded side opens it. A file's tab has its name, with its folder or project only where two are alike; the tools of the document are over it, in its own tab. A file's editor fills its tab, without padding. The setting `system.workbench/menu-bar` replaces the menu bar with one button that opens the same menus.

An application with `places` has them at the top of the bar, each with its name; under them stand the views of the one in front. The open files stay from one place to the next, and so does whatever stands in the centre and no place names. A view opens in the place that names its command, else in the one in front. This browser remembers, for each place, its views, their sizes and the sides folded away. The View menu has a submenu per place, and All Views says which place each view is in.

When a person opens a file, the Outline (`ShowOutline` of `@statewalker/system.workbench`) comes to the front of its side, without taking the keyboard from the document or the explorer. It stays away:

- once the person closed it or folded its side away, in this browser, until they show it again;
- while they use another panel of that side, the preview for example;
- where less than 480 px would be left to the document, in the assistant's page and on a phone or a tablet;
- for a file that an agent or another person opened, and in a place that does not name `ShowOutline`.

On the other pages that the person has open it waits behind its icon.

On a phone the open files are in front, and the views of the sides open in drawers over them. The bar at the foot has, each with its name, the places of the application, or the explorer, the items of the activity bar, those of the status bar with an icon, the commands and the views of the other side.

Ctrl+P (Cmd+P on a Mac) opens a dialog of the menu bar's commands; after those that hold the text typed come the files, chats and other things of that name, as `FindThings` of `@statewalker/system.workbench` answers. A fragment's client half shows a list of its own in the same dialog. The key of a page item works while the user types, unless the editor uses that key itself:

```ts
import { openPicker } from "@statewalker/core.shell.browser";

renderer.pageItems?.("file", [
  {
    label: ["menu.openRecipe", "Open Recipe…"],
    key: "Ctrl+Shift+R",
    run: () =>
      openPicker({
        title: ["picker.recipes", "Recipes"],
        placeholder: ["picker.findRecipe", "Find a recipe"],
        items: async () => [
          { id: "soup", label: "Soup", choose: { command: "org.example.recipes/show", args: { id: "soup" } } },
        ],
      }),
  },
]);
```

### A command from a component

```ts
import { run } from "@statewalker/core.shell.browser/connection";
import { Greet } from "@statewalker/fragment.hello/api";

const { message } = await run(Greet, { name: "Ada" });
```

### A secret in the vault

```ts
import { createVault, seal, unlockVault, unseal } from "@statewalker/core.shell.browser/vault";

const { header, key } = await createVault("open sesame");
const sealed = await seal(key, { secret: "s3-key" });
// store header and sealed anywhere; neither reveals the secret
await unseal(await unlockVault(header, "open sesame"), sealed); // { secret: "s3-key" }
```

## Architecture

![The page: the shell draws panels, menus, A2UI components and fragments' components in one theme; under it, the vault and the connection work without React; the connection reaches the app runtime over HTTP and A2UI](../../docs/diagrams/core/page.svg)

A view reaches the page as [A2UI](https://a2ui.org/) data. The page registry has a React component for each A2UI component type. A fragment can add its own types from its client half; they are drawn the same way, in the same panels:

![One click: the page sends an action over A2UI, the view object runs a command, the command calls an adapter, the adapter calls the server part over RPC, the server part announces the change, the view object loads again, and every page gets the difference over A2UI](../../docs/diagrams/core/views.svg)


- **The page holds no state of its own.** The runtime sends each view as data, and the page draws it and sends back what the user does. A reload, or a second tab, shows the same thing. Only the arrangement of the panels is kept in the browser.
- **Three layers, one direction.** The shell uses the connection and the vault; the connection uses the vault; neither knows React. A command-line client can use the lower two.
- **Fragments bring their own components.** A fragment's client half registers them in `pageRegistry` when the page loads it; views made of the standard components need none. The half of a fragment installed while the application runs comes with its styles, which apply in that fragment's views alone.
- **The runtime never sees the vault's password.** It stores sealed values and asks the page to open one.

## Test

`pnpm test`, in jsdom:

- **The shell**: where panels open, the page's own tabs of files with their history (`tabs.ts`), layouts kept per device and per direction, menus, the tools and keys of the document worked in, bars, notifications, languages and text direction, styles.
- **The connection**: how it starts the browser host, a narrowed token that runs only what it was given, copying, downloading and uploading.
- **The vault**: the right and the wrong password, passkeys, and asking the user once.
- **Layering**: the connection and the vault never import React.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 4 of 7: the page's connection to its runtime and the React renderer that draws the view objects.

- Builds on: [`core.host`](../core.host), [`core.host.browser`](../core.host.browser), [`core.sdk`](../core.sdk), [`core.ui.view-shadcn`](../core.ui.view-shadcn), [`system.workbench`](../../fragments/system.workbench).
- Used by: [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing), [`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), [`org.statewalker.floor-plan`](../../fragments/org.statewalker.floor-plan), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives), [`org.statewalker.maps`](../../fragments/org.statewalker.maps), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.sql-pages`](../../fragments/org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../../fragments/org.statewalker.sql-tables), [`org.statewalker.transcripts`](../../fragments/org.statewalker.transcripts), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.members`](../../fragments/system.members), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
