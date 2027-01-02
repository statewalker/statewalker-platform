# @statewalker/system.workbench

The workbench every application's page shows: the menu bar, the status and activity bars, the settings dialog, and the dialogs and notifications that commands raise through the `Workbench` adapter, with the theme and the language picker. A fragment uses it to ask the user something or tell them something, and to put its items in the bars.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.workbench/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Show the workbench | read |  |  |
| `page-tabs` | A page's tabs | read |  |  |
| `keep-view-state` | Keep a view's state | read |  |  |
| `open-view-states` | The states of the views | read |  |  |
| `set-setting` | Set a setting | write |  |  |
| `notify` | Notify | write |  |  |
| `find-things` | Find Files, Chats and More | read |  |  |
| `toggle-theme` | Toggle Dark Mode | read |  |  |
| `choose-perspective` | Choose a Perspective | read |  |  |
| `place-views` | Place Views | read |  | `too-many` |
| `save-perspective` | Save Perspective | read | agent | `no-such-view`, `too-many`, `not-yours`, `no-such-perspective`, `no-page` |
| `share-perspective` | Share Perspective | write |  | `not-yours` |
| `delete-perspective` | Delete Perspective | read |  | `not-yours` |
| `list-perspectives` | List Perspectives | read | agent |  |
| `set-language` | Display Language… | write |  | `not-a-language`, `no-page` |
| `outline` | Outline | read |  |  |
| `properties` | Properties | read |  |  |
| `settings` | Settings | write |  |  |
| `move-application` | Move This Application… | write |  |  |

**View types**

`system.workbench/workbench`, `system.workbench/dialogs`, `system.workbench/settings`, `system.workbench/appearance`, `system.workbench/browser-data`, `system.workbench/place`, `system.workbench/you`, `system.workbench/use`, `system.workbench/people`, `system.workbench/outline`, `system.workbench/properties`

**Menu items and keys**

