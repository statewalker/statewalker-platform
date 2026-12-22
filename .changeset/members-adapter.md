---
"@statewalker/core.host": minor
"@statewalker/core.sdk": minor
"@statewalker/core.ui.view-shadcn": minor
---

`Members` (`runtime/members`): the app runtime's access list for fragments, read by its members, changed by an admin's own token as the runtime's `share` is, and heard when it changes or a member's page connects or leaves. Taking access back (`share` with null, `revoke`) now also ends the view connections it had let in, as it did the events connections. The kit has the icon `users`.
