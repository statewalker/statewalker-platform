// A tab's end of the moves (../moving.ts): it brings its application to a server, or takes one from
// there. Every step is the tab's to ask for, so what is left half way is the tab's to put right.

import type { TakeAnswer, TakeReason } from "../parts.js";
import { PEOPLE } from "../people.js";
import { checkArrival } from "./check.js";
import {
  type Ask,
  askTake,
  firm,
  type MoveLog,
  type MoveNote,
  MoveRefused,
  type MovingHost,
  movePath,
  now,
  oneByOne,
  ownWorker,
  partsOf,
  restore,
  type Step,
} from "./host.js";
import { cancelHere, movedBefore, stopAll } from "./stop.js";
import { encodeMove, readMove } from "./wire.js";

export interface MoveRequest {
  runtime: string;
  /** The server's address. */
  to: string;
  /** The person's token here, and there. */
  token: string;
  theirToken: string;
  /** Go without what can't move (`TakeReason.optional`). */
  without?: boolean;
  /** What this place calls itself, for the server it takes an application from. */
  place?: string;
}

export type MoveAnswer = { ok: true; note: MoveNote } | { ok: false; reasons: TakeReason[] };

type There = Pick<MoveRequest, "to" | "theirToken">;

/** The tab's end. `send`: how it reaches the server (`fetch`). */
export function departures(
  host: MovingHost,
  log: MoveLog,
  send: (request: Request) => Promise<Response> = (r) => fetch(r),
) {
  const theirs =
    ({ to, theirToken }: There): Ask =>
    (path, init) =>
      send(
        new Request(new URL(path, to), {
          ...init,
          headers: { ...init.headers, authorization: `Bearer ${theirToken}` },
        }),
      );
  /** Asks for a step of a move there: its answer, or why it was refused. */
  const step = async (
    { to, theirToken, runtime, moveId }: There & { runtime: string; moveId: string },
    name: Step,
    body?: BodyInit,
  ): Promise<Response> => {
    const path = movePath(runtime, moveId, name);
    const res = await theirs({ to, theirToken })(path, {
      method: "POST",
      ...(body ? { body, headers: { "content-type": "application/octet-stream" } } : {}),
    });
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && /^application\/(json|octet-stream)/.test(type)) return res;
    const { error } = (await res.json().catch(() => ({}))) as {
      error?: { message?: string; data?: { reasons?: TakeReason[] } };
    };
    throw new MoveRefused(
      res.ok ? 502 : res.status,
      error?.message ?? `${new URL(to).host} moves no applications`,
      error?.data?.reasons,
    );
  };
  /** Runs what must not stop the rest: the other side puts it right by itself later. */
  const quietly = (work: Promise<unknown>) =>
    work.then(
      () => true,
      () => false,
    );

  /** `move`'s last step, repeated until it is answered: whoever calls tries again later. The server
   * may have given the move up (it took back the application it had lent): this copy is then the
   * only one of what was done here, and goes on. */
  const opened = async (note: MoveNote, theirToken: string): Promise<MoveNote> => {
    try {
      await step({ ...note, theirToken }, "open");
    } catch (e) {
      if (e instanceof MoveRefused && e.status === 410) await tookBack(note);
      throw e;
    }
    const { before: _, ...gone } = { ...note, state: "gone" as const, at: now() };
    await log.put(gone);
    return gone;
  };

  const tookBack = async (note: MoveNote) => {
    await host.moves.takeBack(note.moveId);
    await host.object("runtime", note.runtime).call("arrived", []);
    await restore(log, note);
  };

  /** `take`'s last steps, repeated until they are answered. The server's word on the hand-over
   * decides: refused, what came is forgotten here. */
  const claimed = async (note: MoveNote, theirToken: string): Promise<MoveNote> => {
    if (host.moves.get(note.moveId)?.state === "received")
      try {
        await step({ ...note, theirToken }, "hand-over");
      } catch (e) {
        // no answer, or the server is in trouble: it may have handed it over
        if (!(e instanceof MoveRefused) || e.status >= 500 || e.status === 401) throw e;
        await cancelHere(host, note.moveId);
        await restore(log, note);
        throw e;
      }
    return settled(note);
  };
  const settled = async ({ before: _, ...note }: MoveNote): Promise<MoveNote> => {
    await host.moves.open(note.moveId);
    await host.object("runtime", note.runtime).call("arrived", []);
    const at = now();
    const here: MoveNote = { ...note, state: "here", at, from: { place: note.to, at } };
    await log.put(here);
    return here;
  };

  const refusedBy = (d: MoveRequest, { reasons }: TakeAnswer) => {
    const no = d.without ? firm(reasons) : reasons;
    return no.length ? { ok: false as const, reasons: no } : undefined;
  };
  const here = (d: MoveRequest) => ownWorker(host, d.token);

  /** The steps about one application, one after the other; and those that move now, which
   * whoever asks meanwhile must not take for left half way. */
  const inTurn = oneByOne();
  const underWay = new Set<string>();
  const alone = async <T>(runtime: string, work: () => Promise<T>): Promise<T> => {
    if (underWay.has(runtime)) throw new MoveRefused(409, "The application is moving already");
    underWay.add(runtime);
    try {
      return await inTurn(runtime, work);
    } finally {
      underWay.delete(runtime);
    }
  };

  const ends = {
    /** What the server says of this application, before anything is stopped. */
    async ask(d: MoveRequest): Promise<TakeAnswer> {
      return askTake(theirs(d), await partsOf(here(d), d.runtime));
    },

    /** Moves the application to the server. Refused, or failed before the hand-over, it goes on
     * here; failed after, it is the server's, and `resume` finishes the move. */
    async move(d: MoveRequest): Promise<MoveAnswer> {
      const parts = () => partsOf(here(d), d.runtime);
      const no = refusedBy(d, await askTake(theirs(d), await parts()));
      if (no) return no;
      const before = await log.get(d.runtime);
      // what the server still holds of a move undone while it could not be reached
      if (before?.state === "undone") await step({ ...before, theirToken: d.theirToken }, "cancel");
      const last = before?.state === "undone" ? before.before : before;
      let note: MoveNote = {
        moveId: crypto.randomUUID(),
        runtime: d.runtime,
        to: d.to,
        state: "leaving",
        at: now(),
        ...(last ? { before: last } : {}),
      };
      let owner: string;
      try {
        const stopped = await stopAll(host, log, note, parts);
        owner = stopped.parts.owner;
        note = { ...note, moveId: stopped.moved.moveId };
        await step({ ...note, theirToken: d.theirToken }, "receive", encodeMove(stopped));
        // said before it is done: a stop between the two is seen in what CellB keeps
        await log.put({ ...note, state: "opening" });
        await host.moves.handOver(note.moveId);
      } catch (e) {
        await ends.undo((await log.get(d.runtime)) ?? note, d.theirToken);
        if (e instanceof MoveRefused && e.reasons) return { ok: false, reasons: e.reasons };
        throw e;
      }
      await quietly(host.object("profile", owner).call("unlistRuntime", [d.runtime]));
      await quietly(host.object("profile", PEOPLE).call("hostForgetApplication", [d.runtime]));
      return { ok: true, note: await opened({ ...note, state: "opening" }, d.theirToken) };
    },

    /** What this place says of the server's application. */
    async askHere(d: MoveRequest): Promise<TakeAnswer> {
      return askTake(here(d), await partsOf(theirs(d), d.runtime));
    },

    /** Takes the application from the server. Refused, or failed before the server handed it over,
     * it goes on there; failed after, it is this place's, and `resume` finishes the move. */
    async take(d: MoveRequest): Promise<MoveAnswer> {
      if ((await ends.state(d.runtime))?.state === "taking") {
        const note = await ends.resume(d.runtime, d.theirToken).catch(async (e) => {
          // the server kept it meanwhile: it is asked for again
          if ((await ends.state(d.runtime))?.state === "taking") throw e;
        });
        if (note?.state === "here") return { ok: true, note };
      }
      const no = refusedBy(d, await askTake(here(d), await partsOf(theirs(d), d.runtime)));
      if (no) return no;
      const before = await log.get(d.runtime);
      const asked: MoveNote = {
        moveId: crypto.randomUUID(),
        runtime: d.runtime,
        to: d.to,
        state: "taking",
        at: now(),
        ...(before ? { before } : {}),
      };
      await log.put(asked);
      let note = asked;
      try {
        const place = JSON.stringify({ to: d.place });
        const { parts, moved } = await readMove(
          await step({ ...asked, theirToken: d.theirToken }, "send", place),
        );
        note = { ...asked, moveId: moved.moveId };
        await log.put(note);
        const [missing] = await checkArrival(host, parts, moved.objects, movedBefore(host, before));
        if (missing || parts.id !== d.runtime)
          throw new MoveRefused(502, "The server sent another application");
        await host.moves.receive({ ...moved, from: d.runtime });
      } catch (e) {
        await cancelHere(host, note.moveId);
        await restore(log, note);
        await quietly(step({ ...note, theirToken: d.theirToken }, "cancel"));
        throw e;
      }
      return { ok: true, note: await claimed(note, d.theirToken) };
    },

    /** Undoes a move that was not handed over: the application goes on here at once; the server
     * forgets it when it can be reached (`theirToken`). */
    async undo(note: MoveNote, theirToken?: string): Promise<void> {
      await cancelHere(host, note.moveId);
      await log.put({ ...note, state: "undone" });
      if (theirToken && (await quietly(step({ ...note, theirToken }, "cancel"))))
        await restore(log, note);
    },

    /** Where the application is: undefined when it has always been here. A move that stopped before
     * the hand-over (the page closed) is undone first. */
    async state(runtime: string): Promise<MoveNote | undefined> {
      const note = await log.get(runtime);
      const cellb = note && host.moves.get(note.moveId)?.state;
      switch (note?.state) {
        case "undone":
          return note.before;
        case "taking":
          if (cellb === "received") return note;
          if (cellb === "opening" || cellb === "opened") return settled(note);
          await restore(log, note);
          return note.before;
        case "leaving":
        case "opening":
          if (cellb === "handed-over") return { ...note, state: "opening" };
          if (cellb === "taken-back") await tookBack(note);
          else await ends.undo(note);
          return note.before;
        default:
          return note;
      }
    },

    /** Finishes a move whose last step was not answered. */
    async resume(runtime: string, theirToken: string): Promise<MoveNote | undefined> {
      const note = await ends.state(runtime);
      if (note?.state === "opening") return opened(note, theirToken);
      if (note?.state === "taking") return claimed(note, theirToken);
      return note;
    },

    /** Puts right, before anything runs here, what the page's end left half way. */
    async recover(): Promise<void> {
      for (const { runtime } of await log.list()) await ends.state(runtime);
    },
  };
  return {
    ask: ends.ask,
    askHere: ends.askHere,
    recover: ends.recover,
    move: (d: MoveRequest) => alone(d.runtime, () => ends.move(d)),
    take: (d: MoveRequest) => alone(d.runtime, () => ends.take(d)),
    /** While it moves, where it was before. */
    state: async (runtime: string): Promise<MoveNote | undefined> => {
      if (!underWay.has(runtime)) return inTurn(runtime, () => ends.state(runtime));
      const note = await log.get(runtime);
      return note?.state === "gone" || note?.state === "here" ? note : note?.before;
    },
    resume: (runtime: string, theirToken: string) =>
      inTurn(runtime, () => ends.resume(runtime, theirToken)),
  };
}
