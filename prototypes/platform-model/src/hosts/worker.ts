// PROTOTYPE: the Worker. Three Durable Object classes, each a thin shell over a host-free cell,
// and a JSON API. Runs unchanged on workerd and CellB (wrangler.jsonc).
//
// Simplified against kernel.core (NOTES.md §3): one Worker holds every class ("stub" placement of
// do-active-runtime); one generic FragmentDO hosts every fragment's server half, named
// "<app runtime>/<fragment id>"; one RPC method per class, `call(method, args)`, instead of
// serveFragment's envelope + method allowlist.

import { DurableObject } from "cloudflare:workers";
import { catalog } from "../../apps/catalog.ts";
import type { Env } from "../cells/env.ts";
import { FragmentCell } from "../cells/fragment-cell.ts";
import { ProfileCell } from "../cells/profile-cell.ts";
import { RuntimeCell } from "../cells/runtime-cell.ts";

abstract class Cell extends DurableObject<Env> {
  abstract cell: object;

  call(method: string, args: unknown[] = []) {
    const fn = (this.cell as Record<string, unknown>)[method];
    if (typeof fn !== "function" || method === "constructor")
      throw new Error(`No method "${method}"`);
    return fn.apply(this.cell, args);
  }
}

export class AppRuntimeDO extends Cell {
  cell = new RuntimeCell(this.ctx.storage, this.env, catalog);
}

export class FragmentDO extends Cell {
  cell = new FragmentCell(this.ctx.storage, catalog);
}

export class ProfileDO extends Cell {
  cell = new ProfileCell(this.ctx.storage);
}

const BINDINGS = { runtime: "RUNTIME", fragment: "FRAGMENT", profile: "PROFILE" } as const;

// POST /api/<runtime|fragment|profile>/<method>  { name, args }  ->  { value } | { error }
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const [, api, kind, method] = new URL(request.url).pathname.split("/");
    const binding = BINDINGS[kind as keyof typeof BINDINGS];
    if (api !== "api" || !binding || request.method !== "POST")
      return Response.json(
        { error: "POST /api/<runtime|fragment|profile>/<method>" },
        { status: 404 },
      );
    const { name, args = [] } = (await request.json()) as { name: string; args?: unknown[] };
    try {
      const value = await env[binding].getByName(name).call(method, args);
      return Response.json({ value: value ?? null });
    } catch (e) {
      return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 500 });
    }
  },
};