- View: Toggle Dark Mode (`toggle-theme`); Display Language… (`set-language`); Outline (`outline`); Properties (`properties`)
- File: Settings (`settings`, key `Ctrl+,`); Move This Application… (`move-application`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/api` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.workbench/theme` | `"light"` | Theme (choice, group `appearance`) |
| `system.workbench/style` | `""` | no |
| `system.workbench/accent` | `""` | no |
| `system.workbench/menu-bar` | `true` | Show the menu bar (boolean, group `appearance`) |

**Halves**

- Assets: `language.svg`.

**Requires**

`runtime/views` (adapter), `runtime/settings` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- The adapter `Workbench` (`@statewalker/system.workbench/api`, per workspace): `ask(dialog)` (shown to every connection, the first answer wins, dialogs queue; "unavailable" when no connection can see it), `notify(level, message, { actions, user })` (each action a button running a command, as a menu item does): a text with no `user` shows on every connection (a notice of the runtime's, the last 20 kept); with `user`, on that member's own pages alone; a function (`MemberText`: given each `Member` served now, their `user` and `sees(uri)` under every token their connections hold, the narrowest winning) gives each member their own text, or nothing, on their own pages alone (each member's last 20 kept), `withdraw(key, user?)` (takes back the one sent with that `key`), `focus(surfaceId, on?)` (on every page, or with `{ user, page }` on that page of that member alone, on every page of theirs without `page`; a file's editor opens there in a tab), `moved(from, to)` (an editor opened again under another address, since its file moved: the tabs that show it follow), `focusOutput(output, { user, page })` (the same for the view a command a page ran names), `active`, `onActive(listener)`, `projectOf(user)` (the project a member works in: that of the file they last brought to the front, or the one they chose since with `workOn(uri, user)`; the change `ProjectChosen` tells the views that follow it). A dialog's `answeredBy` names the user who alone sees and answers it (an approval of a call that runs as them, an agent's question in their turn): it shows in their own dialogs view, never on another member's page, and anyone else naming it is told it does not exist. The types `DialogSpec`, `DialogInput`, `DialogChoice`, `DialogAnswer`, `NotificationAction`, `Member`, `MemberText`, `NotifyOptions`.
- A dialog may show `changes`: lines before and after, those that begin with `- ` and `+ ` marked as taken out and added. The adapter `CallPreview` (on the workspace, provided by any number of fragments) says what a call of one command would change, in that form; an approval shows it instead of the call's arguments.
- `SetSetting` (`key`, `value`, `scope` `workspace` or `user`; a `value` of null resets it) writes a setting, the user scope authorized against the caller's token; the runtime's `Settings` then reloads every open view, since any of them may read it. A key that is not `<fragment id>/<key>` is refused as `invalid-input`. `SetLanguage` sets the interface language (the user scope unless told), or asks it in a dialog; a tag that is none fails `not-a-language`, and with no locale and no page open to ask on it fails `no-page` (an agent gives the locale instead). `ToggleTheme` switches light and dark for whoever runs it. The user scope of the theme, the style and the accent is the caller's own: the owner's profile, or for any other member a value kept in this workspace, which their own view (`look`) alone shows. `Notify` (`level`, `message` of 1 to 2000 characters) takes no actions: a button runs a command as whoever clicks it, so only a fragment's own code adds them.
- View objects `workbench` and `settings` (`WORKBENCH_VIEW`, `SETTINGS_VIEW`), drawn by the page as `Workbench` and `SettingsDialog`; and one member's dialogs and notifications, `dialogsView(user)` (`workbench-dialogs-<user>`, served to that member alone; its actions `answer`, `run` a notification's button as the member, its failure theirs alone, and `dismiss` one of theirs), drawn as `WorkbenchDialog` and toasts.
- The settings group `browser-data`: the view object `browser-data` (`BROWSER_DATA_VIEW`), with no data. The page draws it as `BrowserData`: what its browser keeps, which only it can read.
- `ShowOutline` (View > Outline) opens the member's Outline panel (`outlineView(user)`), with no data. The page draws it as `Outline`: the parts of the document worked in, which its editor gives the page (`InstanceContext.outline` of `@statewalker/core.sdk/client`); choosing one goes there. A document that has pages gives their thumbnails too, in a section of their own. Where the application has this command, the page opens the panel by itself beside a file the person opens.
- The adapter `MoreSettings` (on the workspace, provided by any number of fragments): settings and groups a fragment works out when the settings dialog loads, one per command say, beside those it declares with `setting()`. They are stored and set as any other (`SetSetting`), under the fragment's id; a group whose id extends another's (`agent-policy.files`) nests under it. The assistant's policy per command is made so.
- `offerUndo(ctx, said, command, args)` (`@statewalker/system.workbench/undo`): tells a member that what they removed is gone, with a button that runs the command that brings it back. A removal that can be undone asks nothing first.
- The adapter `Findable` (on the workspace, provided by any number of fragments): what a fragment keeps that is no file (a chat, a todo, a saved answer), found by a text, each with the command that opens it. `FindThings` asks them all as its caller; the Search view and the list of commands (Ctrl+P) show what it answers.
- The adapter `HelpSource` (on the workspace, provided by any number of fragments): what a fragment adds to the help, its pages (Markdown, with the views and commands they explain and the words people look for them with), the groups of the contents and the terms of the vocabulary with their synonyms. The fragment's messages translate them: `help.<id>.title`, `.text` and `.keywords`, `help.groups.<id>`, `help.terms.<id>.term`, `.definition` and `.synonyms`. `system.help` shows them.
- The settings group `appearance` and the setting `system.workbench/theme`, set in the User scope.
- Two bars other fragments put menu items in (`command(Token, run, { menu })`): `STATUSBAR` (buttons at the page's foot, at the item's `align` end; an item with `when` only while one of those surfaces is in front) and `ACTIVITYBAR` (icon buttons at the page's side). The workbench view's `menus` carries them as `status` and `activity`.
- The badge on View › Appearance › Display Language… is the asset `language.svg`; each language sidecar gives its own.
- No client half: `@statewalker/core.shell.browser` draws its surfaces.

## Requires

- `@statewalker/core.sdk` (the fragment format; the runtime's `Views` and `Settings`).
- `@statewalker/system.l10n` (`L10n`, `LOCALE_SETTING`).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { Notify, SetLanguage, ToggleTheme } from "@statewalker/system.workbench/api";

const app = await testApplication([l10n, workbench]);
await app.run(ToggleTheme); // { theme: "dark" }
await app.run(SetLanguage, { locale: "fr-ca" }); // { locale: "fr-CA" }
await app.run(Notify, { message: "Saved" }); // { ok: true }
await app.run(SetLanguage, {}); // throws: no page to ask "Display Language"
```

Every application includes it by listing `system.workbench` in `Application.fragments`. A fragment lists `Workbench` in its `requires` to ask and notify (`ctx.get(Workbench).ask({ title, choices })` in a command or a view's action), and adds menu items with its commands (`command(Token, run, { menu })` from `@statewalker/core.sdk`). The workbench's views reload on the typed changes its adapter announces (`WorkbenchChanged`, `DialogsChanged`).

## Test

- `tests/workbench.test.ts` (Node): the fragment and its api; every command and setting the api names is under the fragment's id.
- `tests/notify.test.ts`, on the test application (`tests/app.ts`: this fragment, system.l10n and a notifying test fragment, alice the owner, bob an editor): a text to everyone on every page, one to a member on theirs alone, one per member to each who sees and none to who does not, a member's button run as them, its failure told to them alone, and closing theirs alone.
- `tests/commands.test.ts`: the commands through the runtime's checks: a refused key, scope, level or message is `invalid-input`; `set-language`'s declared failures keep their code and data, their message in the caller's language; the menu items and keys where they were.
- `tests/contract.test.ts`: every command under the fragment's id, with its title, its output and descriptions; the tokens plain data.
- `tests/messages.test.ts`: an application's `messages` reword the page's texts on the workbench view, in the user's language; one that would reword the vault's texts is refused.

Dialogs, settings and the language run in the applications' tests: `apps/files/tests/editors.test.ts`, `apps/notes/tests/notes.test.ts` and `lifecycle.test.ts`. `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.l10n`](../system.l10n).
- Used by: [`core.shell.browser`](../../packages/core.shell.browser), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.charts`](../org.statewalker.charts), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.document-tools`](../org.statewalker.document-tools), [`org.statewalker.drawing`](../org.statewalker.drawing), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`org.statewalker.floor-plan`](../org.statewalker.floor-plan), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`org.statewalker.fsm-process`](../org.statewalker.fsm-process), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`org.statewalker.map-archives`](../org.statewalker.map-archives), [`org.statewalker.maps`](../org.statewalker.maps), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.matrix`](../org.statewalker.matrix), [`org.statewalker.mcp-servers`](../org.statewalker.mcp-servers), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf`](../org.statewalker.pdf), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`org.statewalker.peershare`](../org.statewalker.peershare), [`org.statewalker.portable-text`](../org.statewalker.portable-text), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.sandbox`](../org.statewalker.sandbox), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.sql-pages`](../org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.svg`](../org.statewalker.svg), [`org.statewalker.todos`](../org.statewalker.todos), [`org.statewalker.transcripts`](../org.statewalker.transcripts), [`org.statewalker.translate`](../org.statewalker.translate), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`org.statewalker.wiki`](../org.statewalker.wiki), [`org.statewalker.workers`](../org.statewalker.workers), [`system.agents`](../system.agents), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.fragments`](../system.fragments), [`system.help`](../system.help), [`system.jobs`](../system.jobs), [`system.members`](../system.members), [`system.peers`](../system.peers), [`system.s3`](../system.s3), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
