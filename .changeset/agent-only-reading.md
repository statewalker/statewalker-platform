---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.agents": minor
---

An agent can be held to reading: `onlyReading(token)` (`@statewalker/core.sdk/access/tokens`) narrows a token so that nothing is written with it, by a command, the agent's file tools and shell, or the jobs it starts, whatever its user may do. `agentOf(principal().agent).reads` says so. A conversation whose agent only reads has a harness workspace of its own, so another conversation of the same member that writes meanwhile gives it nothing.
