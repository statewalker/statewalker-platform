---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/devkit.app-shell.node": minor
---

Standard Schema is the validation API (statewalker-root#1031, ADR fragment-declaration-api, amendment of 2026-12-21): every check calls the schema's own `~standard.validate`. `validate(schema, value)` asks the schema (plain JSON Schema with no `~standard` as `s.json`) and throws for an async one, which `validateAsync` awaits. A command token keeps each schema's `~standard` beside its JSON (non-enumerable, so the published JSON is unchanged), and the runtime checks a command's input, output and declared errors' data with it, awaiting an async schema. Stored state checks each `put` with its key's own schema, so a key may be declared with a Valibot schema (its `default` read for a key never written); `defineServer` refuses an async state schema, and a `put` whose `validate` answers a Promise throws and stores nothing. `openState(kv, declaration)` takes no validator: no host or cell installs one, so a fragment's Worker carries the checkers its own schemas need. `s.*` is unchanged; its `validate` calls `@cfworker/json-schema` directly. The devkit adds `schemaVendorsOf(fragment)` and `checkersIn(bundle)`, the checkers a fragment's schemas need and those a bundle carries.
