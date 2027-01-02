// The benchmark's supervisor: one Durable Object whose facets are the runtime and, per placement,
// each fragment placed in a facet of its own. Facets reach each other only through it (`Host`):
// a dynamic worker's stub cannot be handed to another worker.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import code from "./facet-code.json";

const PLACEMENTS = {
  // today's shape: every runtime half in the runtime's facet, calls in process
  together: { files: "runtime", markdown: "runtime", probe: "runtime" },
  // Mikhail's model: each fragment in its own facet, the runtime routes proxies
  apart: { files: "own", markdown: "own", probe: "own" },
  // mixed: files apart, markdown with the runtime
  "files-apart": { files: "own", markdown: "runtime", probe: "runtime" },
};

export class Host extends WorkerEntrypoint {
  sup() {
    return this.env.SUP.getByName(this.ctx.props.sup);
  }
  /** The runtime calls the facet that owns `id`, in the runtime's call context. */
  call(to, id, uri, method, args, context) {
    return this.sup().facetCall(to, "call", [id, uri, method, args, context]);
  }
  /** A fragment's facet asks the runtime: `from` is this stub's props, set by the supervisor. */
  route(id, uri, method, args, contextId) {
    return this.sup().facetCall("runtime", "route", [
      this.ctx.props.from,
      id,
      uri,
      method,
      args,
      contextId,
    ]);
  }
  changed(from, uri) {
    return this.sup().facetCall("runtime", "changed", [from, uri]);
  }
  changedIn(to, uri) {
    return this.sup().facetCall(to, "changed", ["runtime", uri]);
  }
}

export class Supervisor extends DurableObject {
  facet(name) {
    const placement = this.placement ?? "together";
    const access = this.access ? "1" : "0";
    const key = `${placement}:${access}:${name}`;
    return this.ctx.facets.get(key, () => {
      const worker = this.env.LOADER.get(key, () => ({
        compatibilityDate: "2026-11-01",
        // CellB wants it named for node:async_hooks (workerd has it by default from 2026-08-04)
        compatibilityFlags: ["nodejs_compat"],
        mainModule: "main.js",
        modules: code.modules,
        env: {
          ROLE: name,
          PLACEMENT: JSON.stringify(PLACEMENTS[placement]),
          ACCESS: access,
          HOST: this.ctx.exports.Host({ props: { sup: this.ctx.id.name, from: name } }),
        },
      }));
      return { class: worker.getDurableObjectClass("FacetHost") };
    });
  }
  facetCall(name, method, args) {
    return this.facet(name)[method](...args);
  }
  /** Drops every facet (their isolates go cold); the databases stay. */
  reset() {
    for (const p of Object.keys(PLACEMENTS))
      for (const a of ["0", "1"])
        for (const n of ["runtime", "files", "markdown", "probe"])
          this.ctx.facets.abort(`${p}:${a}:${n}`, new Error("reset"));
  }

  async run({
    placement,
    access = false,
    principal = "alice",
    op,
    n = 1,
    uri = "resource://p/docs/a.md",
    body,
    loops,
  }) {
    this.placement = placement;
    this.access = access;
    const facet = this.facet("runtime");
    // every request enters the runtime as its principal
    const rt = {
      call: (id, u, method, args) => facet.enter(principal, id, u, method, args),
      stats: () => facet.stats(),
    };
    const probe = async (method) => {
      try {
        return await rt.call("org.example.probe/probe", "mount://p", method, []);
      } catch (e) {
        return { refused: String(e.message ?? e).split("\n")[0] };
      }
    };
    const t0 = performance.now();
    let last;
    for (let i = 0; i < n; i++) {
      if (op === "noop") last = await rt.stats();
      else if (op === "write") last = await rt.call("system.files/content", uri, "write", [body]);
      else if (op === "outline")
        last = await rt.call("org.statewalker.markdown/outline", uri, "headings", []);
      else if (op === "edit-outline") {
        await rt.call("system.files/content", uri, "write", [`${body}\n# edit ${i}\n`]);
        last = await rt.call("org.statewalker.markdown/outline", uri, "headings", []);
      } else if (op === "list")
        last = await rt.call("system.files/listing", "mount://p", "list", ["/docs/"]);
      else if (op === "probe")
        last = {
          undeclared: await probe("undeclared"),
          forgedInArgs: await probe("forgedInArgs"),
          forgedContext: await probe("forgedContext"),
          nested: await probe("nested"),
        };
      else if (op === "spin2") {
        // CPU in two facets at once: the fragments' own facets in "apart"
        last = await Promise.all([
          this.facet("files").spin(loops),
          this.facet("markdown").spin(loops),
        ]);
      } else if (op === "spin1") last = await this.facet("files").spin(loops);
      else if (op === "spin-rt")
        last = await Promise.all([facet.spin(loops), this.facet("files").spin(loops)]);
    }
    return {
      ms: performance.now() - t0,
      last: Array.isArray(last) && last.length > 2 ? last.length : last,
    };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const sup = env.SUP.getByName(url.searchParams.get("sup") ?? "bench");
    if (request.method === "GET") return new Response("ok");
    if (url.pathname === "/reset") return Response.json(await sup.reset());
    return Response.json(await sup.run(await request.json()));
  },
};
