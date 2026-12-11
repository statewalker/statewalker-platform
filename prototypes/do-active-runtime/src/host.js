// The host's wiring: from a runtime configuration's fragment references to adapters, commands and
// extensions on a Workspace. Workspace / Project / Resource never see a stub; they see factories.
//
// wiring "eager" (variant A): on wake, connect to every fragment instance, call activate(), and
//   register what the live instance answers, before any request is served.
// wiring "lazy" (variant B): on wake, register JS Proxy stand-ins built from the manifests stored
//   in the configuration. Nothing is called; a link to the instance is made on the first call that
//   reaches the fragment.
// The placement (separate DO by stub, separate DO through a service binding, facet, dynamic Worker
// as a facet: variant C) is the `links.connect(ref)` the caller passes.

import { createRegistry, Workspace } from "./porcelain.js";
import { FRAGMENTS } from "./fragments.js";

export async function activateRuntime({ doc, links, stats }) {
  const registry = createRegistry();
  const workspace = new Workspace({ uri: `workspace://${doc.id}`, registry, projects: doc.projects });
  const t0 = Date.now();
  for (const ref of doc.fragments) {
    const fragment = FRAGMENTS[ref.fragmentId];
    if (doc.wiring === "eager") {
      const link = links.connect(ref);
      const live = await link.activate(doc.id); // one call per fragment; wakes its instance
      register(registry, fragment, live.manifest, link.call);
    } else {
      register(registry, fragment, ref.manifest, lazyCall(ref, links, stats));
    }
  }
  stats.activationMs = Date.now() - t0;
  return workspace;
}

/** A call function whose link (stub, service call, facet) is created on its first use. */
function lazyCall(ref, links, stats) {
  let link;
  return (method, ...args) => {
    if (!link) {
      link = links.connect(ref);
      stats.lazyConnects = (stats.lazyConnects ?? 0) + 1;
    }
    return link.call(method, ...args);
  };
}

function register(registry, fragment, manifest, call) {
  for (const a of manifest.adapters) {
    const build = fragment.client.adapters[a.token];
    registry.registerAdapter(a.level, {
      token: a.token,
      when: a.when?.ext ? (h) => h.path?.endsWith(a.when.ext) : undefined,
      // A Proxy stand-in: the adapter object exists at once, its methods resolve on first use.
      create: (handle) => standIn(() => build(handle, call)),
    });
  }
  for (const id of manifest.commands) {
    const handler = fragment.client.commands[id];
    registry.registerCommand(id, (input, ws) => handler(call, input, ws));
  }
  for (const e of manifest.extensions ?? []) registry.contribute(e.point, { fragment: manifest.id, ...e.data });
}

function standIn(make) {
  let real;
  return new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === "then") return undefined; // not a thenable
        return (...args) => {
          real ??= make();
          return real[prop](...args);
        };
      },
    },
  );
}
