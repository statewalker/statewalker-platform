// The server half of the notes fragment (statewalker/statewalker-root#259): its fragment DO keeps the
// notes in SQLite.
//
// As a fragment instance (statewalker/statewalker-root#735): one object per app runtime,
// `<user>/<name>/org.statewalker.notes`, reached only by the host through `NotesEntrypoint`
// (`serveFragment`); its methods take the envelope first and return cloneable values:
//
//   list(envelope)        → [{ id, text, at }], oldest first
//   add(envelope, text)   → { id, text, at, count }
//   remove(envelope, id)  → { id }, or throws for a note it does not have
//
// The earlier routes, until the client attaches to an app runtime (#736, #739):
//
//   GET  /notes          → 200 { notes: [{ id, text, at }] }, oldest first
//   POST /notes { text } → 201 { id, text, at, count }
//   DELETE /notes/<id>   → 200 { id }, or 404
//
// The fragment hosts route `/fragments/org.statewalker.notes/<path>` to the object at
// `idFromName("org.statewalker.notes")` themselves; the Worker's own fetch does the same, so that
// `wrangler dev` serves the same paths.
import { DurableObject } from "cloudflare:workers";
import { serveFragment } from "@statewalker/kernel-legacy.core/worker";

const ID = "org.statewalker.notes";
const PREFIX = `/fragments/${ID}`;
/** The longest note kept, in characters. */
const MAX_TEXT = 10_000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

/** Why a note is refused: its text is empty, not a string or too long. */
function textProblem(text) {
  return typeof text !== "string" || text.trim() === "" || text.length > MAX_TEXT
    ? `text must be a non-empty string of at most ${MAX_TEXT} characters`
    : undefined;
}

export class NotesFragment extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, at INTEGER NOT NULL)",
    );
  }

  /** The notes, oldest first. */
  list(_envelope) {
    return this.#notes();
  }

  /** Add a note. */
  add(_envelope, text) {
    const problem = textProblem(text);
    if (problem) throw new TypeError(problem);
    return this.#add(text);
  }

  /** Remove a note. */
  remove(_envelope, id) {
    if (!this.#remove(Number(id))) throw new Error(`no note ${id}`);
    return { id: Number(id) };
  }

  #notes() {
    return this.ctx.storage.sql.exec("SELECT id, text, at FROM notes ORDER BY id").toArray();
  }

  #add(text) {
    const at = Date.now();
    const [row] = this.ctx.storage.sql
      .exec("INSERT INTO notes (text, at) VALUES (?, ?) RETURNING id", text, at)
      .toArray();
    const [{ count }] = this.ctx.storage.sql.exec("SELECT count(*) AS count FROM notes").toArray();
    return { id: row.id, text, at, count };
  }

  #remove(id) {
    return (
      this.ctx.storage.sql.exec("DELETE FROM notes WHERE id = ? RETURNING id", id).toArray()
        .length > 0
    );
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    const one = /^\/notes\/(\d+)$/.exec(pathname);
    if (one) {
      if (request.method !== "DELETE") return json({ error: "method not allowed" }, 405);
      const id = Number(one[1]);
      return this.#remove(id) ? json({ id }) : json({ error: "no such note" }, 404);
    }
    if (pathname !== "/notes") return json({ error: "not found" }, 404);
    if (request.method === "GET") return json({ notes: this.#notes() });
    if (request.method === "POST") {
      let text;
      try {
        ({ text } = await request.json());
      } catch {
        return json({ error: "the body is not JSON" }, 400);
      }
      const problem = textProblem(text);
      if (problem) return json({ error: problem }, 400);
      return json(this.#add(text), 201);
    }
    return json({ error: "method not allowed" }, 405);
  }
}

/** The fragment's entrypoint: the host calls an app runtime's notes instance through it. */
export const NotesEntrypoint = serveFragment(NotesFragment, { id: ID });

/**
 * Under `wrangler dev` behind the app's launch server (apps/notes/scripts/launch.mjs), a request
 * is taken only as it forwarded it: with the launch's secret (`LAUNCH_SECRET`), so a page that
 * finds this Worker's own port reaches no DO. Deployed, the variable is unset and nothing is
 * checked here (statewalker/statewalker-kernel#78).
 */
function fromLaunch(request, env) {
  const secret = env.LAUNCH_SECRET;
  return !secret || request.headers.get("x-launch-secret") === secret;
}

export default {
  /** `/fragments/org.statewalker.notes/<path>` → the fragment DO at `/<path>` (wrangler dev). */
  async fetch(request, env) {
    if (!fromLaunch(request, env))
      return json({ error: "this Worker answers only its launch server" }, 403);
    const url = new URL(request.url);
    if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
      return json({ error: "not found" }, 404);
    const forwarded = new URL(url.pathname.slice(PREFIX.length) || "/", url);
    forwarded.search = url.search;
    const inner = new Request(forwarded, request);
    inner.headers.delete("x-launch-secret");
    return env.FRAGMENT.getByName(ID).fetch(inner);
  },
};
