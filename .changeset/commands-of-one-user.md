---
"@statewalker/core.sdk": minor
"@statewalker/core.host": patch
---

Commands that come and go while a runtime runs, and commands of one user.

- `Registry.addCommand` returns a function that takes the command out again.
- `Command.only` names the one user a command is for. `Registry.commands(user)` and `commandsFor(principal)` list it for that user alone; `commands()` without a user leaves it out. Its `run` has to refuse anyone else.
