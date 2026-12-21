# Prototype findings: H7 (side effects become declarations) and H11 (declaration emit)

**Status**: prototype measurement, 2026-12-21, branch `proto/p2-emit` of statewalker-platform (base
`6af4e94`). Hypotheses from statewalker-root
`subjects/platform/research/fragment-declaration-alternatives/06-comparison.md` §9; the contract
object of `02-contract-implement.md`. Scratch code only, wired into no package export:
`fragments/system.files/proto/`, `fragments/org.statewalker.hello/proto/`.

| # | Result | One line |
|---|---|---|
| H11 | **pass** (with two conditions) | system.files' 41 tokens emit `.d.ts` without TS7056 and without Valibot, as separate tokens *and* as one nested contract object, under tsc 7.0.2 and TypeScript 6.0.3. Conditions: the contract's return type must be written inline (a named alias leaks `@valibot/to-json-schema` and hits TS7056 at 3,500 commands), and `isolatedDeclarations` is impossible for every variant, today's included. |
| ADR point 7 / S4 today | **fails for hello, holds vacuously for system.files** | hello's built `dist/api.d.ts` starts with `import * as v from "valibot"`; the tokens are clean, the leak is the two exported `v.InferOutput<typeof Schema>` aliases. Fix measured: `ResultOf<typeof Token>`. system.files uses no Valibot yet. |
| H7 | **pass** (design check) | `f.answer` runs at contribution time, not import time, and becomes a field `answer: answers`; system.s3's backend becomes a module declaration on the pattern `bindings.objects` already uses. Neither needs the host to run a side effect at import. |

## 0. A correction to the premise

