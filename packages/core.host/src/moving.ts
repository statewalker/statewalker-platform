// A whole application moved, running, from one host to another
// (statewalker/statewalker-root#1222, #1223; ADR one-active-place). Both ends are hosts that run the
// application's Worker on CellB, whose `runtime.moves` stops chosen objects, carries them and opens
// them elsewhere. That is the host's, not the Worker's: no Durable Object may reach it, so this
// module sits beside the Worker, in the tab's worker (core.host.browser) and in the server's process
// (devkit.app.node), over what each gives it (`MovingHost`).
//
//   the source (`departures`)                     the target (`arrivals`), under /moves/
//   parts of the runtime
//   canTake? ──────────────────────────────────►  its Worker's public API
//   stop the objects
//   receive ───────────────────────────────────►  checked, stored, closed
//   hand over: from here only the target may
//   open ──────────────────────────────────────►  active: jobs and alarms go on
//
// Every step may be repeated with the same move id. Before the hand-over the source undoes the move
// alone; after it, it repeats `open` until it is answered: opened, or given up there (410), and then
// the source opens its own copy again.
//
// Nobody can call a tab, so it is the tab that takes an application from a server, too, and the
// server only answers:
//
//   the source (`arrivals`)                       the target (`departures().take`)
//   parts, under the person's token ───────────►  canTake?
//   send: stops the objects, and answers them ─►  checked, stored, closed
//   hand-over: from here only the target may ──►  active
//
// The server undoes a `send` that nobody claims within `CLAIM_MS`. Its own word decides: a target
// that asks later is refused, and forgets what it received. An application taken this way is on
// loan: its server keeps a closed copy, says who has it, lets it come back whoever else it takes
// applications from, and can take its copy back (`take-back`). What the borrower did since is then
// another history, which the server refuses.

export { checkArrival, objectId } from "./moving/check.js";
export * from "./moving/host.js";
export { departures, type MoveAnswer, type MoveRequest } from "./moving/leave.js";
export { DEPARTURE_PATH, departureRoutes } from "./moving/page.js";
export { arrivals } from "./moving/serve.js";
export { decodeMove, encodeMove } from "./moving/wire.js";
export type { RuntimeParts, TakeAnswer, TakeReason } from "./parts.js";
