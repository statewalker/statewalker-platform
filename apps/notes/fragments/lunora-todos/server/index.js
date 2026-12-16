// The server half of lunora-todos (statewalker/statewalker-root#532): Lunora's todo-app, unchanged,
// behind the fragment DO the fragment hosts route to (ADR fragment-host-and-routing, decision 2).
//
// The fragment hosts send `/fragments/org.statewalker.lunora-todos/<path>` to the object at
// `idFromName("org.statewalker.lunora-todos")` with the path `/<path>`, so Lunora's Worker handler
// sees its own paths (`/_lunora/rpc`, `/_lunora/ws`). It routes them to `ShardDO`, Lunora's own DO,
// which keeps the todos in SQLite and the live subscriptions as hibernatable WebSockets. Under
// `wrangler dev` and `celld dev` the Worker's own fetch strips the prefix the same way.
//
// As a fragment instance (statewalker/statewalker-root#736, #813): one object per app runtime,
// `<user>/<name>/org.statewalker.lunora-todos`, reached only by the host through
// `LunoraEntrypoint` (`serveFragment`), which forwards the app runtime's
// `/runtimes/<user>/<name>/fragments/org.statewalker.lunora-todos/<path>` to it at `/<path>`.
// Lunora's shards are named under the app runtime's id there, so two app runtimes keep their
// todos apart; the earlier route keeps Lunora's own names.
import { DurableObject } from "cloudflare:workers";
import {
  ENVELOPE_HEADER,
  INSTANCE_HEADER,
  serveFragment,
} from "@statewalker/kernel-legacy.core/worker";
import { createWorker } from "lunorash/runtime";
import { createShardDO } from "../lunora/_generated/shard.js";

const ID = "org.statewalker.lunora-todos";
const PREFIX = `/fragments/${ID}`;

export const ShardDO = createShardDO();

/**
 * The shards' namespace as one app runtime sees it: every shard Lunora names `<shard>` is the
 * object `<app runtime>/<shard>`. Ids Lunora got from it are already prefixed.
 */
function scoped(namespace, appRuntime) {
  const name = (shard) => `${appRuntime}/${shard}`;
  return new Proxy(namespace, {
    get(target, key) {
      if (key === "getByName") return (shard, options) => target.getByName(name(shard), options);
      if (key === "idFromName") return (shard) => target.idFromName(name(shard));
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * The app runtime of the object named `<app runtime>/<fragment id>`; `undefined` for the object of
 * the earlier route (`getByName(ID)`). From the object's own name, never from a request: a client
 * of the earlier route sends any header it likes.
 */
function appRuntimeOf(name) {
  const suffix = `/${ID}`;
  return typeof name === "string" && name.endsWith(suffix)
    ? name.slice(0, -suffix.length)
    : undefined;
}

export class LunoraFragment extends DurableObject {
  /** Lunora's Worker handler, one per object: its shards are this app runtime's. */
  #lunora;

  fetch(request) {
    const appRuntime = appRuntimeOf(this.ctx.id.name);
    this.#lunora ??= createWorker({
      shardDO: appRuntime ? scoped(this.env.SHARD, appRuntime) : this.env.SHARD,
    });
    return this.#lunora.fetch(request, this.env, this.ctx);
  }
}

/** The fragment's entrypoint: the host forwards an app runtime's requests through it. */
export const LunoraEntrypoint = serveFragment(LunoraFragment, { id: ID });

/**
 * Under `wrangler dev` and `celld dev` the Worker answers only its launch server, which carries the
 * launch's secret (statewalker/statewalker-kernel#78), as notes-export's does.
 */
function fromLaunch(request, env) {
  const secret = env.LAUNCH_SECRET;
  return !secret || request.headers.get("x-launch-secret") === secret;
}

export default {
  /** `/fragments/org.statewalker.lunora-todos/<path>` → the fragment DO at `/<path>`. */
  async fetch(request, env) {
    if (!fromLaunch(request, env))
      return new Response("this Worker answers only its launch server", { status: 403 });
    const url = new URL(request.url);
    if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
      return new Response("not found", { status: 404 });
    const forwarded = new URL(url.pathname.slice(PREFIX.length) || "/", url);
    forwarded.search = url.search;
    const inner = new Request(forwarded, request);
    inner.headers.delete("x-launch-secret");
    // Only an app runtime names an instance and its envelope (serveFragment), never a client.
    inner.headers.delete(INSTANCE_HEADER);
    inner.headers.delete(ENVELOPE_HEADER);
    return env.FRAGMENT.getByName(ID).fetch(inner);
  },
};
