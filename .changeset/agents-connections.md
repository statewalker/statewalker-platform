---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": patch
---

An agent reaches the outside services that its conversation was given, and no other: `withConnections(token, ids)` (`@statewalker/core.sdk/access/tokens`) narrows its token, and a command of a service asks `mayConnect(agent, id)` (`@statewalker/core.sdk/access`). `principal().agent` then also names the connections, which change as the conversation goes on: show the name by `agentOf`, and keep things under `sameAgentAs`. An agent sees and cancels the jobs it started whatever its connections are by now. The tag `SENDS_OUT` marks a command whose arguments leave the application: once a conversation has read restricted data, such a call asks its person first.
