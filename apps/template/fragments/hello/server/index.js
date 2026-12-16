// The server half of the hello fragment: its fragment DO counts greetings in SQLite.
//
// As a fragment instance (statewalker/statewalker-root#736): one object per app runtime,
// `<user>/<name>/org.statewalker.hello`, reached only by the host through `HelloEntrypoint`
// (`serveFragment`); its methods take the envelope first and return cloneable values:
//
//   greetings(envelope)   → { count, last }
//   greet(envelope, name) → { message, count }, or throws for a name it refuses
//
// The earlier routes, while the legacy apps' clients call them (statewalker/statewalker-root#760,
// #763):
//
//   GET  /greetings          → 200 { count, last }
//   POST /greetings { name } → 201 { message, count }
//
// The fragment hosts route `/fragments/org.statewalker.hello/<path>` to the object at
// `idFromName("org.statewalker.hello")` themselves; the Worker's own fetch does the same, so that
// `wrangler dev` and `celld dev` serve the same paths.
import { DurableObject } from "cloudflare:workers";
import { serveFragment } from "@statewalker/kernel-legacy.core/worker";

const ID = "org.statewalker.hello";
const PREFIX = `/fragments/${ID}`;
/** The longest name greeted, in characters. */
const MAX_NAME = 100;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

/** Why a name is refused: empty, not a string or too long. */
function nameProblem(name) {
  return typeof name !== "string" || name.trim() === "" || name.length > MAX_NAME
    ? `name must be a non-empty string of at most ${MAX_NAME} characters`
    : undefined;
}

export class HelloFragment extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS greetings (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, at INTEGER NOT NULL)",
    );
  }

  /** How many greetings, and the last one. */
  greetings(_envelope) {
    return this.#greetings();
  }

  /** Greet someone. */
  greet(_envelope, name) {
    const problem = nameProblem(name);
    if (problem) throw new TypeError(problem);
    return this.#greet(name);
  }

  #count() {
    const [{ count }] = this.ctx.storage.sql
      .exec("SELECT count(*) AS count FROM greetings")
      .toArray();
    return count;
  }

  #greetings() {
    const [last] = this.ctx.storage.sql
      .exec("SELECT name, at FROM greetings ORDER BY id DESC LIMIT 1")
      .toArray();
    return { count: this.#count(), last: last ?? null };
  }

  #greet(name) {
    this.ctx.storage.sql.exec(
      "INSERT INTO greetings (name, at) VALUES (?, ?)",
      name.trim(),
      Date.now(),
    );
    return { message: `Hello, ${name.trim()}!`, count: this.#count() };
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/greetings") return json({ error: "not found" }, 404);
    if (request.method === "GET") return json(this.#greetings());
    if (request.method === "POST") {
      let name;
      try {
        ({ name } = await request.json());
      } catch {
        return json({ error: "the body is not JSON" }, 400);
      }
      const problem = nameProblem(name);
      if (problem) return json({ error: problem }, 400);
      return json(this.#greet(name), 201);
    }
    return json({ error: "method not allowed" }, 405);
  }
}

/** The fragment's entrypoint: the host calls an app runtime's hello instance through it. */
export const HelloEntrypoint = serveFragment(HelloFragment, { id: ID });

/**
 * Under `wrangler dev` or `celld dev` behind the app's launch server (@statewalker/app-shell.node),
 * a request is taken only as it forwarded it: with the launch's secret (`LAUNCH_SECRET`), so a page
 * that finds this Worker's own port reaches no DO. Deployed, the variable is unset and nothing is
 * checked here.
 */
function fromLaunch(request, env) {
  const secret = env.LAUNCH_SECRET;
  return !secret || request.headers.get("x-launch-secret") === secret;
}

export default {
  /** `/fragments/org.statewalker.hello/<path>` → the fragment DO at `/<path>`. */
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
