---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

A command may carry labels, all optional: `description`, `categories`, `tags` (groups in a dot hierarchy, `files.organize`) and `keywords`. `declare(ID).command`, `commandToken`, `command(...)` and the registry's `Command` have them; `labelsOf`, `isTag`, `isUnderTag` and `commandCard` read them; `registry.commandsFor(principal)` lists the commands a principal may ask for, and `registry.revision` grows when a command is added. An MCP client gets a command's `description`, its title when it has none.
