// The cost of an adapter created per call (statewalker/statewalker-root#1004): a command reaching
// its fragment's adapter with `ctx.get(Token)`, which the kernel creates for the call's caller,
// against the old form, `workspace.require(Token)`, whose adapter the workspace keeps. Each runs
// the whole command as the runtime does (its context made, its adapter reached, one call to the
// server part, here answered at once). Run from the repository's root:
//   pnpm exec tsx --conditions=source packages/core.kernel/tests/adapter-cost.measure.ts

import {
  adapter,
  adapterToken,
  command,
  commandToken,
  contribute,
  defineFragment,
  Registry,
  Workspace,
} from "../src/index.js";

interface Counter {
  count(): Promise<number>;
}
const Counter = adapterToken<Counter>("org.example.cost/counter");
const server = { count: () => 1 };
const PerCall = commandToken("org.example.cost/per-call", {
  title: "Per call",
  output: { type: "number" },
});
const Kept = commandToken<Record<string, never>, number>("org.example.cost/kept");

const registry = new Registry();
const workspace = new Workspace({ id: "t/w", registry, mounts: [] });
contribute(
  registry,
  defineFragment({
    id: "org.example.cost",
    version: "1.0.0",
    server,
    contributes: () => [
      adapter<Counter, typeof server>(Counter, (f) => ({ count: () => f.server.count() })),
      command(PerCall, async (ctx) => ctx.get(Counter).count()),
      command(Kept, async ({ workspace }) => workspace.require(Counter).count(), "Kept"),
    ],
  }),
  // the server part, answering at once: the bench measures the runtime half only
  async () => 1,
  { workspace, runtime: {} as never },
);
const perCall = registry.command(PerCall.id);
const kept = registry.command(Kept.id);
if (!perCall || !kept) throw new Error("not contributed");
const caller = "a caller's token";

/** The mean time of one `run()`, in nanoseconds, over `n` calls after a warm-up. */
async function measure(run: () => Promise<unknown>, n = 200_000): Promise<number> {
  for (let i = 0; i < 20_000; i++) await run();
  const start = performance.now();
  for (let i = 0; i < n; i++) await run();
  return ((performance.now() - start) * 1e6) / n;
}

const rounds = 5;
const results = { perCall: [] as number[], kept: [] as number[] };
for (let r = 0; r < rounds; r++) {
  results.perCall.push(await measure(() => perCall.run({}, caller)));
  results.kept.push(await measure(() => kept.run({}, caller)));
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const a = median(results.perCall);
const b = median(results.kept);
console.log(`ctx.get(Token), an adapter created per call: ${a.toFixed(0)} ns per command`);
console.log(`workspace.require(Token), the adapter kept:   ${b.toFixed(0)} ns per command`);
console.log(`the adapter per call costs ${(a - b).toFixed(0)} ns more (${rounds} rounds, medians)`);
