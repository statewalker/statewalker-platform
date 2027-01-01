// A turn that goes on after its call stopped waiting for it (src/watch.ts): counted to its end,
// stopped at the monthly limit, also when it outlives the token it began with.

import { expect, test } from "vitest";
import type { ModelUse } from "../src/api.ts";
import type { HarnessCall } from "../src/server.ts";
import { useOf, watchTurn } from "../src/watch.ts";

/** A harness whose turn asks the model once more, for ten tokens, each time it is read. */
function harness(ends: number, tokenReads = Number.POSITIVE_INFINITY) {
  const used = new Map<string, number>();
  const counted: { use: ModelUse; ended: boolean }[] = [];
  let requests = 0;
  let cancelled = false;
  return {
    counted,
    cancelled: () => cancelled,
    async harness({ path, token }: HarnessCall) {
      used.set(token, (used.get(token) ?? 0) + 1);
      if ((used.get(token) ?? 0) > tokenReads) return { status: 401, body: {} };
      if (path.endsWith("/cancel")) {
        cancelled = true;
        return { status: 200, body: {} };
      }
      requests += 1;
      const status = cancelled ? "cancelled" : requests >= ends ? "completed" : "running";
      return {
        status: 200,
        body: { status, usage: { requests, input_tokens: requests * 10, output_tokens: 0 } },
      };
    },
    async count(_id: string, use: ModelUse, ended: boolean, limit?: number) {
      counted.push({ use, ended });
      return limit && use.input >= limit ? "over" : undefined;
    },
  };
}
const minting = () => {
  let n = 0;
  return () => `t${++n}`;
};

test("it is counted to its end, with another token when the first one is over", async () => {
  const h = harness(5, 2);
  await watchTurn(h, { mint: minting() }, "turn", 1);
  expect(h.counted.map((c) => c.use.input)).toEqual([10, 20, 30, 40, 50]);
  expect(h.counted.at(-1)?.ended).toBe(true);
  expect(h.cancelled()).toBe(false);
});

test("it is stopped at the limit", async () => {
  const h = harness(100);
  await watchTurn(h, { mint: minting(), limit: 30 }, "turn", 1);
  expect(h.cancelled()).toBe(true);
  expect(h.counted).toHaveLength(4);
});

test("a harness that does not answer ends the watch: the next message counts the turn", async () => {
  await expect(watchTurn(harness(5, 0), { mint: minting() }, "turn", 1)).rejects.toThrow("401");
});

test("the tokens put in the provider's cache are read too", () => {
  const usage = {
    requests: 1,
    input_tokens: 3,
    cached_tokens: 4,
    cache_write_tokens: 2000,
    output_tokens: 5,
    cost: 0,
  };
  expect(useOf({ usage })).toEqual({ requests: 1, input: 2007, cached: 4, output: 5 });
});
