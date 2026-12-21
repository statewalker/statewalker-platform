---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.node": patch
"@statewalker/core.host.workerd": patch
"@statewalker/core.page.browser": patch
"@statewalker/devkit.app-shell.node": patch
---

Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.kernel's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
