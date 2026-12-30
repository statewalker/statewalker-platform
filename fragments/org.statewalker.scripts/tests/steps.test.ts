// The count of steps (src/steps.ts): it ends what never yields, and changes nothing else.

import { expect, test } from "vitest";
import { countSteps, STEPS_MODULE, stepsModule } from "../src/steps.js";

const asModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

/** The module `code`, its steps counted up to `limit`; `reset` starts the count anew. */
async function counted(code: string, limit: number) {
  const steps = asModule(stepsModule(limit));
  const { reset, end } = await import(steps);
  const text = countSteps(code).replace(`"./${STEPS_MODULE}"`, JSON.stringify(steps));
  return { reset, end, module: await import(asModule(text)) };
}

test.each([
  ["while", "export default () => { while (true) {} }"],
  ["for with no body", "export default () => { for (;;); }"],
  ["do", "export default () => { do { let a = 1; } while (true) }"],
  [
    "a loop that catches",
    "export default () => { while (true) { try { while (true) {} } catch {} } }",
  ],
  [
    "generator",
    "function* g() { while (true) yield 1; }\nexport default () => { for (const n of g()) n; }",
  ],
  [
    "queued calls of a function that is an expression",
    "const next = () => Promise.resolve().then(next);\nexport default () => next()",
  ],
  [
    "queued calls",
    "const next = async () => { await null; return next(); };\nexport default () => next()",
  ],
])("%s: ended past the limit", async (_, code) => {
  const { module } = await counted(code, 10_000);
  await expect((async () => module.default())()).rejects.toThrow(
    /too long without|ran for too long/,
  );
});

test("code within the limit answers as before, run after run", async () => {
  const { module, reset } = await counted(
    `function first(list) { "use strict"; outer: for (const row of list) for (const n of row) if (n > 1) break outer; else first.seen = n; return first.seen; }
class A { #n = 1; get n() { return this.#n; } static of() { return new A(); } }
class B extends A { constructor() { super(); this.m = /a+/.exec("caat")[0]; } }
export default (n) => { let s = 0; for (let i = 0; i < n; i++) s += i; do s++; while (s < 0); if (n) while (s < 0) s++; else s = -1; return [s, first([[1], [2]]), new B().m, A.of().n]; }`,
    60,
  );
  for (let i = 0; i < 3; i++) {
    reset();
    expect(module.default(10)).toEqual([46, 1, "aa", 1]);
  }
});

test("ended, nothing takes another step, also after a reset", async () => {
  const { module, reset, end } = await counted(
    "export default () => ({ a: [1].map((n) => n) });",
    9,
  );
  expect(module.default()).toEqual({ a: [1] });
  end();
  reset();
  expect(() => module.default()).toThrow(/ran for too long/);
});

test("every line stays where it was", () => {
  const code = "// a\nconst f = () => {\n  return 1;\n};\nwhile (f() < 0) f();\n";
  expect(countSteps(code).split("\n")).toHaveLength(code.split("\n").length);
});
