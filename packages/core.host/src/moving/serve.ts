// A server's end of the moves (../moving.ts): what it answers under /moves/, to a tab that brings an
// application or takes one.

import type { RuntimeParts } from "../parts.js";
import { checkArrival } from "./check.js";
import {
  type Ask,
  askTake,
  firm,
  type MoveLog,
  type MoveNote,
  MoveRefused,
  type MovingHost,
  now,
  partsOf,
  restore,
  type Step,
  stepOf,
} from "./host.js";
import { cancelHere, movedBefore, stopAll } from "./stop.js";
import { encodeMove, readMove } from "./wire.js";

/** How long an application that was sent waits for its hand-over, before it goes on here. */
const CLAIM_MS = 120_000;

const gone = ({ before: _, ...note }: MoveNote): MoveNote => ({
  ...note,
  state: "gone",
  at: now(),
});

/** An application with nothing in it, to ask whether its address may be taken. */
const nothingAt = (id: string): RuntimeParts => ({
  id,
  owner: id.split("/")[0] ?? "",
  application: { id: "", version: "" },
  fragments: [],
  storages: [],
  objects: [],
  workflows: [],
  unlisted: [],
  bytes: 0,
});

/** The server's end: `answer` answers the requests under `/moves/`, undefined for any other;
 * `recover` puts right what a stop of the server left half way, before it serves. */
