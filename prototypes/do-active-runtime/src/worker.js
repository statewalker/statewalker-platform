// One Worker module that runs unchanged on workerd and CellB. Depending on how the host deploys
// it (workerd/*.capnp, cellb/*), it plays the configuration's Worker, a fragment's Worker, or all
// of them in one project.
//
//   RuntimeConfig   the runtime configuration DO, one per configuration (idFromName(configId));
//                   on wake it rebuilds the active runtime: a Workspace wired by src/host.js
//   FilesInstance   a fragment instance DO, one per (configuration, fragment)
//   MarkdownInstance
//   FilesFacet, MarkdownFacet   the same classes, used as facets of RuntimeConfig (variant C)
//   FragmentApi     a fragment Worker's entrypoint, for the service-binding placement
//   Router          the fragment DO of the configuration project on CellB's fragment host, whose
//                   ingress reaches only idFromName(<fragment id>): it forwards to RuntimeConfig

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { filesFragment, markdownFragment } from "./fragments.js";
import { fragmentInstanceClass, nextInstanceNo, wakeCounter } from "./instance.js";
import { activateRuntime } from "./host.js";
import { LOADER_CODE } from "./generated/loader-code.js";
import { CLIENT_PAGE } from "./client-page.js";

export const FilesInstance = fragmentInstanceClass(filesFragment);
export const MarkdownInstance = fragmentInstanceClass(markdownFragment);
export class FilesFacet extends fragmentInstanceClass(filesFragment) {}
export class MarkdownFacet extends fragmentInstanceClass(markdownFragment) {}

const BY_FRAGMENT = {
  [filesFragment.manifest.id]: { binding: "FILES", service: "FILES_SVC", facet: "FilesFacet", loader: "files" },
  [markdownFragment.manifest.id]: { binding: "MARKDOWN", service: "MARKDOWN_SVC", facet: "MarkdownFacet", loader: "markdown" },
};

/** How the active runtime reaches a fragment instance, per placement. Counts the calls. */
function makeLinks(ctx, env, doc, stats) {
  const count = (p) => {
    stats.calls = (stats.calls ?? 0) + 1;
    return p;
  };
  return {
    connect(ref) {
      const names = BY_FRAGMENT[ref.fragmentId];
      let target;
      switch (doc.placement) {
        case "stub": // a DO of this project
          target = env[names.binding].getByName(ref.instance);
          return { activate: (cid) => count(target.activate(cid)), call: (m, ...a) => count(target.invoke(m, a)) };
        case "service": {
          // a DO of the fragment's own project, through its entrypoint
          const svc = env[names.service];
          return {
            activate: (cid) => count(svc.activate(ref.instance, cid)),
            call: (m, ...a) => count(svc.invoke(ref.instance, m, a)),
          };
        }
        case "facet": // variant C: the class bundled with the configuration's Worker
          target = ctx.facets.get(names.loader, () => ({ class: ctx.exports[names.facet] }));
          return { activate: (cid) => count(target.activate(cid)), call: (m, ...a) => count(target.invoke(m, a)) };
        case "loader": {
          // variant C: the fragment's code loaded as a dynamic Worker, its class run as a facet
          const worker = env.LOADER.get(`${names.loader}@${ref.manifest.version}`, () => ({
            compatibilityDate: "2026-11-01",
            mainModule: "fragment.js",
            modules: { "fragment.js": LOADER_CODE[names.loader] },
          }));
          target = ctx.facets.get(names.loader, () => ({ class: worker.getDurableObjectClass("Fragment") }));
          return { activate: (cid) => count(target.activate(cid)), call: (m, ...a) => count(target.invoke(m, a)) };
        }
        default:
          throw new Error(`unknown placement ${doc.placement}`);
      }
    },
  };
}

