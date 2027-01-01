---
"@statewalker/core.host": patch
---

Folders and storages mounted by several applications of one user at the same time are all kept.

- Two applications that mounted, moved or unmounted one of their user's storages at the same moment overwrote each other's change: a mount was lost, or came back. So did two that changed different things of one mount, its title and its place.
- An application that changes its user's mounts now also shows those another application of theirs added or removed meanwhile; it missed them until it started again.
