---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
---

A fragment shows something in a slot of other fragments' views: `filling(Command, { slot, args })`, as it adds an item to another's menu.

- `args` gives the command's arguments for one view, from its params, or `undefined` for nothing there. It is asked each time the view loads.
- Each filling is a slot of its own, so the rules of a text's calls hold: only commands with `access: "read"` that declare `embed` run, as the member who reads, and never inside themselves.
- `BELOW_FILE` (`@statewalker/system.files/api`) is the slot under a file in its editor. An editor of your own offers it with `slots: { [BELOW_FILE]: { many: true } }` and `slot("below", BELOW_FILE)`.
- A command shown in a text may declare `embedIn`, the name of its argument that takes the address of the file the text is in where the text leaves it out.
