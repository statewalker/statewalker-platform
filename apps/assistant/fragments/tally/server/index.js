// The server half of the tally fragment (statewalker/statewalker-root#270): its fragment DO keeps
// a tally in SQLite and speaks A2UI 1.0 for its own surface, which the client half places in
// system.a2ui as a server half's surface.
//
//   GET  /surface                → 200 { messages }: the surface's creation, with the count
//   POST /events { name, context } → 200 { messages }: the update after the event
//                                  (`increment`, `reset`); 400 for another event
//   GET  /state                  → 200 { count, events }: the count and every event taken, in order
//
// Those are the earlier routes, while the legacy apps' clients call them
// (statewalker/statewalker-root#760, #763). As a fragment instance
// (statewalker/statewalker-root#736): one object per app runtime,
// `<user>/<name>/org.statewalker.tally`, reached only by the host through `TallyEntrypoint`
// (`serveFragment`), with the same answers as methods taking the envelope first:
// `surface(envelope)`, `event(envelope, name)` (throws for another event) and `state(envelope)`.
//
// The fragment hosts route `/fragments/org.statewalker.tally/<path>` to the object at
// `idFromName("org.statewalker.tally")`; the Worker's own fetch does the same under `wrangler dev`.
import { DurableObject } from "cloudflare:workers";
import { serveFragment } from "@statewalker/kernel-legacy.core/worker";

const ID = "org.statewalker.tally";
const PREFIX = `/fragments/${ID}`;
/** The surface's id in system.a2ui, and its catalog (the platform's). */
const SURFACE = "org.statewalker.tally/tally";
const CATALOG = "https://statewalker.dev/a2ui/v1/catalog.json";
const EVENTS = new Set(["increment", "reset"]);

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const label = (count) => `Count: ${count}`;

/** A button sending the event `name` back to this server half. */
const button = (id, text, name) => [
  { id, component: "Button", child: `${id}_label`, action: { event: { name, context: {} } } },
  { id: `${id}_label`, component: "Text", text },
];

export class TallyFragment extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)",
    );
  }

  #count() {
    let count = 0;
    for (const { name } of this.ctx.storage.sql.exec("SELECT name FROM events ORDER BY id")) {
      count = name === "reset" ? 0 : count + 1;
    }
    return count;
  }

  /** The surface's creation, with the count. */
  surface(_envelope) {
    return this.#surface();
  }

  /** Take an event of the surface (`increment`, `reset`); the update it makes. */
  event(_envelope, name) {
    if (typeof name !== "string" || !EVENTS.has(name))
      throw new TypeError(`no event ${JSON.stringify(name)} on the tally`);
    return this.#event(name);
  }

  /** The count and every event taken, in order. */
  state(_envelope) {
    return this.#state();
  }

  #surface() {
    return {
      messages: [
        {
          version: "1.0",
          createSurface: {
            surfaceId: SURFACE,
            catalogId: CATALOG,
            components: [
              { id: "root", component: "Column", children: ["count", "buttons"] },
              { id: "count", component: "Text", text: { "@path": "/label" } },
              { id: "buttons", component: "Row", children: ["increment", "reset"] },
              ...button("increment", "+1", "increment"),
              ...button("reset", "Reset", "reset"),
            ],
            dataModel: { label: label(this.#count()) },
          },
        },
      ],
    };
  }

  #state() {
    const events = this.ctx.storage.sql
      .exec("SELECT name FROM events ORDER BY id")
      .toArray()
      .map((row) => row.name);
    return { count: this.#count(), events };
  }

  #event(name) {
    this.ctx.storage.sql.exec("INSERT INTO events (name) VALUES (?)", name);
    return {
      messages: [
        {
          version: "1.0",
          updateDataModel: { surfaceId: SURFACE, path: "/label", value: label(this.#count()) },
        },
      ],
    };
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/surface" && request.method === "GET") return json(this.#surface());
    if (pathname === "/state" && request.method === "GET") return json(this.#state());
    if (pathname !== "/events") return json({ error: "not found" }, 404);
    if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
    let name;
    try {
      ({ name } = await request.json());
    } catch {
      return json({ error: "the body is not JSON" }, 400);
    }
    if (typeof name !== "string" || !EVENTS.has(name))
      return json({ error: `no event ${JSON.stringify(name)} on the tally` }, 400);
    return json(this.#event(name));
  }
}

/** The fragment's entrypoint: the host calls an app runtime's tally instance through it. */
export const TallyEntrypoint = serveFragment(TallyFragment, { id: ID });

/**
 * Under `wrangler dev` behind the app's launch server (apps/notes/scripts/launch.mjs), a request
 * is taken only as it forwarded it: with the launch's secret (`LAUNCH_SECRET`). Deployed, the
 * variable is unset and nothing is checked here.
 */
function fromLaunch(request, env) {
  const secret = env.LAUNCH_SECRET;
  return !secret || request.headers.get("x-launch-secret") === secret;
}

export default {
  /** `/fragments/org.statewalker.tally/<path>` → the fragment DO at `/<path>` (wrangler dev). */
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
