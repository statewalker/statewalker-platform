---
"@statewalker/system.agents": minor
---

A turn's host may keep the files its agent changes apart: `AgentTurnHost.files(base)` answers the files of the turn, in the harness mode `DRAFT_MODE`, in which nothing is asked about files. Each call back of the harness is answered by the turn of the session that asks, and an approval names what waits (`action`). It needs `@statewalker/ai-host-do` 0.10.
