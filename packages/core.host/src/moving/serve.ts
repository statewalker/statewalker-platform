// A server's end of the moves (../moving.ts): what it answers under /moves/, to a tab that brings an
// application or takes one.

import { publicNameAt } from "../addresses.js";
import type { Env } from "../env.js";
import { PEOPLE } from "../people.js";
import { arrivalsOf, type RuntimeParts } from "../parts.js";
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
  oneByOne,
  partsOf,
  restore,
  type Step,
  stepOf,
} from "./host.js";
import { cancelHere, movedBefore, stopAll } from "./stop.js";
import { encodeMove, readMove, readUpTo, type Sent } from "./wire.js";

/** How long an application that was sent waits for its hand-over, before it goes on here. */
const CLAIM_MS = 120_000;

/** What is sent beside the application's own bytes, at most. */
const OVERHEAD = 1024 * 1024;

/** How many cancelled moves are remembered, for a step of theirs that comes late. */
const MAX_CANCELLED = 1000;

const gone = ({ before: _, ...note }: MoveNote): MoveNote => ({
  ...note,
  state: "gone",
  at: now(),
});

/** Of an application that never moved. */
const NONE: Partial<MoveNote> = {};

/** What `send` brings: the name of the place that asks. */
async function placeIn(request: Request): Promise<unknown> {
  const text = new TextDecoder().decode(await readUpTo(request, 10_000, "Too much to ask"));
  try {
    return JSON.parse(text);
  } catch {
    throw new MoveRefused(400, "Not the place it goes to");
  }
}

/** The Worker's variables that say which host names are sites', not the platform's. */
type Sites = Pick<Env, "PUBLIC_ORIGIN" | "AUTH_HOST">;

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

/** Whether `moveId`, a tab's, is the move `kept` here: `stopAll` numbers its later tries. */
const isMove = (kept: string, moveId: string) =>
  kept === moveId || (kept.startsWith(`${moveId}.`) && /^\d+$/.test(kept.slice(moveId.length + 1)));

/** The server's end: `answer` answers the requests under `/moves/`, undefined for any other;
 * `sites`: the Worker's own variables; `recover` puts right what a stop of the server left half way, before it serves. */
