// Type-level tests of transparent commands (prototype P5): `command(Token, via(Adapter, method))`
// is checked against the token (the arguments, the result in its output, each `Failed` answer one
// of its declared errors), and a call of a command (`callOf`, `commandsOf`, `ctx.command`) is
// typed by its token, its declared errors included (`isFail`, `settle`). `tsc --noEmit` checks
// each `@ts-expect-error`.

import { expectTypeOf, test } from "vitest";
import {
  adapterToken,
  type Call,
  type Contribution,
  type Ctx,
  callOf,
  command,
  commandsOf,
  type Failed,
  isFail,
  type RuntimeApi,
  via,
} from "../src/index.js";
import { declare, s } from "../src/schema.js";

const { command: token } = declare("org.example.hi");
const Job = token("job", {
  title: "Job",
  input: { job: s.string() },
  output: { status: s.string() },
  errors: { "not-found": s.object({ job: s.string() }) },
});
const Count = token("count", { title: "Count", input: {}, output: { count: s.integer() } });

interface HiApi {
  job(job: string): Promise<{ status: string }>;
  byNumber(n: number): Promise<{ status: string }>;
  count(): Promise<number>;
  whole(input: { job: string }): Promise<{ status: string }>;
  none(): Promise<{ status: string }>;
  countOf(): Promise<{ count: number }>;
  found(job: string): Promise<{ status: string } | Failed<"not-found", { job: string }>>;
  gone(job: string): Promise<{ status: string } | Failed<"gone", { job: string }>>;
  wrongData(job: string): Promise<{ status: string } | Failed<"not-found", { id: number }>>;
  sync(job: string): { status: string };
}
const Hi = adapterToken<HiApi>("org.example.hi/hi");

test("via fits: the arguments mapped, the input whole, no argument, a declared Failed", () => {
  const ok: Contribution[] = [
    command(Job, via(Hi, "job"), { args: ({ job }) => [job] }),
    command(Job, via(Hi, "job"), { args: (input, ctx) => [`${input.job}${ctx.caller}`] }),
    command(Job, via(Hi, "whole")),
    command(Job, via(Hi, "none"), { args: () => [], menu: { menu: "view" } }),
    command(Count, via(Hi, "countOf")),
    command(Job, via(Hi, "found"), { args: ({ job }) => [job] }),
  ];
  expectTypeOf(ok).toBeArray();
});

test("via does not fit: each mismatch is no contribution", () => {
  const bad: Contribution[] = [
    // @ts-expect-error the method takes a number
    command(Job, via(Hi, "byNumber"), { args: ({ job }) => [job] }),
    // @ts-expect-error its result is no `{ status }`
    command(Job, via(Hi, "count"), { args: ({ job }) => [job] }),
    // @ts-expect-error without `args` the input is the one argument, and `job` takes a string
    command(Job, via(Hi, "job")),
    // @ts-expect-error the input declares a property: `none` takes no argument, so give `args`
    command(Job, via(Hi, "none")),
    // @ts-expect-error "gone" is not one of the token's declared errors
    command(Job, via(Hi, "gone"), { args: ({ job }) => [job] }),
    // @ts-expect-error the declared error's data is `{ job }`
    command(Job, via(Hi, "wrongData"), { args: ({ job }) => [job] }),
  ];
  // @ts-expect-error a method that answers no promise is no adapter method
  via(Hi, "sync");
  // @ts-expect-error no such method
  via(Hi, "drop");
  expectTypeOf(bad).toBeArray();
});

test("a call is typed by its token: input, result, declared errors", () => {
  // types only: never run
  void (async () => {
    const runtime = {} as Pick<RuntimeApi, "run">;
    const job = callOf(runtime, Job);
    expectTypeOf(job).toEqualTypeOf<Call<typeof Job>>();
    expectTypeOf(job).parameter(0).toEqualTypeOf<{ job: string }>();
    expectTypeOf(job).returns.resolves.toEqualTypeOf<{ status: string }>();
    // @ts-expect-error `job` is required
    void job({});
    // a command whose input requires nothing is called with none
    void callOf(runtime, Count)();

    const settled = await job.settle({ job: "x" });
    if ("value" in settled) expectTypeOf(settled.value).toEqualTypeOf<{ status: string }>();
    else if (settled.error.code === "not-found")
      expectTypeOf(settled.error.data).toEqualTypeOf<{ job: string }>();
    else
      expectTypeOf(settled.error.code).toEqualTypeOf<
        "invalid-input" | "internal" | "storage-refused"
      >();

    const e: unknown = undefined;
    if (isFail(e, Job, "not-found")) {
      expectTypeOf(e.code).toEqualTypeOf<"not-found">();
      expectTypeOf(e.data).toEqualTypeOf<{ job: string }>();
    }
    if (isFail(e, Job))
      expectTypeOf(e.code).toEqualTypeOf<
        "not-found" | "invalid-input" | "internal" | "storage-refused"
      >();
    // @ts-expect-error "gone" is not a code of Job's
    isFail(e, Job, "gone");
  });
});

test("commandsOf and ctx.commands: an api module's commands by lower-case name", () => {
  // types only: never run
  void (() => {
    const api = { ID: "org.example.hi", Job, Count, Hi, MAX: 3 };
    const hi = commandsOf({} as Pick<RuntimeApi, "run">, api);
    expectTypeOf(hi).toEqualTypeOf<{
      readonly job: Call<typeof Job>;
      readonly count: Call<typeof Count>;
    }>();
    const ctx = {} as Ctx;
    expectTypeOf(ctx.commands(api).job).toEqualTypeOf<Call<typeof Job>>();
    expectTypeOf(ctx.command(Count)).toEqualTypeOf<Call<typeof Count>>();
    // @ts-expect-error an adapter token is no command
    void hi.hi;
  });
});
