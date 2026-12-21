---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": patch
---

The fragment declaration API as amended on 2026-12-21 (statewalker-root#1018, ADR fragment-declaration-api), beside the forms already there:
- `declare(ID)` gives a fragment's local keys (`k("greet")`); `./schema` holds the plain-JSON `s.*` builders (JSON Schema 2020-12 that is also a Standard Schema, `Infer`, `s.json<T>`), and `s.from(schema, toJsonSchema)` or `declare(ID, { toJsonSchema })` takes a Valibot or zod 4 schema. The kernel depends on no schema library.
- `forward(...names)` builds the adapter to the fragment's own server part, checked by `ServerOf<Api>` (frozen, no `then`); `withServer(runtime, server, { version })` pairs halves built alone; `contributes` may be an array, read by `declaredContributions`; settings declared inline (`settings: {…}`), read with `ctx.setting<T>(key)` (the key is not yet checked against the declaration); `version` is optional (the package's).
- Transparent commands: `via(Adapter, "method")` declares a command that only forwards; `failed(code, data)` and `isFailed` carry a declared error across RPC; `ctx.command(Token)`, `ctx.commands(api)`, `callOf`, `commandsOf`, `isFail` and `.settle()` call commands as typed functions.
- `instancesOf<S>(ctx)` reaches a server part's own keyed instances, typed.
- The app runtime installs the validator (`installValidator`), so a server part bundles none.
