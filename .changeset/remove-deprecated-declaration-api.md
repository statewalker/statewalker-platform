---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/devkit.app-shell.node": patch
---

The deprecated declaration API is gone (statewalker-root#1014, ADR fragment-declaration-api): every fragment and application already uses the recommended forms.
- `commandToken<A, R>(id, meta)` without schemas and without a title no longer compiles: a token's types come from its `input`/`output` schemas, and it has a `title`.
- `command(token, run, "Title")` is gone: the title is the token's, or `{ title }`.
- `contributes` is an array only; the function form and the link's `server`, `for`, `instance`, `setting` and `answer` are gone. A start hook gets `(scope: Ctx, f)` with `f.id` and `f.on`, and reaches its server part through its adapter, `scope.get(Token)`.
- A fragment's `version` comes from its package (`withServer(…, { version })`); hand-written `bindings.workflows` and `reloadOn` are gone: Workflows are the server part's (`defineServer(…, { workflows })`).
- An undeclared throw in a command always answers `internal` ("Something went wrong"); the `declaresContract` exception is gone.
- `workspace.require` of a fragment's gateway throws: reach it as a caller with `ctx.get(Token)` (or `requireFor(token, caller)` in the runtime).
