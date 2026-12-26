---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.agents": minor
"@statewalker/system.workbench": patch
---

What a command answers can be shown in a view, not only the views commands open.

- `resultView(Command, { components, load })` contributes how a command's answer is drawn. A command run with a target that opens no view shows its answer there, with that view or, without one, as a plain table.
- `ViewsApi.show({ command, args, result, caller }, target)` shows an answer kept from before without running the command again. It is new and optional.
- An answer over 256 KiB is not drawn: a line says so.
- The shell exports `Slot` and `useInSlot`, for a client component that places a view's slots itself.
- `AgentEvent.tool` says which tool's call or answer an event is (its id, or the approval it waited on, and its name), beside the text.