export function arrivals(
  host: MovingHost & Required<Pick<MovingHost, "deserialize">>,
  log: MoveLog,
  { claimMs = CLAIM_MS, sites = {} }: { claimMs?: number; sites?: Sites } = {},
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
  /** Whether the caller may bring an application to this address: the Worker decides. Answers how
   * many bytes they may bring, where there is a limit. */
  const mayBring = async (request: Request, runtime: string, parts?: RuntimeParts) => {
    const { reasons, left } = await askTake(asCaller(request), parts ?? nothingAt(runtime));
    const no = parts ? firm(reasons) : reasons.filter((r) => r.kind === "permission");
    if (!no.length) return left;
    const status = no.some((r) => r.kind === "permission") ? 403 : 409;
    throw new MoveRefused(status, no.map((r) => r.message).join("; "), no);
  };
  /** The move `moveId`, if it brings the application at this address: `receive` stored so. */
  const brings = (runtime: string, moveId: string) => {
    const move = host.moves.get(moveId);
    return move?.direction === "in" && move.peer === runtime;
  };
  /** The person who may do a step of the runtime's move: an owner of its address, whose token is
   * good for it. Whether they may bring one that is not here yet, `mayBring` says. */
  const mover = async (request: Request, runtime: string, note = NONE): Promise<string> => {
    const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw new MoveRefused(401, "No token");
    const revoked =
      note.state === "here"
        ? await host.object("runtime", runtime).call("revocations", [])
        : (note.revoked ?? []);
    const owner = note.owner ?? nothingAt(runtime).owner;
    const who = (await host
      .object("runtime", arrivalsOf(runtime))
      .call("mover", [token, runtime, owner, revoked])) as
      | { user: string }
      | { status: number; error: string };
    if ("error" in who) throw new MoveRefused(who.status, who.error);
    return who.user;
  };
  /** The note of the application, for who may move it. */
  const noteFor = async (request: Request, runtime: string, moveId?: string) => {
    const note = await log.get(runtime);
    const hidden = () => new MoveRefused(404, "No such move");
    if (!note) throw hidden();
    await mover(request, runtime, note).catch((e) => {
      throw e instanceof MoveRefused && e.status === 403 ? hidden() : e;
    });
    if (moveId && !isMove(note.moveId, moveId)) throw hidden();
    return note;
  };
  /** One step of a runtime's move at a time: a cancel waits for the send it follows. */
  const inTurn = oneByOne();
  /** The moves cancelled here: a step that a lost connection held back comes to nothing. */
  const cancelled = new Set<string>();
  const forget = (moveId: string) => {
    cancelled.add(moveId);
    for (const old of cancelled) {
      if (cancelled.size <= MAX_CANCELLED) break;
      cancelled.delete(old);
    }
  };
  const notCancelled = (moveId: string) => {
    if (cancelled.has(moveId)) throw new MoveRefused(409, "The move was cancelled");
  };
  /** The runtime is active here (again): in this host's lists, on loan to nobody. */
  const settle = (runtime: string) => host.object("runtime", runtime).call("arrived", []);

  const undo = async (note: MoveNote) => {
    // its hand-over came first
    if (host.moves.get(note.moveId)?.state === "handed-over") return log.put(gone(note));
    await cancelHere(host, note.moveId);
    await settle(note.runtime); // a hand-over that failed may have lent it already
    await restore(log, note);
  };

  /** Opens what came, or finds it opened before, and notes it once: the application may have left
   * again since. */
  const opened = async (runtime: string, moveId: string) => {
    await host.moves.open(moveId);
    const at = host.moves.get(moveId)?.at;
    const note = await log.get(runtime);
    if (note && at && note.at >= at) return;
    const owner = (await settle(runtime)) as string;
    await log.put({ moveId, runtime, to: "", state: "here", at: now(), owner });
  };

  const tookBack = async (note: MoveNote) => {
    await settle(note.runtime);
    await log.put({ ...note, state: "here", at: now() });
  };

  /** Undoes what was sent and never claimed. */
  const claimBy = (runtime: string, moveId: string) => {
    const claim = setTimeout(() => {
      inTurn(runtime, async () => {
        const kept = await log.get(runtime);
        if (kept?.state === "leaving" && isMove(kept.moveId, moveId)) await undo(kept);
      }).catch((e) => console.error(`${runtime} was not claimed, and:`, e));
    }, claimMs);
    (claim as { unref?(): void }).unref?.();
  };

  /** `body`: what the step brought, read before its turn, however long that took. */
  type Does = (
    request: Request,
    runtime: string,
    moveId: string,
    body?: unknown,
  ) => Promise<unknown>;
  const steps: Record<Step, Does> = {
    async receive(request, runtime, moveId, body) {
      const { parts, moved } = body as Sent;
      if (parts?.id !== runtime || moved?.moveId !== moveId)
        throw new MoveRefused(400, "Not this move");
      notCancelled(moveId);
      const note = await log.get(runtime);
      await mover(request, runtime, note);
      await mayBring(request, runtime, parts);
      const [missing] = await checkArrival(host, parts, moved.objects, movedBefore(host, note));
      if (missing) throw new MoveRefused(400, `${missing.name} is missing from the move`);
      if (note?.state === "gone") {
        const other = note.coming !== moveId && note.coming;
        if (other && host.moves.get(other)?.state === "received")
          throw new MoveRefused(409, "The application is on its way back already");
        await log.put({ ...note, coming: moveId });
      }
      // what is received takes room here, opened or not
      if (
        !(await host.object("runtime", arrivalsOf(runtime)).call("expects", [runtime, parts.owner]))
      )
        throw new MoveRefused(403, "You can have no more applications here");
      await host.moves.receive({ ...moved, from: runtime });
    },
    async open(request, runtime, moveId) {
      // `receive` was let in: whether this host takes applications is not asked again
      await mover(request, runtime, await log.get(runtime));
      const known = brings(runtime, moveId) && host.moves.get(moveId)?.state !== "cancelled";
      if (!known) {
        forget(moveId); // the other side goes on with its own
        throw new MoveRefused(410, "The move was given up here");
      }
      await opened(runtime, moveId);
    },
    async cancel(request, runtime, moveId) {
      const note = await log.get(runtime);
      await mover(request, runtime, note);
      forget(moveId);
      if (note?.state === "leaving" && isMove(note.moveId, moveId)) await undo(note);
      else if (brings(runtime, moveId) && host.moves.get(moveId)?.state === "received")
        await host.moves.cancel(moveId);
    },

    async send(request, runtime, moveId, body) {
      const { to } = (body ?? {}) as { to?: unknown };
      // only who may hear what the application is made of, its owners
      const parts = () => partsOf(asCaller(request), runtime);
      const { owner } = await parts();
      notCancelled(moveId);
      const last = await log.get(runtime);
      // an undoing that did not end: it is here, or its parts would not be told
      const before = last?.state === "leaving" ? last.before : last;
      const by = await mover(request, runtime, { ...NONE, owner });
      const revoked = (await host.object("runtime", runtime).call("revocations", [])) as string[];
      const place = String(to ?? "").slice(0, 200) || "another place";
      const note: MoveNote = {
        moveId,
        runtime,
        to: place,
        state: "leaving",
        at: now(),
        owner,
        by,
        revoked,
        ...(before ? { before } : {}),
      };
      const sent = await stopAll(host, log, note, parts).catch(async (e) => {
        const kept = await log.get(runtime);
        // still closed: its undoing is tried again later
        if (kept && host.moves.get(kept.moveId)?.state === "stopped") claimBy(runtime, moveId);
        else await restore(log, note);
        throw e;
      });
      claimBy(runtime, moveId);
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
      await host.moves.handOver(note.moveId);
      // it says its ID and name again when it comes back
      await host.object("profile", PEOPLE).call("hostForgetApplication", [runtime]);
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
      // it was on its way back, and whoever brought it has not come to the end
      const { coming } = note;
      const its = coming && host.moves.get(coming)?.state;
      if (coming && (its === "opening" || its === "opened")) return opened(runtime, coming);
      if (coming) forget(coming);
      if (coming && its === "received") await host.moves.cancel(coming);
      await host.moves.takeBack(note.moveId);
      await tookBack(note);
    },
  };

  return {
    async answer(request: Request): Promise<Response | undefined> {
      const at = request.method === "POST" ? stepOf(request.url) : undefined;
      if (!at) return undefined;
      // a public address is a site's own, whatever the path
      const { hostname } = new URL(request.url);
      if (publicNameAt(sites.PUBLIC_ORIGIN, hostname, sites.AUTH_HOST) !== undefined)
        return undefined;
      try {
        const { step, runtime, moveId } = at;
        let body: unknown;
        if (step === "receive") {
          const left = await mayBring(request, runtime); // before its body is read
          body = await readMove(request, left === undefined ? left : left + OVERHEAD);
        } else if (step === "send") {
          await mover(request, runtime);
          body = await placeIn(request);
        }
        const value = await inTurn(runtime, () => steps[step](request, runtime, moveId, body));
        return value instanceof Response ? value : Response.json({ value: value ?? null });
      } catch (e) {
        const { status, reasons } =
          e instanceof MoveRefused ? e : { status: 500, reasons: undefined };
        const code =
          { 401: "unauthenticated", 403: "forbidden", 404: "not-found", 500: "internal" }[status] ??
          "refused";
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
        const back = note.coming && host.moves.get(note.coming)?.state;
        if (note.coming && (back === "opening" || back === "opened"))
          await opened(note.runtime, note.coming);
        if (note.state === "leaving") await undo(note);
      }
    },
  };
}
