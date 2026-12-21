---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
---

Typed stored state (statewalker-root#1027, ADR fragment-declaration-api, amendment "typed stored state"): `defineServer(methods, { state })` declares a server part's stored state with `s.*` schemas, and its methods reach it as `ctx.state`, typed (`ServerOf<Api, typeof state>`, `ServerContext<typeof state>`): `get` (a key never written reads its schema's `default`, typed without `undefined`), `put` (checked against the schema by the host's validator: a mismatch throws and stores nothing), `delete`, and `state.map(name)` for a family of keys declared `s.map(schema)`, stored as `<name>/<sub>`. Keys keep their names and JSON values. The builders type a `default` (`s.integer({ default: 0 })`), `s.json<T>(schema, { default })` takes one, and `stateDeclarationOf(server)` reads a declaration. `@statewalker/core.app-runtime/testing` adds `serverInstance(server, stored)`, a server part on its own over seeded stored state.
