# H9 prototype: typed keyed instances (additive)

Hypothesis H9 of `subjects/platform/research/fragment-declaration-alternatives/06-comparison.md`
§9: fsm-process's `runInstance` typed `Remote<typeof runMethods>` with no `?.` or casts on
`start`, `settle`, `restartHere`; `tsc` time on fsm-process within +10 %.

**Result: PASS.** Branch `proto/p3-keyed`, commits `74eee41` (kernel) and `038af4d`
(fsm-process), this note in the next commit. Not pushed.

| Criterion | Result |
|---|---|
| No casts / `?.` on `start`, `settle`, `restartHere` | pass: none left, and none on any other cross-instance call (31 `?.(` calls and 11 casts removed) |
| fsm-process tests | pass: 10 files, 398 tests |
| kernel tests | pass: 20 files, 108 tests, with the new type test |
| type test | `packages/core.kernel/tests/keyed-instance-types.test.ts` (`expectTypeOf` + `@ts-expect-error`, checked by `tsc --noEmit`) |
| `tsc --noEmit` on fsm-process within +10 % | pass: median check time −11 %, total −6 % (noise; see below); types +1.2 %, instantiations +2.8 % |
| kernel and app-runtime typecheck | clean (`tsc --noEmit` in `packages/core.kernel`, `packages/core.app-runtime`) |
| biome | clean on every changed file |

## The API as built

One function in `packages/core.kernel/src/fragment.ts`, beside `ServerInstances`:

```ts
export const instancesOf = <S extends ServerMethods>(ctx: { instances: ServerInstances }):
  ServerInstances<S> => ctx.instances as unknown as ServerInstances<S>;
```

A type only: the same object at run time, so no host (Node, workerd, app runtime's
`fragment-cell.ts`) changes, and `ctx.instances` keeps its untyped `Remote<ServerMethods>` form.
`S` is the fragment's own `typeof server` (every instance of a fragment has the same methods, ADR
keyed-fragment-instances), so the one cast inside is sound by construction. It replaces the
documented `ctx.instances as ServerInstances<S>` cast (the host tests' fixtures still use it; they
can move later).

Use, in fsm-process `runs.ts`:

```ts
import type { server } from "./server.js";
export type RunMethods = typeof server;
export const runInstance = (ctx: ServerContext, run: string): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).get(run);
export const mainInstance = (ctx: ServerContext): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).main;

// server.ts
return runInstance(ctx, run).start(who, process, params, run);       // Promise<RunInfo>
runInstance(ctx, effect.started).settle(effect.started);             // Promise<void>
return runInstance(ctx, request.runId).restartHere(who, run, request); // Promise<RunInfo>
```

## The one rule it costs: self-reference needs declared return types

`typeof server` refers to itself as soon as a method's body calls another instance. TypeScript
resolves that while each method whose return type depends on another instance's answer declares
it; without it the checker reports TS7022/TS7023 and `server` collapses to `any` (seen on the
first attempt: every runtime-half call in views.ts, commands.ts, debugger.ts lost its types). In
fsm-process three methods needed it:

- `agentStep`: `: Promise<boolean>`;
- `runs`: `: Promise<ListedRun[]>`, with `type ListedRun = …readRuns…["model"]["runs"][number]`;
- `run`: its local half moved to a function `runHere(ctx, who, run)` and the method became
  `(ctx, who, run): ReturnType<typeof runHere> => away(ctx, run, (r) => r.run(who, run)) ?? runHere(ctx, who, run)`.
  This also fixed a lie: the old cast said `shown: unknown[]`, the instance answers the full type.

Every other method already declared its return type or does not depend on another instance's
answer. The rule is in `instancesOf`'s doc comment. `engine.ts` reaches the main instance with
`instancesOf<RunMethods>(ctx).main.settings()` through a type-only import (no new runtime import
cycle), replacing an `as unknown as { settings(): … }` cast.

The helpers became checked rather than cast: `away<T>(ctx, run, call: (r: Remote<RunMethods>) =>
Promise<T>)` and `eachRun<T>(ctx, ask: (r) => Promise<T>)` infer `T` from the call (their old
`Promise<unknown>` parameter and `as Promise<T>` are gone); explicit `away<RunInfo>(…)` type
arguments that remain are now checked against the instance's answer.

## Diff summary

| File | Change |
|---|---|
| `packages/core.kernel/src/fragment.ts` | +17: `instancesOf` and its doc |
| `packages/core.kernel/tests/keyed-instance-types.test.ts` | new: a server reaching its own keyed instances; types of `start`/`settle`/`restartHere`/`count`; wrong method and arguments are errors; the untyped form unchanged; same object at run time |
| `fragments/org.statewalker.fsm-process/src/runs.ts` | `RunMethods`, typed `runInstance`, new `mainInstance`, `eachRun` infers `T`; casts on `restartRun`/`restartHere` gone |
| `fragments/org.statewalker.fsm-process/src/server.ts` | `away` infers `T`; every `r.x?.(…)`, `ctx.instances.main.x?.(…)`, `as Promise<unknown>`, `as RunInfo`, `as WireCopy`, `as Uint8Array[]` gone; three return types declared; `runHere` split out |
| `fragments/org.statewalker.fsm-process/src/engine.ts` | `settings()` through `instancesOf`, cast gone |

fsm-process: 3 files, +97 −90 lines (the `run` split accounts for most of the churn).

## Measurements

`tsc` 7.0.2, `npx tsc --noEmit --extendedDiagnostics` in `fragments/org.statewalker.fsm-process`,
every workspace dependency built first (without the builds `tsc` reports 102 missing-module
errors and the timing means nothing). Baseline at `6af4e94`, after at `038af4d`.

| Measure | Baseline (median) | After (median) | Change |
|---|---|---|---|
| Check time, 9 runs | 0.341 s | 0.303 s | −11 % |
| Total time, 9 runs | 0.843 s | 0.791 s | −6 % |
| Check time, `--singleThreaded`, 5 runs | 0.414 s | 0.386 s | −7 % |
| Total time, `--singleThreaded`, 5 runs | 1.189 s | 1.029 s | −13 % |
| Wall clock `tsc --noEmit`, 3 runs | 1303 ms | 1028 ms | −21 % |
| Types (deterministic) | 55 214 | 55 891 | +1.2 % |
| Instantiations (deterministic) | 97 970 | 100 686 | +2.8 % |

The timings vary by 10–20 % from run to run on this machine and the "after" runs came later, on a
quieter machine, so the speed-up is noise. The deterministic counters are the real cost: about 1–3
% more checker work, well within +10 %.

## What it means for the comparison

- H9 holds additively: one kernel function, no host change, no change to the declaration form.
- The typed form makes the server half's `typeof server` self-referential, which brings one rule
  (declare the return type of a method that returns another instance's answer). It is the same
  rule TypeScript imposes on any recursive inference, and the checker reports its violation
  loudly (TS7022/7023, not a silent `any` in the method alone), but it collapses the whole server
  type, so the error list points far from the cause. A skill note in `create-fragment` should say
  it next to keyed instances.
- A typed declaration form (`keyedInstance(name, methods)`) was not needed: the instances are the
  fragment's own, so `typeof server` is the only sensible `S`, and a function of `ctx` says that
  with less API.
