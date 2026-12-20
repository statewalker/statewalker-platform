# PROTOTYPE: the fragment declaration API, on hello and notes

**Throwaway, not for merging** ([statewalker/statewalker-root#961](https://github.com/statewalker/statewalker-root/issues/961),
map [#959](https://github.com/statewalker/statewalker-root/issues/959)). It asks whether the API of the
root ADR `subjects/platform/adr/2026-12-20-fragment-declaration-api.md` holds on real fragments:
`org.statewalker.hello` and `org.statewalker.notes` rewritten in it, behind a shim over today's
`core.kernel` (no core package changes), run on Node, workerd and CellB on Node. The findings are in
the root note `subjects/platform/research/fragment-declaration-api-prototype.md`.

## What is here

- `shim/`: the API, compiled to today's kernel contributions.
  - `contract.ts`: `commandToken(id, { input, output, errors })` (types inferred from Standard
    JSON Schema objects; plain JSON Schema kept at run time), `validate` on `@cfworker/json-schema`,
    `fail(Token, code, data)`, `changeToken`, `changed`.
  - `declare.ts`: `command(Token, run, { title, menu })`, `adapter(Token, (f) => impl)` with
    `f.server` as the caller and `f.asRuntime()`, `ctx.get(Token)` in commands and views,
    `defineServer(methods, { workflows })` and `workflow(fn)`, `viewType({ title, icon, on })`,
    `defineFragment`. It checks input, maps declared errors to `{ code, message, data }`, checks
    the result against `output`, and turns anything else into `internal`.
  - `wire.ts`: what the runtime's OpenAPI and MCP generators would add for `output` and `errors`.
- `fragments/org.statewalker.hello`, `fragments/org.statewalker.notes`: the rewrites, with their
  tests ported from `fragments/<id>/tests`.
- `tests/wire.test.ts`: a declared error on today's wire (MCP, the JSON API) and on the ADR's
  (OpenAPI `422`, MCP `outputSchema` and `structuredContent`, checked against MCP's schema).
- `scripts/build-api.ts`: the S4 build step, small: `api.ts` into `build/<id>/api.json` and a
  plain `api.js` without Valibot.
- `scripts/scenario.ts`, `scripts/run.ts`: the cross-host scenario (hello and notes; the
  unmigrated notes-export acting on the rewritten notes).
- `scripts/count.ts`: the before/after counts.

## Run

```sh
pnpm install
pnpm --filter "@statewalker/experiment.declaration-api^..." run build   # the packages it imports
cd experiments/declaration-api
pnpm test                       # 22 tests: the ported ones and the wire test
node scripts/run.ts node        # the scenario; also workerd, cellb
node scripts/build-api.ts       # api.json and api.js, and their sizes
node scripts/count.ts           # before and after
```

## Counts (2026-12-20)

| | hello before | hello after | notes before | notes after |
|---|---|---|---|---|
| Source files | 7 | 3 | 6 | 5 |
| Code lines (no blanks, no comments) | 294 | 253 | 412 | 390 |
| Sites a command is declared at, total (most for one command) | 11 (3) | 10 (2) | 17 (5) | 12 (2) |
| Times a command's title is written, total (most for one) | 6 (2) | 5 (1) | 11 (4) | 6 (1) |
| Concepts an author meets (by hand, the root note) | 18 | 16 | 17 | 17 |

`api.ts` with Valibot bundles to 5.6 KB gzipped; the generated `api.js`, plain data, to 0.6 KB.
