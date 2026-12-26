---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

`ViewType.readerActions` names the actions a member who only reads (a viewer) may run on a view of their own (`params.user`). They run as that member, so each command still checks their access. Every other action stays refused to them, and so does any action on a view that others share.