export function arrivals(
  host: MovingHost & Required<Pick<MovingHost, "deserialize">>,
  log: MoveLog,
  { claimMs = CLAIM_MS }: { claimMs?: number } = {},
) {
  /** The Worker, asked as whoever sent `request`. */
  const asCaller =
    (request: Request): Ask =>
    (path, init) =>
      host.fetch(
        new Request(new URL(path, request.url), {
          ...init,
          headers: { authorization: request.headers.get("authorization") ?? "" },
        }),
      );
  /** Whether the caller may bring an application to this address: the Worker decides. */
  const mayBring = async (request: Request, runtime: string, parts?: RuntimeParts) => {
    const { reasons } = await askTake(asCaller(request), parts ?? nothingAt(runtime));
    const no = parts ? firm(reasons) : reasons.filter((r) => r.kind === "permission");
    if (!no.length) return;
    const status = no.some((r) => r.kind === "permission") ? 403 : 409;
    throw new MoveRefused(status, no.map((r) => r.message).join("; "), no);
  };
  /** The move `moveId`, if it brings the application at this address: `receive` stored so. */
  const brings = (runtime: string, moveId: string) => {
    const move = host.moves.get(moveId);
    return move?.direction === "in" && move.peer === runtime;
  };
  const callerOf = async (request: Request): Promise<string | undefined> => {
    const res = await asCaller(request)("/.well-known/host.json", { method: "GET" });
    return ((await res.json()) as { caller?: { user?: string } }).caller?.user;
  };
  /** The note of the application, for who took it and for its owner by the address. */
  const noteFor = async (request: Request, runtime: string, moveId?: string) => {
    const note = await log.get(runtime);
    const user = note && (await callerOf(request));
    const theirs = !!user && (user === note.by || user === note.owner);
    if (!theirs || (moveId && moveId !== note.moveId)) throw new MoveRefused(404, "No such move");
    return note;
  };
  /** The runtime is active here (again): in this host's lists, on loan to nobody. */
  const settle = (runtime: string) => host.object("runtime", runtime).call("arrived", []);

  const undo = async (note: MoveNote) => {
    // its hand-over came first
    if (host.moves.get(note.moveId)?.state === "handed-over") return;
    await cancelHere(host, note.moveId);
    await settle(note.runtime); // a hand-over that failed may have lent it already
    await restore(log, note);
  };

  const tookBack = async (note: MoveNote) => {
    await settle(note.runtime);
    await log.put({ ...note, state: "here", at: now() });
  };

  const steps: Record<
    Step,
    (request: Request, runtime: string, moveId: string) => Promise<unknown>
  > = {
    async receive(request, runtime, moveId) {
      await mayBring(request, runtime); // before its body is read
      const { parts, moved } = await readMove(request);
      if (parts?.id !== runtime || moved?.moveId !== moveId)
        throw new MoveRefused(400, "Not this move");
      await mayBring(request, runtime, parts);
      const earlier = movedBefore(host, await log.get(runtime));
      const [missing] = await checkArrival(host, parts, moved.objects, earlier);
      if (missing) throw new MoveRefused(400, `${missing.name} is missing from the move`);
      await host.moves.receive({ ...moved, from: runtime });
    },
    async open(request, runtime, moveId) {
      await mayBring(request, runtime);
      if (!brings(runtime, moveId)) throw new MoveRefused(404, "No such move");
      await host.moves.open(moveId);
      await settle(runtime);
      const { owner } = await partsOf(asCaller(request), runtime);
      await log.put({ moveId, runtime, to: "", state: "here", at: now(), owner });
    },
    async cancel(request, runtime, moveId) {
      const note = await log.get(runtime);
      if (note?.moveId === moveId && note.state === "leaving") {
        await undo(await noteFor(request, runtime, moveId));
        return;
      }
      await mayBring(request, runtime);
      if (brings(runtime, moveId)) await host.moves.cancel(moveId);
    },

    async send(request, runtime, moveId) {
      const { to } = (await request.json()) as { to?: unknown };
      // only who may hear what the application is made of, its owners
      const parts = () => partsOf(asCaller(request), runtime);
      const { owner } = await parts();
      const by = await callerOf(request);
      const before = await log.get(runtime);
      const place = String(to ?? "").slice(0, 200) || "another place";
      const note: MoveNote = {
        moveId,
        runtime,
        to: place,
        state: "leaving",
        at: now(),
        owner,
        ...(by ? { by } : {}),
        ...(before ? { before } : {}),
      };
      const sent = await stopAll(host, log, note, parts).catch(async (e) => {
        await restore(log, note);
        throw e;
      });
      const claim = setTimeout(async () => {
        const kept = await log.get(runtime);
        if (kept?.moveId === sent.moved.moveId && kept.state === "leaving")
          await undo(kept).catch((e) => console.error(`${runtime} was not claimed, and:`, e));
      }, claimMs);
      (claim as { unref?(): void }).unref?.();
      return new Response(encodeMove(sent), {
        headers: { "content-type": "application/octet-stream" },
      });
    },
    async "hand-over"(request, runtime, moveId) {
      const note = await noteFor(request, runtime, moveId);
      if (note.state === "gone") return;
      if (note.state !== "leaving") throw new MoveRefused(409, "The application goes on here");
      // off the owner's list; on loan, it may come back whoever else may bring applications here
      await host.object("profile", note.owner ?? "").call("lendRuntime", [runtime]);
      await host.moves.handOver(moveId);
      await log.put(gone(note));
    },
    async state(request, runtime) {
      const note = await noteFor(request, runtime).catch(() => undefined);
      if (!note) return; // never moved, or not theirs to know
      const { to, state, at, by, moveId } = note;
      return { runtime, moveId, to, state, at, by };
    },
    async "take-back"(request, runtime) {
      const note = await noteFor(request, runtime);
      if (note.state !== "gone") return;
      await host.moves.takeBack(note.moveId);
      await tookBack(note);
    },
  };

  return {
    async answer(request: Request): Promise<Response | undefined> {
      const at = request.method === "POST" ? stepOf(request.url) : undefined;
      if (!at) return undefined;
      try {
        const value = await steps[at.step](request, at.runtime, at.moveId);
        return value instanceof Response ? value : Response.json({ value: value ?? null });
      } catch (e) {
        const { status, reasons } =
          e instanceof MoveRefused ? e : { status: 500, reasons: undefined };
        const code = { 403: "forbidden", 404: "not-found", 500: "internal" }[status] ?? "refused";
        const message = String((e as Error)?.message ?? e);
        return Response.json(
          { error: { code, message, ...(reasons ? { data: { reasons } } : {}) } },
          { status },
        );
      }
    },
    async recover(): Promise<void> {
      for (const note of await log.list()) {
        const { state } = host.moves.get(note.moveId) ?? {};
        if (note.state === "gone" && state === "taken-back") await tookBack(note);
        if (note.state !== "leaving") continue;
        if (state === "handed-over") await log.put(gone(note));
        else await undo(note);
      }
    },
  };
}
