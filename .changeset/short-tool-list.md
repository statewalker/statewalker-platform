---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

An MCP client can get a short tool list: `AgentGate.tools` says which commands are tools of their own, and the tool `run_command` runs the others by their id, under their own access and approvals. A client chooses in the address (`/mcp?tools=all`, `/mcp?tools=find`), and `AgentGate.instructions` is told its choice.
