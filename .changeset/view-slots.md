---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.jobs": patch
---

A view can hold what other commands show.

- A view type declares `slots`, drawn with the `slot(id, name)` builder. `ctx.runtime.run(Command, args, { target: { slot, in: viewId } })` shows the command's view there, as a copy of its own; the command needs no change when it opens its view with `ctx.get(Views).open` and returns the id that gives. A target may also be a place on the page.
- The runtime records what is in what: the same call or view is not shown inside itself, views go 3 slots deep, and an outermost view holds 20. A link stands for what is not shown.
- `CommandScope` has `target` and `within`; `ViewsApi.open` takes the call's place, and `ViewsApi.admit` is new and optional.
- `ViewsApi.update(id, fields, { copies: true })` reaches a view's copies in slots too. Within a call with a target, `ctx.get(Views)` takes the id the call gave its view for the copy's: a subscription that outlives the call uses `workspace.require(Views)`.
- The commands that open Git, Problems, Comparison, Preview, Versions, Sync and Jobs views answer with the id of the view they opened, in a slot too.
