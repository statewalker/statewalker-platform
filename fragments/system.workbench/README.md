# @statewalker/system.workbench

The workbench core fragment (id `system.workbench`): the workbench and settings view objects, dialogs and notifications commands ask through the `Workbench` adapter, the theme and the language picker.

## Provides

- The adapter `Workbench` (`system.workbench/api`, per workspace): `ask(dialog)` (shown to every connection, the first answer wins, dialogs queue; "unavailable" when no connection can see it), `notify(level, message, { actions, user })` (each action a button running a command, as a menu item does): a text with no `user` shows on every connection (a notice of the runtime's, the last 20 kept); with `user`, on that member's own pages alone; a function (`MemberText`: given each `Member` served now, their `user` and `sees(uri)` under every token their connections hold, the narrowest winning) gives each member their own text, or nothing, on their own pages alone (each member's last 20 kept; statewalker-platform#415), `focus(surfaceId)`, `active`, `onActive(listener)`; a dialog's `answeredBy` names the user who alone sees and answers it (an approval of a call that runs as them, an agent's question in their turn): it shows in their own dialogs view, never on another member's page, and anyone else naming it is told it does not exist (statewalker-platform#328); the types `DialogSpec`, `DialogInput`, `DialogChoice`, `DialogAnswer`, `NotificationAction`, `Member`, `MemberText`, `NotifyOptions`.
- Commands: `system.workbench/show`, `/settings`, `/set-setting` (`key`, `value`, `scope` `workspace` or `user`; every open view reloads), `/set-language`, `/toggle-theme`, `/notify` (no actions: a button runs a command as whoever clicks it, so only a fragment adds them).
- View objects `workbench` and `settings` (`WORKBENCH_VIEW`, `SETTINGS_VIEW`), of the view types `system.workbench/workbench` and `system.workbench/settings`, drawn by the page as `Workbench` and `SettingsDialog`; and one member's dialogs and notifications, `dialogsView(user)` (`workbench-dialogs-<user>`, `params.user`, so the runtime serves it to that member alone; its actions `answer`, `run` a notification's button as the member, its failure theirs alone, `dismiss` one of theirs), of the view type `system.workbench/dialogs`, drawn by the page as `WorkbenchDialog` and toasts.
- The settings group `appearance` and the setting `system.workbench/theme` (`light` or `dark`, set in the User scope).
- Two bars other fragments put `menu()` items in: `STATUSBAR` (`system.workbench/statusbar`, buttons at the page's foot, at the item's `align` end, an item with `when` only while one of those surfaces is in front) and `ACTIVITYBAR` (`system.workbench/activitybar`, icon buttons at the page's side). The workbench view's `menus` carries them as `status` and `activity`.
- Menus: View › Toggle Dark Mode, View › Display Language… (the asset `language.svg`; each sidecar gives its own badge), View › Settings (`Ctrl+,`).
- No client half: `@statewalker/core.workbench.view-shadcn` draws its surfaces.

## Requires

- `@statewalker/core.kernel` (the fragment format, `Views`, `Settings`).
- `@statewalker/system.l10n` (`L10n`, `LOCALE_SETTING`).
- The tokens in its `requires`: `Views`, `Settings`, `L10n`.

## Use

```ts
import { Workbench } from "@statewalker/system.workbench/api";

const { choice } = await workspace.require(Workbench).ask({ title: "Delete?", choices: [/* … */] });
```

A fragment lists `Workbench` in its `requires` to ask and notify; it adds menu items with `menu()` from `@statewalker/core.kernel`, and the workbench shows them.

## Test

`tests/workbench.test.ts`: the fragment and its api, every command and setting the api names is under the fragment. `tests/notify.test.ts`, on the test application (`tests/app.ts`: this fragment, system.l10n and a notifying test fragment, alice the owner, bob an editor): a text to everyone on every page, one to a member on theirs alone, one per member to each who sees and none to who does not, a member's button run as them, its failure told to them alone, and closing theirs alone. Dialogs, settings and the language run in apps/files' and apps/notes' tests (`editors.test.ts`; `notes.test.ts`, `lifecycle.test.ts`). `pnpm test`.
