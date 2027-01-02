---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
---

A fragment's server methods can ask how their caller stands on the host: `ctx.standing()` is `"keeper"`, `"person"` or `"visitor"`, for what all users of a host share. The page's shell has `useSeen` (is an element on the screen?) and `fragmentAddresses` (the address at which a fragment answers the page's requests), and the icons `map` and `map-pin` are new.
