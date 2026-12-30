---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.agents": minor
"@statewalker/system.jobs": patch
"@statewalker/system.fragments": patch
---

An agent can be held to chosen files: `withinFiles(token, files)` (`@statewalker/core.sdk/access/tokens`) narrows a token so that every other file is hidden from it, in commands, searches, the agent's file tools and shell, and the jobs it starts. `principal().agent` then also names the files; `agentOf` (`@statewalker/core.sdk/access`) gives the agent's name.
