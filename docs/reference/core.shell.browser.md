---
description: "How the page starts, its address, branding, layouts, languages, the connection and the vault."
---

# core.shell.browser reference

The detail behind [`@statewalker/core.shell.browser`](../../packages/core.shell.browser/README.md).

## How the page starts

1. It reads the address and connects to the runtime, creating it when it does not exist. `onCreate` then runs once.
2. It lends the runtime the storages that only this browser has: its private storage and picked folders.
3. It loads the client halves of the runtime's fragments.
4. It opens the views of the application's `layout` and draws them.
5. `afterStart` runs.

Both hooks get `{ rt, run, hasOpfs, application }`: `run` runs a command, `rt` calls a method of the runtime.

| Address | Meaning |
| --- | --- |
| `#app=<id>` | The application with this [ID](http-api.md#a-persons-applications), when the person may open it. The page writes it there itself |
| `?runtime=<user>/<name>` | Another runtime |
| `?app=<id>` | The application for a new runtime |
| `?host=server`, `?host=browser` | Where the runtime is: on the server, or in this tab. Without it, the page opens where this browser had its last application |
| `?debug=1` | Opens the debug routes of a runtime in this tab |

## Branding

The application's `branding` applies without a build:

| Field | Effect |
| --- | --- |
| `title` | The header and the tab's title |
| `logo` | The mark in the header, one file or `{ light, dark }`. Without it, a mark in the `accent` colour |
| `accent` | The brand's colour, also `--sw-brand-accent`: the page's one accent, on what is chosen, on the main button of a dialog and on the focus. A brand with a `style` may leave it to the style |
| `style` | The named style the page starts from: `paper`, `mono`, `ember` or `aurora` (below). Without it, the platform's own look |
| `favicon` | The tab's icon |
| `tokens` | shadcn/ui's theme variables, for light and dark |
| `fonts` | `sans`, `mono`, `heading` (the titles in a text), `prose` (the text itself) and the stylesheets that load them |
| `shape` | Corners, the lines of icons and the width of a conversation (below) |
| `runtimeBadge` | `false` hides the runtime's id in the header |

### Styles

A style is colours for light and dark, fonts and shapes that go together. An application names one, and gives over it what is its own:

```ts
branding: {
  title: "Nordlys",
  style: "mono",
  accent: "#0f6b5c",
  tokens: {
    light: { sidebar: "#0d3b36", "sidebar-foreground": "#e9f5f2" }, // dark bars, white documents
    dark: {},
  },
  shape: { control: "6px" },
},
```

![A chat and the explorer in Paper, Mono, Ember and Aurora](../diagrams/styles.png)

| Style | Look | Fonts |
| --- | --- | --- |
| `paper` | Warm paper, a serif for what is read, a terracotta accent | Geist, Source Serif 4 |
| `mono` | White or near black, round controls, no colour but the content's | Inter |
| `ember` | Cream and thin lines, small corners, an orange accent | Inter |
| `aurora` | Documents on a sheet over a ground that turns blue, round controls | Google Sans Flex |

The brand's `accent`, `tokens`, `fonts` and `shape` win over the style's, value by value. An `accent` takes the place of the style's on everything that shows it. The build copies the fonts of the styles its applications name to `fonts/` beside the page, and a page loads only those of its own style. Google Sans Flex has no Cyrillic letters: they are drawn in the system's font. Every text of the four styles has a contrast of at least 4.5:1 with its ground, which a test checks; what a brand gives over a style is the brand's to check.

| `shape` | What it changes |
| --- | --- |
| `control` | The corners of buttons |
| `row` | The corners of rows in lists and trees, and of the icon bar's icons |
| `composer` | The corners of the box a chat message is written in, which then holds its buttons |
| `message` | The corners of the person's messages in a chat |
| `tab` | The corners of the names of open files, which are then rounded labels |
| `sheet` | The corners of the documents' area, which is then a sheet on the `ground` |
| `iconStroke` | The width of the icons' lines, in a grid of 24 |
| `textWidth` | The widest a conversation grows |

Beside shadcn/ui's, these tokens are the page's own: `message`, `message-foreground` and `message-border` (a person's own chat messages), `selected` (the row that is chosen), `tabs` (what the names of open files stand on), `ground` (behind the sheet), `canvas` (behind a conversation) and `composer-shadow`.

### A person's own look

The settings (Appearance) hold the theme of each person: light, dark, or as the system, which the page follows while it is open. With `branding.personal` an application also lets a person choose:

| `personal` | What they choose |
| --- | --- |
| `styles: true`, or a list of names | A style in place of the application's colours, fonts and shapes |
| `accent: true` | An accent colour, in place of the application's or the style's |

The application's name, logo and icon stay, and one button goes back to its own look. The choices are settings of the person (`system.workbench/theme`, `style` and `accent`, scope `user`), so they hold on every device of theirs and show at once. The owner's are in their profile, for every workspace of theirs; any other member's are kept in the workspace they choose them in. Nobody sees another's choice, and the workspace's own value is for those who chose nothing. The browser keeps the last ones, and a page loaded again starts in them.

Any accent is drawn as dark (or, in the dark theme, as light) as text needs, and never stronger than the styles' own: a yellow turns brown under white text. The settings say so beside the colour. The build copies the fonts of every style that `personal` offers.

### Bars

The header, the icon bar, the views at the start and below, and the foot draw what is on them in the bars' own colours, whatever class a component uses there (`text-foreground`, `hover:bg-accent`): `sidebar` and `sidebar-foreground`, and `sidebar-muted-foreground`, `sidebar-accent`, `sidebar-selected` (the chosen row, the pressed icon), `sidebar-card` (a box, as the one a message is written in), `sidebar-hover`, `sidebar-raised`, `sidebar-muted`, `sidebar-primary`, `sidebar-destructive`, `sidebar-border` and `sidebar-input`. Those a brand leaves out are the documents' colours. When it gives `sidebar` and `sidebar-foreground` together, the others are made of the two, so that dark bars beside white documents need no more than that.

Files are named relative to the page's build, where `web/assets/` is copied as `assets/`. An application may also restyle the page in its own `web/styles.css`.

The page never shows the platform's name. These identifiers keep it, because changing them would lose data or break peers: the header `x-statewalker-peer`, the storage keys `statewalker.layout:…`, the label in the vault's key derivation, and the drag type `application/x-statewalker-files`.

## The assistant's page

An application says how its page is arranged (`frame`). In the `workbench`, the default, the page has a header with its menus, a bar of icons, views around the documents and a foot. In the `assistant` a person talks in the middle of the page:

- **A column** at the start holds everything by its name: what one starts with, the views, the lists the layout puts there (`zone: "column"`, the last chats), the other views, the settings and the person. The menus are one button beside the application's name. The column folds to its icons, and this browser remembers it. The views that are open at the start in the workbench wait behind their names here.
- **The conversation** is alone in the middle. Its name stands over it, and the other chats are in the column's list, not in tabs.
- **What it opens** (a file, a report) shows beside it. The next file goes over the last one, the next chat over the chat.
- **A page to start with** shows while nothing was said: the brand's `greeting` (one text, or one per language) or the chat's own words, where to write, and what to ask.
- **On a phone** the column is a drawer behind the first button of the header.

A fragment works in both. Three things tell the page more about it:

| What | Effect |
| --- | --- |
| A menu item in `STARTBAR` (`@statewalker/system.workbench/api`) | A row at the top of the column, "New Chat" |
| `listed: true` in a client half's `renderer.surface({ match, listed })` | A view another view lists: it opens in the middle, without a tab while another is in front |
| `useInColumn()`, `useListedInFront()` | Whether a component is drawn in the column, where it lists names alone, and which listed view is on show |

`pageFrame()` and `pageGreeting(locale)` give the frame and the greeting to a component that starts a conversation. The styles name the frame on the page as `data-sw-frame`.

## Tabs of files

A file's editor is one view object, which every page may show. Each page has its own tabs, and a tab shows one file at a time:

- A link followed in a file opens in the same tab, at the section it names after its `#` (`openFile(uri, { place: { section } })`: the runtime tells where that section is). Back and Forward go through what the tab showed. Ctrl+click opens a new tab. A client half's component opens a file this way with `context.open(uri, { newTab })`.
- A file opened from the explorer or a menu comes to the front in the tab that shows it, or in a new one, on the page that asked. A call that comes from no page (an agent's) opens it on every page of its member.
- The page tells the runtime which editors it shows (`system.workbench/page-tabs`). The last page to close a file's tab closes its editor, which first saves what was typed. A page that closes says so, and is waited for a minute, since it may be loading again. One that only lost its connection keeps its editors open: what was typed there may still come. An editor that asks which text to keep, the typed one or the one written elsewhere, stays open until that is answered.
- A moved file stays in its tab. A deleted one leaves it.

The tabs are kept in `sessionStorage` for the window, so a page loaded again has them, and in `localStorage` for a new window. The arrangement is kept the same way.

## Layouts

On a desktop and a tablet the views are panels in DockView; on a phone the files are a stack of tabs, and the views of the sides are in drawers (`phonePlace` in `src/shell/phone.tsx`: a view's own wish, else its layout's zone, else its client half's). The arrangement, with the sides folded (`src/shell/sides.ts`), is kept in this browser, separately for each runtime, kind of device and text direction. After a reload, only views that are still open come back.

A view opens in its area: the one the layout names (an area, or a `place` as a view type gives one: beside another view, floating, with a size), otherwise the one its component asks for, otherwise `main`. The areas are `main`, the centre; `side`, at its start; `aside`, at its end; `below`, under it. Outside the centre an area shows one view at a time, and each of its views has an icon in the bar at the page's start. The views the layout opens in `aside` and `below` start closed. The centre is always there: with no document open it says what shows in it, and the sides keep their sizes. A view in the main area can ask to open beside the editors (`"end"`) or `"below"`.

A view opens where the person last moved the views of its type, else where the application's layout puts it, else where its view type would like it (`place`: a zone, a floating window or a side of another view), else in its client half's zone, else in the centre. When several views of a layout share a place, the first is in front and the others are tabs behind it. `place` is explained in the guide's [views chapter](../guide/05-views-and-a2ui.md#where-a-view-opens).

A tab's menu moves its view: to the left, the centre or the right, below, into a floating window, or back to where it would open by itself (Reset location). It opens by the tab's button, a right click on the tab or on the view's icon in the bar, or the menu key or Shift+F10 on the tab. The choice is kept in this browser, per runtime, view type and device mode; an editor's isn't, since moving one file is no wish for the others. Moving a view never closes it.

Two views may be a pair, side by side (`opposite` in their `SurfaceInfo`: the file panes). A file opened from one (`openOpposite`) shows over the other, in place of the file opened from it before, and the keys stay where they were; Escape in the file goes back to the view it was opened from. When the other is closed, the centre splits on its side. A file opened from elsewhere goes opposite the one of the pair last used. On a phone, Back in such a file returns to that view.

A person can also take a view out of the dock into a floating window by dragging its tab with Shift held, and drag its tab back into the dock. A window is moved by its title row, whose button puts it back in the page. Floating windows stay inside the dock, under dialogs and menus, and come back after a reload. A view that shows an embedded page says so (`embeds` in its `SurfaceInfo`), so the page is not loaded again when the view moves.

## Languages and direction

The page's language and direction follow the user's language at once. In a right-to-left language the side areas change sides, and menus and arrow keys follow. DockView's own tab bar stays left to right, because its dragging does not work the other way; each tab's title and each panel's content have the right direction.

## Notifications

A notification shows for six seconds, then stays in the list behind the bell in the header. The bell counts those that came since the list was last opened. The list is kept in this browser, for 30 days and at most 100. A notification's buttons are there only while the runtime still holds it (its last 20).

## What a component can use

| Name | Does |
| --- | --- |
| `openOpposite`, `closeOpposite`, `showOpposite`, `goOpposite` | For a view of a pair: opens a file over the opposite one, closes it, brings the view it covers to the front, gives the keys to what shows there |
| `useModel` | Reads a view's data and follows its changes |
| `useViewState` | `useState` whose value a view drawn again starts from, on this page and the member's others |
| `useInstanceState` | The view's state itself (`InstanceState`): what is read when it is stored |
| `useT` | Translates a text |
| `runOn` | Runs an action of a view. For a command, use `run` of `./connection` |
| `useContextMenu`, `MenuItem` | Opens a resource's menu |
| `useDrop`, `dragProps`, `DRAG_TYPE` | Drags files between views; with `onFiles`, a view takes files of the computer too |
| `droppedFiles` | The files and folders of a drop from the computer, each file with its path. The page refuses such a drop where no view takes it, or the browser would open the file in its place |
| `TitleTools` | Draws a view's own buttons in the title row of its side, or where it stands when its row shows tabs |
| `useNarrow`, `useCoarse` | Whether the view is small, and whether the pointer is a finger |
| `CopyValue` | Draws a value with its Copy button, as A2UI's `CopyText` does |
| `pageRegistry` | Registers components, from a client half's `activate` |

## What the browser keeps

**File > Settings > Data kept in this browser** shows what the page's address keeps in this browser, grouped by what clearing it costs. It covers every application opened from the same address, because they share the space.

| Part | Where | Once cleared |
| --- | --- | --- |
| Files | Private file system, `pm-…` | Lost |
| Applications that run in the tab | The rest of the private file system | Lost |
| Page settings | `localStorage` | Back to the defaults |
| Other data | IndexedDB and caches: the browser gives only their total size | May be lost |
| Access to picked folders | IndexedDB | The person picks each folder again |
| Vault passkeys | `localStorage` | The vault asks for its password |

The person can ask the browser not to clear this data on its own, and save a copy of the files into a new folder. The copy needs a browser that can pick folders, such as Chrome or Edge. The runtime learns nothing of all this.

## The connection: `./connection`

| Name | Does |
| --- | --- |
| `run(Command, args)` | Runs a command |
| `rt(method, …args)`, `call(kind, name, method, …args)` | Calls a public method of the page's runtime, or of another |
| `content` | Reads and writes a file's bytes |
| `connect(…)` | Opens a WebSocket to the runtime |
| `pageLink` | How the page's connections stand (`connected`, `connecting`, `offline`), and `retry()`. A connection that closes is opened again until it answers |
| `narrow(code, params)` | A link that may do less than the page: its token is narrowed by a rule. `revoke()` ends it. Give one to code you do not trust |
| `servePageStorages`, `pageStorages`, `grantFolder` | The storages of this browser, and the permission for a picked folder |
| `runPageItem` | The part of a menu item that needs a page: choosing files to upload, saving a download, copying to the clipboard |
| `configurePage`, `HOST`, `RUNTIME`, `APPLICATION`, `BASE` | The page's settings. `startPage` calls `configurePage` for you |

A failed command throws a `CommandFailure` with `code` and `data`.

## The vault: `./vault`

A vault has a random key that seals the user's secrets. That key is itself sealed with the user's password. The profile stores the sealed parts; the open key stays in the page's memory.

| Name | Does |
| --- | --- |
| `createVault(password)` | A new vault: `header` to store, `key` to keep in memory |
| `unlockVault(header, password)` | The key, or an error for a wrong password |
| `seal(key, value)`, `unseal(key, sealed)` | Seals and opens a value |
| `addPasskey`, `unlockWithPasskey`, `passkeyStore`, `webauthnPrf` | A passkey of this device that opens the vault too. What it needs is kept in this browser only, so another device still asks for the password |
| `vaultAgent(ask)` | Answers the runtime's requests, asking the person once |
| `pageVault`, `vaultPrompts` | The page's own agent, and the dialogs it opens |

Cryptography: AES-GCM for values, PBKDF2 with SHA-256 for the password, and WebAuthn's PRF extension for passkeys.