export class RuntimeConfig extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.instanceNo = nextInstanceNo();
    const sql = ctx.storage.sql;
    this.wakes = wakeCounter(sql);
    sql.exec("CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, doc TEXT)");
    const row = sql.exec("SELECT doc FROM config WHERE id = 1").toArray()[0];
    if (row) ctx.blockConcurrencyWhile(() => this.#wake(JSON.parse(row.doc)));
  }

  async #wake(doc) {
    const t0 = Date.now();
    this.stats = { calls: 0 };
    this.doc = doc;
    this.workspace = await activateRuntime({ doc, links: makeLinks(this.ctx, this.env, doc, this.stats), stats: this.stats });
    this.wake = { instanceNo: this.instanceNo, wakes: this.wakes, ms: Date.now() - t0, callsDuringWake: this.stats.calls };
  }

  async fetch(req) {
    const url = new URL(req.url);
    const [, , configId, ...rest] = url.pathname.split("/"); // /configs/<id>/...
    const route = rest.join("/");
    try {
      if (route === "init" && req.method === "POST") {
        const doc = { ...(await req.json()), id: configId };
        this.ctx.storage.sql.exec("INSERT OR REPLACE INTO config (id, doc) VALUES (1, ?)", JSON.stringify(doc));
        await this.#wake(doc);
        return Response.json({ ok: true, wake: this.wake });
      }
      if (!this.workspace) return Response.json({ error: "not configured" }, { status: 404 });
      if (route === "ping") return Response.json({ instanceNo: this.instanceNo, wakes: this.wakes });
      if (route === "state")
        return Response.json({
          placement: this.doc.placement,
          wiring: this.doc.wiring,
          wake: this.wake,
          callsSinceWake: this.stats.calls,
          lazyConnects: this.stats.lazyConnects ?? 0,
          workspace: this.workspace.describe(),
        });
      if (route.startsWith("resource/")) {
        // /configs/<id>/resource/<project>/<path>?view=markdown — what the browser client uses
        const [project, ...path] = route.slice("resource/".length).split("/");
        const resource = this.workspace.getProject(project).getResource(path.join("/"));
        const view = url.searchParams.get("view") ?? "markdown";
        const adapter = await resource.requireAdapter(view === "markdown" ? "markdown/view" : "files/content");
        const t0 = Date.now();
        const result = req.method === "PUT" ? await adapter.write(await req.text()) : await adapter.read();
        return Response.json({ ms: Date.now() - t0, callsSinceWake: this.stats.calls, adapters: resource.listAdapters(), result });
      }
      if (route.startsWith("command/")) {
        const input = req.method === "POST" ? await req.json() : {};
        return Response.json({ result: await this.workspace.execute(route.slice("command/".length), input) });
      }
      if (route.startsWith("probe/")) return Response.json(await this.#probe(route.slice("probe/".length)));
      return Response.json({ error: `no route ${route}` }, { status: 404 });
    } catch (e) {
      return Response.json({ error: String(e?.stack ?? e) }, { status: 500 });
    }
  }

  // RPC behaviour across eviction. Each "hold-*" keeps something in this instance's memory; the
  // matching "*-call", made after the fragment instance was evicted, shows whether it still works.
  async #probe(name) {
    const ref = this.doc.fragments[0];
    const stub = () => this.env.FILES.getByName(ref.instance);
    const run = async (fn) => {
      try {
        return { ok: true, value: await fn() };
      } catch (e) {
        return { ok: false, error: `${e?.name}: ${e?.message}`, retryable: e?.retryable, remote: e?.remote };
      }
    };
    switch (name) {
      case "hold-stub":
        this.held = stub();
        return run(() => this.held.whoami());
      case "held-stub-call":
        return run(() => this.held.whoami());
      case "hold-rpc-target":
        this.session = await stub().openSession();
        return run(() => this.session.whoami());
      case "rpc-target-call":
        return run(() => this.session.whoami());
      case "give-callback": {
        const me = this.instanceNo;
        return run(() => stub().remember(() => ({ calledBack: true, configInstanceNo: me })));
      }
      case "abort-fragment":
        // ctx.abort() inside the fragment instance, called from here; bounded, since CellB hangs
        return run(() =>
          Promise.race([stub().abortMe(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 2 s")), 2000))]),
        );
      case "abort-self":
        this.ctx.abort(new Error("probe: abort"));
        return "aborted";
      case "store-stub":
        return run(async () => {
          await this.ctx.storage.put("held-stub", stub());
          return "stored";
        });
      case "store-exports-handle":
        return run(async () => {
          await this.ctx.storage.put("held-handle", this.ctx.exports.FragmentApi({ props: { instance: ref.instance } }));
          const back = await this.ctx.storage.get("held-handle");
          return { stored: true, typeofBack: typeof back };
        });
      case "service-stub":
        return run(async () => {
          const remoteStub = await this.env.FILES_SVC.stub(ref.instance);
          return await remoteStub.whoami();
        });
      case "service-callback":
        return run(() => this.env.FILES_SVC.remember(ref.instance, () => "called back"));
      default:
        throw new Error(`no probe ${name}`);
    }
  }
}

/** A fragment Worker's entrypoint (the service placement): calls carry the instance name. */
export class FragmentApi extends WorkerEntrypoint {
  activate(instance, configId) {
    return this.env.INSTANCE.getByName(instance).activate(configId);
  }
  invoke(instance, method, args) {
    return this.env.INSTANCE.getByName(instance).invoke(method, args);
  }
  stub(instance) {
    return this.env.INSTANCE.getByName(instance);
  }
  remember(instance, cb) {
    return this.env.INSTANCE.getByName(instance).remember(cb);
  }
}

/** CellB fragment host: ingress reaches this singleton; it forwards to the configuration. */
export class Router extends DurableObject {
  fetch(req) {
    return routeToConfig(req, this.env);
  }
}

const TEMPLATE = {
  // an application: a template that creates runtime configurations
  projects: [{ name: "notes" }],
  fragments: [filesFragment.manifest, markdownFragment.manifest],
};

function routeToConfig(req, env) {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "client") return new Response(CLIENT_PAGE, { headers: { "content-type": "text/html" } });
  if (parts[0] === "configs" && parts[1]) return env.CONFIG.getByName(parts[1]).fetch(req);
  if (parts[0] === "apps" && parts[2] === "configs" && parts[3]) {
    // POST /apps/notes/configs/<id>?placement=stub&wiring=lazy : a configuration from the template
    const id = parts[3];
    const doc = {
      placement: url.searchParams.get("placement") ?? "stub",
      wiring: url.searchParams.get("wiring") ?? "eager",
      projects: TEMPLATE.projects,
      // references to fragment instances, with the manifest snapshot variant B registers from
      fragments: TEMPLATE.fragments.map((m) => ({ fragmentId: m.id, instance: `${id}/${m.id}`, manifest: m })),
    };
    return env.CONFIG.getByName(id).fetch(
      new Request(`http://local/configs/${id}/init`, { method: "POST", body: JSON.stringify(doc) }),
    );
  }
  if (parts[0] === "instances" && env[parts[1]]) {
    // /instances/FILES/<config>/<fragment>/... : reach a fragment instance directly (probes)
    return env[parts[1]].getByName(`${parts[2]}/${parts[3]}`).fetch(req);
  }
  return new Response("not found", { status: 404 });
}

export default {
  fetch(req, env) {
    return routeToConfig(req, env);
  },
};
