# @statewalker/system.workbench

The workbench every application's page shows: the menu bar, the status and activity bars, the settings dialog, and the dialogs and notifications that commands raise through the `Workbench` adapter, with the theme and the language picker. A fragment uses it to ask the user something or tell them something, and to put its items in the bars.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.workbench/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `show` | Show the workbench | write |  |
| `settings` | Settings | write |  |
| `set-setting` | Set a setting | write |  |
| `notify` | Notify | write |  |
| `toggle-theme` | Toggle dark mode | write |  |
| `set-language` | Set the display language | write |  |

**View types**

`system.workbench/workbench`, `system.workbench/dialogs`, `system.workbench/settings`

**Menu items and keys**

- View: Display Language… (`set-language`); Toggle Dark Mode (`toggle-theme`); Settings (`settings`, key `Ctrl+,`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/api` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.workbench/theme` | `"light"` | Theme (choice, group `appearance`) |

**Halves**

- Assets: `language.svg`.

**Requires**

`runtime/views` (adapter), `runtime/settings` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- The adapter `Workbench` (`@statewalker/system.workbench/api`, per workspace): `ask(dialog)` (shown to every connection, the first answer wins, dialogs queue; "unavailable" when no connection can see it), `notify(level, message, { actions, user })` (each action a button running a command, as a menu item does): a text with no `user` shows on every connection (a notice of the runtime's, the last 20 kept); with `user`, on that member's own pages alone; a function (`MemberText`: given each `Member` served now, their `user` and `sees(uri)` under every token their connections hold, the narrowest winning) gives each member their own text, or nothing, on their own pages alone (each member's last 20 kept), `focus(surfaceId)`, `active`, `onActive(listener)`. A dialog's `answeredBy` names the user who alone sees and answers it (an approval of a call that runs as them, an agent's question in their turn): it shows in their own dialogs view, never on another member's page, and anyone else naming it is told it does not exist. The types `DialogSpec`, `DialogInput`, `DialogChoice`, `DialogAnswer`, `NotificationAction`, `Member`, `MemberText`, `NotifyOptions`.
- `SetSetting` (`key`, `value`, `scope` `workspace` or `user`; a `value` of null resets it) writes a setting, the user scope authorized against the caller's token, and reloads every open view. `SetLanguage` sets the interface language (the user scope unless told), or asks it in a dialog; `ToggleTheme` switches light and dark for the user. `Notify` takes no actions: a button runs a command as whoever clicks it, so only a fragment's own code adds them.
- View objects `workbench` and `settings` (`WORKBENCH_VIEW`, `SETTINGS_VIEW`), drawn by the page as `Workbench` and `SettingsDialog`; and one member's dialogs and notifications, `dialogsView(user)` (`workbench-dialogs-<user>`, served to that member alone; its actions `answer`, `run` a notification's button as the member, its failure theirs alone, and `dismiss` one of theirs), drawn as `WorkbenchDialog` and toasts.
- The settings group `appearance` and the setting `system.workbench/theme`, set in the User scope.
- Two bars other fragments put `menu()` items in: `STATUSBAR` (buttons at the page's foot, at the item's `align` end; an item with `when` only while one of those surfaces is in front) and `ACTIVITYBAR` (icon buttons at the page's side). The workbench view's `menus` carries them as `status` and `activity`.
- The badge on View › Display Language… is the asset `language.svg`; each language sidecar gives its own.
- No client half: `@statewalker/core.workbench.view-shadcn` draws its surfaces.

## Requires

- `@statewalker/core.kernel` (the fragment format; the runtime's `Views` and `Settings`).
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

Every application includes it by listing `system.workbench` in `Application.fragments`. A fragment lists `Workbench` in its `requires` to ask and notify (`workspace.require(Workbench).ask({ title, choices })`), and adds menu items with `menu()` from `@statewalker/core.kernel`.

## Test

- `tests/workbench.test.ts` (Node): the fragment and its api; every command and setting the api names is under the fragment's id.
- `tests/notify.test.ts`, on the test application (`tests/app.ts`: this fragment, system.l10n and a notifying test fragment, alice the owner, bob an editor): a text to everyone on every page, one to a member on theirs alone, one per member to each who sees and none to who does not, a member's button run as them, its failure told to them alone, and closing theirs alone.
- `tests/messages.test.ts`: an application's `messages` reword the page's texts on the workbench view, in the user's language; one that would reword the vault's texts is refused (statewalker/statewalker-root#916).

Dialogs, settings and the language run in the applications' tests: `apps/files/tests/editors.test.ts`, `apps/notes/tests/notes.test.ts` and `lifecycle.test.ts`. `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 6 of 8: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`system.l10n`](../system.l10n).
- Used by: [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.fsm-process`](../org.statewalker.fsm-process), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.peershare`](../org.statewalker.peershare), [`org.statewalker.sandbox`](../org.statewalker.sandbox), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.s3`](../system.s3), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
