// What a page asks of the tab's worker about its application's moves.

import { MoveRefused } from "./host.js";
import type { departures, MoveRequest } from "./leave.js";

/** By POST: `MoveRequest` for `ask`, `move`, `ask-here` and `take`, `{ runtime, theirToken }` for
 * `resume`, `{ runtime }` for `state`. */
export const DEPARTURE_PATH = "/departures/";

/** Answers those, undefined for any other request. For a host only its own page can ask (a tab):
 * nothing here checks who asks. */
export function departureRoutes(ends: ReturnType<typeof departures>) {
  const does: Record<string, (body: MoveRequest) => Promise<unknown>> = {
    ask: (d) => ends.ask(d),
    move: (d) => ends.move(d),
    "ask-here": (d) => ends.askHere(d),
    take: (d) => ends.take(d),
    state: ({ runtime }) => ends.state(runtime),
    resume: ({ runtime, theirToken }) => ends.resume(runtime, theirToken),
  };
  return async (request: Request): Promise<Response | undefined> => {
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || !pathname.startsWith(DEPARTURE_PATH)) return undefined;
    const name = pathname.slice(DEPARTURE_PATH.length);
    const act = Object.hasOwn(does, name) ? does[name] : undefined;
    if (!act) return undefined;
    try {
      return Response.json({ value: (await act(await request.json())) ?? null });
    } catch (e) {
      const status = e instanceof MoveRefused ? e.status : 502;
      const message = String((e as Error)?.message ?? e);
      return Response.json({ error: { code: "not-moved", message } }, { status });
    }
  };
}