The ticket text calls system.files' `api.ts` "Valibot schemas wrapped with toStandardJsonSchema".
It is not. `fragments/system.files/src/api.ts` (421 lines) uses the **deprecated** form:
`commandToken<A, R>(id, { input: <hand-written JSON Schema> })`, explicit type parameters, and 14
commands with no input schema at all. Only hello uses Valibot (`grep -rln valibot fragments/*/src`
→ hello's `api.ts` only). So H11 on today's file measures nothing about Valibot. I wrote the
Valibot form the ADR migrates to, generated from one table, twice:

- `proto/tokens-api.ts`: the tightened current API (35 `commandToken(…, { title, input: json(…),
  output: json(…) })`, 5 `adapterToken`, 1 `viewToken`), 365 lines;
- `proto/contract-api.ts`: the same 41 tokens as **one** `contract("system.files", { commands, adapters,
  views })` (02's shape), 397 lines, through a minimal `proto/contract.ts` (103 lines) whose return
  type is an inline mapped type with `Simplify` at each leaf;
- `proto/contract-alias-api.ts`: identical, but through `contractAliased`, whose return type is the
  named alias `Contract<Id, C>` (the "naive" form 02 warns about).

`gen-variants.mjs` writes all three from one table (`_schemas.part.txt` holds the shared schemas),
so they declare the same commands, schemas, access and exposures. `same-types.check.ts` asserts
(105 `Equal<…>` checks) that every contract leaf has exactly the `ArgsOf`, `ResultOf` and
`ErrorsOf` of the matching separate token: **tsc exits 0**, and a deliberately wrong line fails with
`TS2344: Type 'false' does not satisfy the constraint 'true'` (the check is live).

## 1. H11: declaration emit

### Method

`proto/measure.sh <entry…>` emits declarations of one entry with
`tsc -p` (`emitDeclarationOnly`, extending `fragments/system.files/tsconfig.json`), with
**tsc 7.0.2** (the workspace's native compiler, `node_modules/.pnpm/typescript@7.0.2`) and
**TypeScript 6.0.3** (`typescript-js`, the JS compiler), each with `isolatedDeclarations` off and on.
It reports the exit code, the emitted `.d.ts` size, lines matching `valibot|v\.[A-Z]`, TS7056 and
wall time. Valibot resolves through `paths` to hello's copy (system.files does not depend on it).
tsdown's own dts step was checked to be the same compiler: rolldown-plugin-dts 0.28.6 picks its
`tsgo` generator when TypeScript 7 is installed and switches to Oxc when `isolatedDeclarations` is
on (`dist/index.mjs`, `resolveOptions`).

### Results (`proto/results.txt`)

```
entry                 tsc iso   exit  dts_B  valibot TS7056  sec  errors
api.ts (today)        7   off   0     16649  0       0       0.15 0
api.ts (today)        7   on    1     0      0       0       0.14 41  TS9010 ×41
api.ts (today)        6   off   0     16649  0       0       0.75 0
api.ts (today)        6   on    1     0      0       0       0.69 41  TS9010 ×41
tokens-api.ts         7   off   0      8829  0       0       0.21 0
tokens-api.ts         7   on    1     0      0       0       0.22 193 TS9010 ×82; TS9013 ×111
tokens-api.ts         6   off   0      8829  0       0       1.13 0
tokens-api.ts         6   on    1     0      0       0       1.13 82  TS9010 ×82
contract-api.ts       7   off   0     10962  0       0       0.21 0
contract-api.ts       7   on    1     0      0       0       0.22 159 TS9010 ×42; TS9013 ×117
contract-api.ts       6   off   0     10962  0       0       1.14 0
contract-api.ts       6   on    1     0      0       0       1.16 42  TS9010 ×42
contract-alias-api.ts 7   off   0     28012  70      0       0.21 0
contract-alias-api.ts 7   on    1     0      0       0       0.21 283 TS9010 ×42; TS9013 ×222; TS9017 ×19
contract-alias-api.ts 6   off   0     28066  70      0       1.12 0
contract-alias-api.ts 6   on    1     0      0       0       1.08 42  TS9010 ×42
```

(Today's `api.d.ts` is larger because it also carries the interfaces' doc comments, which the
scratch variants import instead of restating.)

What the emitted files look like (`proto/contract-api.emitted.d.txt`,
`proto/contract-alias-api.emitted.d.txt`, tsc 7):

- **resolved contract**: `export declare const files: { readonly id: "system.files"; …;
  readonly commands: { readonly save: import("@statewalker/core.kernel").CommandToken<{ uri: string;
  text: string; }, string, {}>; … } }`. Imports: 41 × `@statewalker/core.kernel`, nothing else. Plain
  types, as the separate tokens emit.
- **aliased contract**: `export declare const files: import("./contract.js").Contract<"system.files",
  { readonly commands: { readonly save: { readonly title: "Save"; readonly input:
  import("@valibot/to-json-schema").StandardJsonSchema<{…}, {…}>; …`. The whole inferred spec is
  printed as the alias' type argument: 70 references to `@valibot/to-json-schema` (its
  `StandardJsonSchema` wrapper, not core `valibot`, but still the schema library), 2.6× the size.

### Stress: where TS7056 starts (`proto/stress.mjs` replicates the 35 commands N times)

| commands | tokens d.ts | resolved contract d.ts | aliased contract d.ts |
|---:|---:|---:|---:|
| 105 (×3) | 24,878 B | 31,003 B | 84,757 B |
| 350 (×10) | 80,927 B | 101,024 B | 280,463 B |
| 1,050 (×30) | 241,767 B, 1.3 s | 301,784 B, 1.0 s | 841,023 B, 1.4 s |
| 3,500 (×100) | — | **1,004,444 B, no error**, 2.9 s (tsc 7) / 8.8 s (tsc 6) | **TS7056**, both compilers |

The exact error (tsc 7 and 6 alike):

```
s-contract-alias-api-x100.ts(52,14): error TS7056: The inferred type of this node exceeds the
maximum length the compiler will serialize. An explicit type annotation is needed.
```

So TS7056 is not a risk at system.files' size in either form; it is a risk only for the aliased
form, and only two orders of magnitude above the largest fragment.

### `isolatedDeclarations`

Fails for **every** variant, today's included: each `export const X = commandToken<A, R>(…)` is
`TS9010: Variable must have an explicit type annotation with --isolatedDeclarations.` even with
explicit type parameters; tsc 7 also reports `TS9013: Expression type can't be inferred` on every
schema expression, and the aliased form `TS9017: Only const arrays can be inferred`. The resolved
contract needs the fewest annotations (42: one per schema constant plus one for `files`, against 82
for separate tokens), but one annotation on `files` *is* the whole contract type written by hand,
which defeats it, as 02 predicted. Since rolldown-plugin-dts switches to Oxc under
`isolatedDeclarations`, turning it on today breaks every fragment build. Conclusion: the platform
does not use `isolatedDeclarations` and cannot, for any schema-inferred token design; fast
parallel dts must come from S4's JSON-Schema-to-types step, not from the compiler.

### Type-check cost

Emit wall time (which includes the full check) for 41 tokens: tsc 7 0.21 s in all three forms;
tsc 6 1.13–1.16 s, tokens vs resolved contract within noise. At 1,050 commands the resolved
contract is not slower than separate tokens (1.0 s vs 1.3 s, tsc 7).

### A trap found on the way: silent `any`

With `packages/core.kernel/dist` absent (a fresh checkout before `pnpm -r build`), `pnpm build` of
hello **exits 0** and writes `export declare const Greet: any;` for all 7 tokens (`grep -c ": any"
dist/api.d.ts` → 7). The package `types` point at `dist/*.d.ts`, the dts step does not use the
`source` condition, and the plugin does not fail on the unresolved import. Topological
`pnpm -r build` hides it; a single-package build does not. Worth a check (fail the build on `any`
tokens in `api.d.ts`) before 0.1.0, whatever the declaration form.

## 2. Does ADR point 7 / S4 hold today?

"The build writes the types inferred from the schemas out in `api.d.ts`, so a consumer needs no
schema library for types."

- **hello: no.** After `pnpm --filter "@statewalker/system.files..." run build` and a hello build,
  `fragments/org.statewalker.hello/dist/api.d.ts` (3,799 B) begins `import * as v from "valibot";`
  and holds 11 `v.` references: `declare const GreetingsSchema: v.ObjectSchema<…>`, `declare const
  Status: …`, and `export type Greetings = v.InferOutput<typeof GreetingsSchema>`,
  `export type GreetingJobStatus = v.InferOutput<typeof Status>`. The **tokens themselves are clean**
  (`Greet: import("@statewalker/core.kernel").CommandToken<{ name: string; }, { message: string;
  count: number; }, {}>`). The leak is only the author's exported `InferOutput` aliases, which
  drag the schema constants into the declarations. `dist/api.js` also imports `valibot` and
  `@valibot/to-json-schema` at run time (no S4 build step yet), which point 7 allows ("until that
  build step exists, the library is a peer dependency"); hello does list both as peers.
- **Fix measured** (`fragments/org.statewalker.hello/proto/api-no-leak.ts`): the two lines become
  `export type Greetings = ResultOf<typeof CountGreetings>;` and
  `export type GreetingJobStatus = ResultOf<typeof GreetingJob>;`. Emitted d.ts: 3,131 B,
  **0 valibot references**, tsc exit 0 (today's file in the same run: 3,873 B, 1 reference line).
  So S4's *types* half needs no build step at all: a rule ("export types read back from tokens,
  never `InferOutput`") plus a lint or a test (`grep valibot dist/api.d.ts` in the architecture
  test) is enough. S4's *JS* half (`api.js` free of the library) still needs evaluation into
  `api.json`/`api.js`.
- **system.files: yes, vacuously**: `dist/api.d.ts` (16,220 B through tsdown) has 0 valibot
  references because it uses none. After its migration to Valibot, the measured `tokens-api.ts`
  form also emits 0, as long as the same rule is kept.

## 3. H7: side effects become declarations (read-only check)

### system.agents' `f.answer`

- Where: `fragments/system.agents/src/index.ts:61-64`, `contributes: (f) => { f.answer(answers);
  return contributions(f); }`. `answers` (`host.ts:132`) is a plain `(op, args) => Promise<unknown>`
  that uses **nothing of `f`**: it reads the module registry (`registry()`) the `Agents` adapter
  fills. Its withdraw function is dropped (never called).
- What the host relies on: `contribute()` (`packages/core.kernel/src/fragment.ts:1008-1041`)
  passes an `answer` callback per runtime and builds `f.answer` from it; the runtime routes
  `objectCall(fragment, op, args)` to the last handler set. This is **contribution time** (each
  runtime's assembly), not import time: the host never needs a module side effect.
- Declaration: a field of the runtime half, `defineFragment({ …, answer: answers })` (or a
  contribution `answers(answers)` if `contributes` stays the only place for runtime values). It is
  code, so the catalog records only that the fragment answers object calls (`answers: true` in
  `api.json`), which a host binding `bindings.objects` can check.
- Host changes: in `contribute()`, `if (fragment.answer) withdraw = answer(fragment.answer)`, and
  call `withdraw` on the runtime's teardown (today's code leaks the handler until replaced); keep
  `f.answer` deprecated during the migration. One kernel field, about 5 lines.
- Related: `system.agents/src/objects.ts:41` calls `installEmbeddingHost(remoteHost)` at import
  (declared in `sideEffects`). It is harmless: the module is loaded only because
  `bindings.objects` declares it, inside the Worker that exports the Durable Object classes.

### system.s3's `registerFilesBackend`

- Where: `fragments/system.s3/src/backend.ts:51`, `registerFilesBackend("s3", async (spec) => …)`
  at module top level, into a process-global `Map` in `core.app-runtime/src/files-backends.ts`.
  Nothing in the fragment imports it: the **application** does, by hand, in
  `apps/files/src/hosts/backends.ts` (`import "@statewalker/system.s3/backend";`), and the
  workerd/Cloudflare entries import that file. The map is read by `openFiles` inside
  `FragmentCell.#open` (`fragment-cell.ts:408`), i.e. in **system.files' Durable Object**, not in
  system.s3's, and by `runtime-cell.ts:2714` (`backends: filesBackends()` in the runtime's
  description).
- So the host does rely on a side effect, but at **application-build** time, and the effect is only
  "make this module part of the Worker bundle and put its function in a map". A declaration says
  the same thing as data, on the existing `bindings.objects` pattern (module + export, resolved by
  the application's build, `core.kernel/src/objects.ts`):

  ```ts
  // system.s3/src/index.ts
  defineFragment({ …, bindings: { backends: [
    { name: "s3", module: "@statewalker/system.s3/backend", export: "s3" },
  ] } });
  // system.s3/src/backend.ts: no top-level call; `export const s3: FilesBackend = async (spec) => …`
  ```

  or, as 02 proposes, a contribution to a system.files extension point (`provide(FilesBackend,
  { name: "s3", module, export })`), which reads the same and keeps the owner in system.files.
- Host changes: (1) a `catalogBackends(catalog)` beside `catalogObjects`; (2) the application's
  Worker entry generated from it (`import { s3 } from "@statewalker/system.s3/backend";
  registerFilesBackend("s3", s3)`), replacing `apps/files/src/hosts/backends.ts`; (3) the runtime's
  `backends` list taken from the catalog (so a dynamic catalog can offer "Mount S3" before the
  module is loaded) while `openFiles` still needs the code in the Worker. On workerd the module
  must be in the bundle (no arbitrary dynamic import); a Worker Loader host could load it lazily
  from the declaration. (4) The host-own backends (`node`, `opfs`, `local`, `sqlite`) stay host
  registrations: they are not fragments'.
- Feasible with no import-time side effect. The cost is one more declared binding kind and a
  generated entry, which the build already does for object classes.

### build-astro (a provider of another fragment's points, with `f.server`)

`fragments/org.statewalker.build-astro/src/index.ts`: two `provide`s, `Builder`
(`org.statewalker.build`'s point) and `Nature` (system.files'), both at `level: "workspace"`;
`Builder.create` uses `f.server.isolated()`, `f.server.build(…)` and `instanceStorage(f)`
(`f.server.rpc`). The tightened design's `create(handle, f)` covers it: `contributes` becomes an
array, `create: (_, f) => ({ …, storage: instanceStorage(f), pipeline: … f.server … })`. No
contradiction.

One gap the read surfaced: the Nature's `id`, `title` and `fragments` (`["org.statewalker.build",
ID]`) and the Builder's `id`/`title`/`version` are catalog facts locked inside `create()`. With a
dynamic catalog, "a project naming an unknown nature has that fragment proposed"
(`system.files/src/api.ts`, `NatureSpec`) needs to know, **without loading the fragment**, which
fragment provides nature `org.statewalker.build-astro`. A declaration-mode evaluation (H6) reads the
provide's token and level but not these. Suggest `provide(Nature, { level, data: { id, title,
fragments }, create })` (or a `natures` field), `detect` staying code.

## 4. Implications for the recommendation (06 §6–§9)

1. **The gate H11 is open**: 02's single contract object does not need S4's JSON-Schema-to-types
   step for system.files' size, on either compiler, *if* `contract()`'s return type is written as an
   inline resolved mapped type (never `Contract<Id, C>` as the public return type). The d.ts is 24 %
   larger than separate tokens (10,962 vs 8,829 B) and the check no slower. This removes 02's "real
   risk" but not its other costs (rename hazards, menus in the contract), so it does not by itself
   change 06's verdict; it makes a later move toward 02 cheaper than 06 assumed.
2. **ADR point 7's promise does not hold for hello today**, for a reason no build step fixes:
   exported `v.InferOutput` aliases. Amend the declaration ADR / `create-fragment` skill: "export
   payload types as `ResultOf`/`ArgsOf` of the token", and add `api.d.ts` contains no schema-library
   import to the architecture test. Do it before #1008–#1012 copy hello's pattern into 35 fragments.
3. **Drop `isolatedDeclarations` from consideration** for any design that infers types from
   schemas; it fails today's API too (41 × TS9010).
4. **Add a guard against silent `any` tokens** in single-package builds.
5. **H7 holds**: both side effects become declarations without the host needing import-time
   effects; add `answer` as a field (with teardown) and backend modules as a declared binding kind
   on the `bindings.objects` pattern. Consider data on `provide` for catalog facts such as natures.

## Reproduce

```sh
cd fragments/system.files/proto
node gen-variants.mjs                       # regenerates the three variants
./measure.sh ../src/api.ts tokens-api.ts contract-api.ts contract-alias-api.ts
node ../../../node_modules/.pnpm/typescript@7.0.2/node_modules/typescript/bin/tsc -p tsconfig.check.json
for n in 3 10 30 100; do for v in tokens-api contract-api contract-alias-api; do
  node stress.mjs $v.ts $n > s-$v-x$n.ts; done; done; ./measure.sh s-*.ts
cd ../../org.statewalker.hello
node ../../node_modules/.pnpm/typescript@7.0.2/node_modules/typescript/bin/tsc -p proto/tsconfig.json
grep -c valibot proto/out/src/api.d.ts proto/out/proto/api-no-leak.d.ts
```

(`pnpm --filter "@statewalker/system.files..." run build` first, so `core.kernel/dist` exists.)
