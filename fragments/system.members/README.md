# @statewalker/system.members

Shows who may use a workspace and lets its owners change it: a Team view with each person's role
and whether they are here now, where an owner adds someone, switches their role or takes their
access back. On a host that allows it, an owner also invites new people with a link, and follows
what became of each invite. The access list and the invites' records are the app runtime's own;
this fragment stores nothing.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.members/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | Team | read |  |  |
| `set-role` | Give a role | admin |  | `fixed`, `self`, `unknown` |
| `remove` | Remove from the team | admin |  | `fixed`, `self`, `not-found` |
| `leave` | Leave this workspace | read |  | `fixed` |
| `show` | Team | read |  |  |
| `invitations` | Invitations | admin |  |  |
| `cancel-invitation` | Cancel an invite | admin |  |  |
| `show-invitations` | Invitations | admin |  |  |

**View types**

`system.members/team`, `system.members/invitations`

**Menu items and keys**

- View: Team (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `InviteSomeone`, `InvitationsPanel`.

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
- `invitations` lists the invites made here with their state; `cancel-invitation` (`{ id }`) ends one
  that waits. No command makes an invite or tells its link: the client half's dialog asks the host
  for it (`makeInvite`) and shows it once. It is offered only where the host has `AUTH_INVITES`.
- No command is exposed to agents, and the runtime refuses an agent's token for these changes.
- The Team view is one per member (`params.user`), A2UI but for the Invite button. It reloads when the list changes,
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
- `tests/client.test.tsx` (jsdom): the invite's dialog and the Invitations view.
- `packages/core.host.node/tests/invites.test.ts`: invites on the host, from the link to the role.
- `tests/contract.test.ts`: the commands, their access and that no agent gets one.
  `tests/l10n.test.ts`: the sidecar.
- `packages/core.host.node/tests/members-adapter.test.ts`: the runtime's `Members` itself.
- In Chromium: the template application's `browser` run opens the Team view.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/chat`](../../apps/chat), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research), [`apps/template`](../../apps/template).
<!-- layer:end -->
