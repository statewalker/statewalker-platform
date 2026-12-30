// Turns nobody follows any more (statewalker/statewalker-root#1187): one that goes on past the time
// a call waits for it is still counted, and stopped at the owner's monthly limit.

import type { ModelUse } from "./api.js";
import type { HarnessApi } from "./server.js";

// biome-ignore lint/suspicious/noExplicitAny: the harness's turns, as JSON
type Item = any;

/** The states of a turn that goes on. */
export const RUNNING = new Set(["queued", "running"]);

const turnPath = (id: string) => `/v1/turns/${encodeURIComponent(id)}`;

/** What a turn used so far, as the harness totals its requests. It counts the tokens put in the
 * provider's cache nowhere but in the cost: `UNIT_COST` makes the cost their number. */
export const useOf = (turn: Item): ModelUse => {
  const u = turn.usage ?? {};
  const cached = Number(u.cached_tokens) || 0;
  return {
    input: (Number(u.input_tokens) || 0) + cached + Math.round(Number(u.cost) || 0),
    output: Number(u.output_tokens) || 0,
    cached,
    requests: Number(u.requests) || 0,
  };
};

/** The model's prices for the harness, per million tokens: only a token put in the cache costs, one
 * each. No price is known here, and the harness shows none. */
export const UNIT_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000 };

/** Stops a turn that goes on. */
export const cancelTurn = (server: Pick<HarnessApi, "harness">, token: string, id: string) =>
  server.harness({ method: "POST", path: `${turnPath(id)}/cancel`, token });

/** Counts what the turn uses until it ends, and stops it at `limit`; read every `every` ms. A turn
 * may outlive the token it began with: `mint` gives another. */
export async function watchTurn(
  server: Pick<HarnessApi, "harness" | "count">,
  { mint, limit }: { mint: () => string; limit?: number },
  id: string,
  every: number,
): Promise<void> {
  const read = () => server.harness({ method: "GET", path: turnPath(id), token });
  let token = mint();
  for (let over = false; ; ) {
    let { status, body } = await read();
    if (status === 401) {
      token = mint();
      ({ status, body } = await read());
    }
    if (status !== 200) throw new Error(`the agent answered ${status}`);
    const ended = !RUNNING.has((body as Item).status);
    const why = await server.count(id, useOf(body), ended, limit);
    if (ended) return;
    if (why && !over) {
      over = true;
      await cancelTurn(server, token, id);
    }
    await new Promise((r) => setTimeout(r, every));
  }
}
