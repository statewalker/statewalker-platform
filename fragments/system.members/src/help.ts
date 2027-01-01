// What the help says of the people of a workspace and their roles. English here; the other languages
// are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  CancelInvitation,
  INVITATIONS_TYPE,
  LeaveTeam,
  RemoveMember,
  SetRole,
  ShowInvitations,
  ShowTeam,
  TEAM_TYPE,
} from "./api.js";

export const membersHelp: HelpContribution = {
  groups: [{ id: "people", title: "People", order: 5 }],
  topics: [
    {
      id: "invite",
      group: "people",
      order: 10,
      title: "Let somebody in",
      text: `**View › Team** lists who can open this workspace. Only an owner changes the list.

- **Somebody who already signed in here**: type their name in the field at the foot of the list, choose their role and press **Add**.
- **Somebody new**: press **Invite someone**, give them a name and a role, and press **Make the link**. Send the link to that person only: whoever opens it first gets in. It is shown once and works for the days you chose.

**Invitations** lists the links you made, and who answered. A link that waits can be cancelled there.

What each role may do is in [Roles, and taking access back](help:roles).`,
      keywords: [
        "invite",
        "invitation",
        "share",
        "team",
        "member",
        "people",
        "add a person",
        "user",
        "link",
        "access",
      ],
      views: [TEAM_TYPE, INVITATIONS_TYPE],
      commands: [ShowTeam.id, SetRole.id, ShowInvitations.id, CancelInvitation.id],
    },
    {
      id: "roles",
      group: "people",
      order: 20,
      title: "Roles, and taking access back",
      text: `Everybody in a workspace has one role in it:

- A **viewer** reads: files, pages, results. Nothing they do changes them.
- An **editor** changes the content too: writes files, runs builds and scripts.
- An **owner** also decides who is here, the storages and what is installed.

An owner changes a role, or takes access back with **Remove**, in **View › Team**. It counts at once, on pages that are open too, and the person can be added again. What they made stays. Nobody changes their own role: another owner does.

**Leave**, in the same view, gives up your own access.`,
      keywords: [
        "role",
        "owner",
        "editor",
        "viewer",
        "permission",
        "rights",
        "read only",
        "revoke",
        "remove",
        "leave",
      ],
      commands: [SetRole.id, RemoveMember.id, LeaveTeam.id],
    },
  ],
};
