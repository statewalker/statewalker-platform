// PROTOTYPE: the Worker. Three Durable Object classes, each a thin shell over a host-free cell,
// and a JSON API. Runs unchanged on workerd and CellB (wrangler.jsonc).
//
// Simplified against kernel.core (NOTES.md §3): one Worker holds every class ("stub" placement of
// do-active-runtime, which also ran the per-fragment-Worker placement on both hosts); one generic
// FragmentDO hosts every fragment's server half, named "<app runtime>/<fragment id>"; one RPC
// method per class, `call(method, args)`, instead of serveFragment's envelope + method allowlist.
import { DurableObject } from "cloudflare:workers";
import { catalog } from "../app/catalog.js";
import { FragmentCell } from "./fragment.js";
import { sqlKv } from "./kv.js";
import { ProfileCell } from "./profile.js";
import { RuntimeCell } from "./runtime.js";

class Cell extends DurableObject {
  call(method, args = []) {
    const fn = this.cell[method];
    if (typeof fn !== "function" || method === "constructor")
      throw new Error(`No method "${method}"`);
    return fn.apply(this.cell, args);
  }
}

export class AppRuntimeDO extends Cell {
  constructor(ctx, env) {
    super(ctx, env);
    this.cell = new RuntimeCell(sqlKv(ctx.storage.sql), env, catalog);
  }
}

export class FragmentDO extends Cell {
  constructor(ctx, env) {
    super(ctx, env);
    this.cell = new FragmentCell(sqlKv(ctx.storage.sql), env, catalog);
  }
}

export class ProfileDO extends Cell {
  constructor(ctx, env) {
    super(ctx, env);
    this.cell = new ProfileCell(sqlKv(ctx.storage.sql));
  }
}

const BINDINGS = { runtime: "RUNTIME", fragment: "FRAGMENT", profile: "PROFILE" };

// POST /api/<runtime|fragment|profile>/<method>  { name, args }  ->  { value } | { error }
export default {
  async fetch(request, env) {
    const [, api, kind, method] = new URL(request.url).pathname.split("/");
    if (api !== "api" || !BINDINGS[kind] || request.method !== "POST")
      return Response.json(
        { error: "POST /api/<runtime|fragment|profile>/<method>" },
        { status: 404 },
      );
    const { name, args = [] } = await request.json();
    try {
      const value = await env[BINDINGS[kind]].getByName(name).call(method, args);
      return Response.json({ value: value ?? null });
    } catch (e) {
      return Response.json({ error: String(e?.message ?? e) }, { status: 500 });
    }
  },
};
