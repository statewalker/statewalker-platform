---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
---

A tool's call is an agent's act, also when its MCP client holds the person's own token: `byAgent(scope)` tells it, through nested commands too. Where no policy (`AgentGate`) asks about agents' calls, an agent's `confirm: false` is not taken: the command asks the person, and when nobody is there to answer, it fails, changes nothing and says what to do next. Deleting for good asks for every agent, and so does replacing files by a copy or a move (`agentMay`).
