---
"@statewalker/system.agents": minor
"@statewalker/core.ui.view-shadcn": minor
---

A chat's view has a Stop button while a turn runs. It stops that chat's turn alone, through the new command `StopSession`: `StopTurn` and the `Agents` adapter's `stop` take an optional `thread`, without which they stop the member's latest turn, as before. The icon `square` joins the kit's.
