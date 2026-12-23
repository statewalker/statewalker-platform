# @statewalker/system.members

Shows who may use a workspace and lets its owners change it: a Team view with each person's role
and whether they are here now, where an owner adds someone, switches their role or takes their
access back. The list is the app runtime's own access list; this fragment stores nothing.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.members/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | Team | read |  |  |
| `set-role` | Give a role | admin |  | `fixed`, `self`, `unknown` |
| `remove` | Remove from the team | admin |  | `fixed`, `self`, `not-found` |
| `show` | Team | read |  |  |

**View types**

`system.members/team`

**Menu items and keys**

- View: Team (`show`)

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `runtime/members` (adapter)
<!-- provides:end -->

- `list` answers the owner, then the others by name: `{ name, role, fixed, here }`. A name is a user
  or a team, since the access list does not tell them apart: someone let in through a team is
  counted under the team's name, which is never `here`.
- `set-role` (`{ name, role }`) lets someone in or changes their role. `remove` (`{ name }`) asks on
  the caller's own page first, unless `confirm` is false, then takes access back at once: pages
  already open are disconnected. Both refuse the workspace's own owner (`fixed`) and the caller
  themselves (`self`).
- No command is exposed to agents, and the runtime refuses an agent's token for these changes.
- The Team view is one per member (`params.user`), all A2UI. It reloads when the list changes,
  whoever changed it, and when someone's page connects or leaves. A member who is not an owner sees
  the same list with no actions.

## Requires

- The runtime's `Members` (the access list) and `Views` (who is connected);
  `@statewalker/system.l10n` (`L10n`) for its texts; `@statewalker/system.workbench` (`Workbench`)
  to ask before removing.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import members from "@statewalker/system.members";
import { ListMembers, RemoveMember, SetRole } from "@statewalker/system.members/api";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, members], { owner: "alice" });
await app.run(SetRole, { name: "bob", role: "editor" });
await app.run(ListMembers);
// { members: [{ name: "alice", role: "owner", fixed: true, here: false },
//             { name: "bob", role: "editor", fixed: false, here: false }] }
await app.run(RemoveMember, { name: "bob", confirm: false }); // { removed: true }
```

An application includes it by listing `system.members` in `Application.fragments`, with
`system.workbench`; its Team view opens from the View menu.

## Test

- `tests/app.test.ts` (Node, its own test application): people let in, changed and taken off,
  across a sleep; each refusal, an agent's included; the owner's view (add, switch, ask, remove);
  a viewer's view, which gains the form when they are made an owner elsewhere, and shows people
  coming and leaving.
- `tests/contract.test.ts`: the commands, their access and that no agent gets one.
  `tests/l10n.test.ts`: the sidecar.
- `packages/core.host.node/tests/members-adapter.test.ts`: the runtime's `Members` itself.
- In Chromium: the template application's `browser` run opens the Team view.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/template`](../../apps/template).
<!-- layer:end -->
