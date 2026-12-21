# Prototype P1: the tightened declaration API, on hello

Branch `proto/p1-kernel`. It checks hypotheses H1–H6, H8 and H10 of
statewalker-root `subjects/platform/research/fragment-declaration-alternatives/06-comparison.md`
§9. Only hello is ported. Every kernel change is additive: the old forms stay, and the other 35
fragments are unchanged.

Commits:

- `503abda`: the kernel (`declare`, `./valibot`, `forward`, `ServerOf`, contributions as data,
  `withServer`, `ctx.setting`, a remote with no `then`), each with its tests.
- `a630cac`: hello ported, plus the pieces it needs elsewhere: `fragmentPackage` in
  `core.host.node/testing`, the module-docs reader, the template's and the site's catalogs, and
  the repository rules.
- the commit adding this file: the README notes and these findings.

## Results

| # | Result | Evidence |
|---|---|---|
| H1 local keys | **pass** | Each hello export is the same as before, compared with `JSON.stringify` against `tests/fixtures/api-before.json` (a snapshot taken before the port). The test is in `tests/contract.test.ts`. `${ID}/` no longer appears in `api.ts`. `checkKeys` passes, because `contribute()` runs in every app test. Kernel unit tests compare `declare(ID).command/adapter/change` with the tokens written by hand, and check that malformed local keys and ids are refused. |
| H2 one schema wrapper | **pass**, with one catch | `core.kernel/valibot` is a new entry; Valibot and its converter are optional peer dependencies. The emitted JSON is byte-identical (same fixture test, plus a kernel test against `json(v.strictObject(...))`). A refinement JSON Schema can't express still throws (kernel test). `tests/declaration-tightened-types.test.ts` checks that `ArgsOf`, `ResultOf` and `ErrorsOf` equal today's, with no input too. **The catch:** a record means a *strict* object everywhere. hello's `greet-later` output was a plain `v.object`, so it has to stay written as `v.object({...})`; the record shorthand added `additionalProperties: false`, and the fixture test caught it. |
| H3 `forward()` | **pass** | The adapter is one line: `adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob"))`. Kernel tests check four things. (1) `await Promise.resolve(greeter)` and returning the adapter from an `async` function call nothing. (2) An unlisted name is `undefined`, and calling it throws `TypeError` before any link call (the object is frozen). (3) `forward("then")` throws. (4) It acts as the caller, while `workspace.require` still acts as the runtime. Types: a missing or extra name fails `tsc`. hello's `adapters.test.ts` (caller vs runtime jobs) passes. Also additive: the kernel's `remote()` Proxy, and the one in `workflow()`, no longer answer `then` or symbols. So the old `({ server }) => server` adapter is safe to await too (kernel test). |
| H4 `ServerOf<Api>` | **pass** | `const methods = {...} satisfies ServerOf<GreeterApi>`, with `api.ts` importing nothing from `server.ts`. Measured with `tsc --noEmit` in hello: retyping `greet(name: number)` gives TS2322 at the method; removing `greetingJob` gives TS1360 ("Property 'greetingJob' is missing"). Extra methods (`alarm`, `fetch`) are allowed, because `ServerOf` includes `ServerMethods`. Type tests cover a missing method, a wrong parameter and a wrong result. |
| H5 halves built alone | **pass for hello** | `index.ts` doesn't import `server.ts` at all, not even `import type`, since nothing needs the type. `package.json` has a `./server` entry, and `tsdown` builds `dist/server.js` on its own. Built `dist/index.js` imports `./api.js`, the kernel, `./a2ui` and `system.l10n/api`. It contains no `./server.js` and no server code (`grep step.sleep\|kv.put\|defineServer` = 0); before the port it had `import { server } from "./server.js"`. Pairing: `withServer(runtime, server, { version })` in the kernel, and `fragmentPackage(dir)` in `core.host.node/testing`, which reads the package's `.` and `./server` entries. hello's 4 suites pass (18 tests). `apps/template` passes on vitest (9), on `node scripts/run.ts node` and on `node scripts/run.ts workerd` ("OK: every step passed"), Workflows included. system.files and fsm-process weren't ported. |
| H6 contributions as data | **pass for hello**, backward compatible | `defineFragment({ contributes: [...] })` stores the array, and `declaredContributions(fragment)` reads it with no link and no Proxy. `scripts/module-docs.ts`' `contributionsOf` reads the array first, and pulls in a `./server` entry's methods and Workflows. `pnpm run docs` says "every README is current": hello's generated part is identical, Server half and `ctx.workflows` included. For hello, the only use of `f` was `f.setting(ctx.workspace, key)`, so the kernel adds `Ctx.setting(key)`. The function form still works (all other fragments; the kernel test "a function stays as it was"). Not done: a link argument for `provide`'s `create`, which system.files would need. |
| H8 one version source | **pass for hello** | There is no `version` in hello's `defineFragment`. `Fragment.version` is now optional, which caused no type errors in any of the other packages. The version comes from `package.json`: `fragmentPackage` reads it (tests check `fragment.version === pkg.version`), and the template's and the site's catalogs pass `helloPackage.version` to `withServer`, through a `./package.json` export. Until the build writes it, each consumer catalog needs three imports per fragment (runtime, server, package.json). That is clumsy, and it is what the S4 build should replace. |
| H10 size | **fail** (≤ 300 not reached) | `wc -l`: api.ts 125 → 122, index.ts 147 → 136, server.ts 65 → 69, client.ts 13 → 13, **total 350 → 340**. Code lines (no comments, no blank lines): 86 → 79, 125 → 112, 50 → 54, 9 → 9, **270 → 254 (−6 %)**. Without `client.ts` (after #1007): 327 / 245. |

### Why H10 misses the 285–300 the comparison expected

- The `json()` wrappers saved only about 7 lines. Biome puts most schemas on several lines either
  way.
- `GreetLater`'s output can't use the record shorthand (it isn't strict).
- `HELLO_VIEW` and `HELLO_TYPE` stay beside `Hello = viewObject("hello")`, for the site, the
  template's tests and `client.ts` (+2).
- `server.ts` grew by 4: the multi-line import of `GreeterApi`.
- The header comments grew by about 4 lines; they explain the new rules to people copying the
  template.
- The settings ceremony is unchanged (9 lines; idea 6, settings inline, was not prototyped).
- `client.ts` stays until #1007.

The structural gains are real: halves built alone, contributions read without a link, a safe
gateway and one version source. The size gain is small.

## The API as built

```ts
// @statewalker/core.kernel (tokens.ts)
interface ViewObjectRef { readonly id: string; readonly type: string }
interface Declare {
  readonly id: string;
  key(local: string): string;                                        // throws if not [a-z0-9-] parts
  command<I, O, E>(local: string, d: CommandDeclaration<I, O, E>):   // = commandToken(`${id}/${local}`, d)
    CommandToken<ArgsFrom<I>, OutputOf<O>, { [K in keyof E]: OutputOf<E[K]> }>;
  adapter<T>(local: string): AdapterToken<T>;
  change<T = Record<string, never>>(local: string): ChangeToken<T>;
  view<R>(local: string): ViewToken<R>;                              // `${id}.${local}` (resource view name)
  viewObject(local: string): ViewObjectRef;                          // { id: local, type: `${id}/${local}` }
}
function declare(id: string): Declare;                               // throws if id is not well formed

// @statewalker/core.kernel/valibot (new entry; valibot + @valibot/to-json-schema optional peers)
type ValibotShape = v.BaseSchema<…> | Readonly<Record<string, v.BaseSchema<…>>>;  // record = strictObject
function declare(id: string): ValibotDeclare;   // Declare, with command(local, { title, access, expose,
                                                // http, input?, output?, errors? } of ValibotShape)
function schemaOf(shape: ValibotShape): StandardJsonSchema<…>;

// @statewalker/core.kernel (fragment.ts)
type ServerOf<Api> = ServerMethods & {
  [K in keyof Api]: Api[K] extends (...a: infer A) => Promise<infer R>
    ? (ctx: ServerContext, ...a: A) => R | Promise<R> : never };
type Forwarding<N extends string> = ((f: AdapterLink) => unknown) & { readonly forwards: readonly N[] };
function forward<const N extends string>(...names: N[]): Forwarding<N>;      // frozen object, no `then`
function adapter<T, N extends keyof T & string>(token: AdapterToken<T>, forwarding: Forwarding<N>,
  ...exhaustive: [Exclude<keyof T, N>] extends [never] ? [] : [missing: …]): AdapterContribution;
interface Ctx { …; setting<T = unknown>(key: string): Promise<T> }           // `<fragment id>/<key>`
interface Fragment { …; version?: string }                                   // was required
type FragmentDeclaration<S, St> = Omit<Fragment<S, St>, "contributes"> &
  { contributes?: readonly Contribution[] | ((f: FragmentLink<S, St>) => Contribution[]) };
function defineFragment<S, St>(d: FragmentDeclaration<S, St>): Fragment<S, St>;
function declaredContributions(fragment): readonly Contribution[] | undefined;
function withServer<S, St>(fragment, server: S | undefined, o?: { version?: string }): Fragment<S, St>;

// @statewalker/core.host.node/testing
function fragmentPackage(dir: URL): Promise<AnyFragment>;  // `.` default + `./server` `server` + package.json version
```

hello's runtime half now declares:

```ts
export default defineFragment({
  id: ID,
  client: { source: "client.ts", components: [] },
  title: "Hello",
  settings: { greeting: "Hello" },
  requires: [L10n, Views],
  contributes: [
    adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob")),
    command(Greet, async (ctx, { name }) => { … await ctx.setting("greeting") … }),
    …
  ],
});
```

## What broke or surprised

- **vitest resolves workspace packages from `dist/`, not `source`.** The fragments' vitest
  configs set `resolve.conditions`, but not `ssr.resolve.conditions`, which the repository's
  `tests/vitest.config.ts` does set. So any kernel or host change needs `pnpm build` before the
  fragment tests see it, and a fresh worktree fails until the dependencies are built. This
  predates the prototype.
- **The record shorthand is strict for outputs too.** Its only failure in hello was `GreetLater`'s
  output, caught by the byte-for-byte fixture. Authors must know that `{…}` means strict, and
  write `v.object` for open results. An alternative rule ("strict for input, open for output")
  would be surprising in its own way.
- **`ctx.setting(key)` is untyped** (`Promise<unknown>`, or `ctx.setting<string>(…)`), where
  `f.setting(handle, key)` was checked against the `Settings` type (U46). Typed keys need the
  settings declared somewhere `Ctx` can see, for example settings inline in `declare(ID)`. This
  is a small regression of U46.
- **Splitting the halves touches every consumer of the fragment's default export.** The template's
  `catalog.ts`, the site's `composition-model.ts` (plus `site.json` aliases and `tsconfig` paths)
  and hello's README example now have to pair the halves. A runtime half used alone silently has
  no server: the runtime fails at the first server call. Across 36 fragments this is the
  migration's main cost, and it argues for the loader or the build doing the pairing (by the
  `./server` entry), never hand-written catalogs.
- **Repository rules needed small, additive exceptions:**
  - `tests/apps.test.ts`: an `api.ts` may import `core.kernel/valibot`; a catalog may name a
    fragment's `./server` and `./package.json`;
  - `tests/architecture.test.ts`: a `./package.json` export;
  - `packages/core.kernel/tests/boundaries.test.ts`: the kernel's peer dependencies count.
- **`forward` needs the names at run time.** An interface has none, so `forward<GreeterApi>()`
  with no arguments can't refuse unlisted names. The built form lists the names once, and the
  compiler checks them both ways against the interface. That is one line, with exhaustiveness
  checked.
- `api.d.ts` still names Valibot types (`v.ObjectSchema<…>`, through `v.InferOutput`), as before
  the port. That is unchanged and H11's concern, which this prototype didn't test.

## Contradictions with the use cases (00-use-cases.md)

None blocking. In detail:

- **U2, U63 and U65 are met** for hello.
- **U46** (typed settings) is weakened by `ctx.setting`. The old `f.setting` stays for function
  `contributes`.
- **U73** (`testApplication([l10n, workbench, hello])`): hello's tests use
  `await fragmentPackage(new URL("..", import.meta.url))` first. `testApplication` itself is
  unchanged.
- **U25 and U29** (providers needing `f.setting(handle)` or `f.server`) aren't served by the array
  form yet. It needs the planned link argument for `provide`'s `create`. Those fragments keep the
  function form.
- **U14**: consumers that import only `./api` are unaffected (the tokens are identical).

## Commands run

- `pnpm -r run build` (all packages, exit 0).
- `pnpm run typecheck` (`pnpm -r typecheck`, `tsc -p tests`, `tsc -p site`): exit 0.
- `pnpm -r run test`: 56 suites, all passed, 1,868 tests.
- `pnpm run test:repo`: 323 passed (module-docs, modules-doc, architecture, apps included).
- `pnpm run docs`: "every README is current".
- hello: `vitest run` (18 tests).
- core.kernel: `vitest run` (21 files, 123 tests, including `declaration-tightened.test.ts`) and
  `tsc --noEmit` (`declaration-tightened-types.test.ts`).
- `site`: `vitest run` (10 tests).
- `apps/template`: `vitest run` (9 tests), `node scripts/run.ts node` and
  `node scripts/run.ts workerd`, each "OK: every step passed".
- `biome check` on every changed file: clean.
