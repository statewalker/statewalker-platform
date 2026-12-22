// What breaking the rule of one dynamic worker per object costs (statewalker/statewalker-root#984;
// ADR generic-fragment-do-and-run-time-loaded-code point 4): `k` distinct dynamic workers in
// flight at once, from one Durable Object (`LimitsDO`) or from one request of the Worker.
// Cloudflare documents 10 and 4; no local host enforces either.
import { DurableObject } from "cloudflare:workers";

interface Loader {
  get(
    id: string,
    code: () => unknown,
  ): { getEntrypoint(): { fetch(url: string): Promise<Response> } };
}
export interface LimitsEnv {
  LOADER: Loader;
  LIMITS: { getByName(name: string): { inFlight(k: number, run: string): Promise<InFlight> } };
}
/** How many of `k` answered, and the first refusal. */
export interface InFlight {
  k: number;
  answered: number;
  error: string | null;
}

/** `k` dynamic workers of `run`, each held in flight for a second, called at once. */
export async function inFlight(loader: Loader, k: number, run: string): Promise<InFlight> {
  const replies = await Promise.allSettled(
    Array.from({ length: k }, async (_, i) => {
      const worker = loader.get(`limits-${run}-${i}`, () => ({
        compatibilityDate: "2026-11-01",
        mainModule: "main.js",
        modules: {
          "main.js": `export default { async fetch() {
  await new Promise((r) => setTimeout(r, 1000));
  return new Response("${i}");
} };`,
        },
      }));
      return (await worker.getEntrypoint().fetch("http://limits/")).text();
    }),
  );
  const refused = replies.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  return {
    k,
    answered: replies.filter((r) => r.status === "fulfilled").length,
    error: refused ? String(refused.reason?.message ?? refused.reason) : null,
  };
}

export class LimitsDO extends DurableObject<LimitsEnv> {
  inFlight(k: number, run: string) {
    return inFlight(this.env.LOADER, k, run);
  }
}
