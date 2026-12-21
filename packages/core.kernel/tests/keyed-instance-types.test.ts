// Typed keyed instances (H9 of the fragment-declaration comparison, ADR keyed-fragment-instances):
// `instancesOf<typeof server>(ctx)` gives a fragment's own instances typed by its server methods,
// so a call to another instance needs neither `?.` nor a cast. `pnpm run typecheck` checks this
// file: each `@ts-expect-error` must be an error. The server below reaches its own keyed
// instances from its methods, as fsm-process does (a run in an instance of its own): the type of
// `server` refers to itself, which works while each method that returns another instance's answer
// declares its return type.

import { expectTypeOf, test } from "vitest";
import {
  defineServer,
  instancesOf,
  type Remote,
  type ServerContext,
  type ServerInstances,
} from "../src/index.js";

type RunInfo = { run: string; status: string };

const runOf = (ctx: ServerContext, run: string) => instancesOf<typeof server>(ctx).get(run);

const server = defineServer({
  start: async (ctx, process: string, runId?: string): Promise<RunInfo> =>
    ctx.key === undefined
      ? runOf(ctx, "r-1").start(process, "r-1")
      : { run: runId ?? ctx.key, status: "running" },
  settle: async (ctx, run: string): Promise<void> => {
    if (ctx.key === undefined) await runOf(ctx, run).settle(run);
  },
  restartHere: async (ctx, run: string, at: number): Promise<RunInfo> =>
    ctx.key === undefined
      ? runOf(ctx, run).restartHere(run, at)
      : { run: `${run}+${at}`, status: "running" },
  // no instance call in its body: its return type is inferred
  count: (_ctx, n: number) => n + 1,
});

/** A context whose instances answer nothing: the tests below check types, not calls. */
const fakeCtx = () =>
  ({
    instances: { main: {}, get: () => ({}), keys: async () => [], delete: async () => {} },
  }) as unknown as ServerContext;

test("a keyed instance's methods are the server's, typed, without ?. or casts", () => {
  const ctx = fakeCtx();
  const run = instancesOf<typeof server>(ctx).get("r-1");
  expectTypeOf(run).toEqualTypeOf<Remote<typeof server>>();
  expectTypeOf(run.start).toEqualTypeOf<(process: string, runId?: string) => Promise<RunInfo>>();
  expectTypeOf(run.settle).toEqualTypeOf<(run: string) => Promise<void>>();
  expectTypeOf(run.restartHere).toEqualTypeOf<(run: string, at: number) => Promise<RunInfo>>();
  expectTypeOf(run.count).toEqualTypeOf<(n: number) => Promise<number>>();
  expectTypeOf(instancesOf<typeof server>(ctx).main).toEqualTypeOf<Remote<typeof server>>();
  expectTypeOf(instancesOf<typeof server>(ctx)).toEqualTypeOf<ServerInstances<typeof server>>();
});

test("a wrong method or argument is a compile error", () => {
  const ctx = fakeCtx();
  const run = instancesOf<typeof server>(ctx).get("r-1");
  // checked, never called
  const wrong = () => {
    // @ts-expect-error no such method
    void run.stop;
    // @ts-expect-error run is a string
    void run.settle(1);
    // @ts-expect-error at is missing
    void run.restartHere("r-1");
  };
  expectTypeOf(wrong).toBeFunction();
});

test("the untyped form still works: ctx.instances, its methods possibly absent", () => {
  const ctx = fakeCtx();
  // biome-ignore lint/suspicious/noExplicitAny: the untyped form's arguments are any
  type Untyped = ((...args: any[]) => Promise<unknown>) | undefined;
  expectTypeOf(ctx.instances.get("r-1").settle).toEqualTypeOf<Untyped>();
});

test("instancesOf is a type only: the same object at run time", () => {
  const ctx = fakeCtx();
  const instances = ctx.instances;
  expectTypeOf(instancesOf<typeof server>(ctx)).not.toBeAny();
  if ((instancesOf<typeof server>(ctx) as unknown) !== instances)
    throw new Error("not the same object");
});
