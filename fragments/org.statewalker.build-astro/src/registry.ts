// What a loaded Worker reaches of the network (statewalker-platform#419): the npm registry, and
// nothing else. The Worker runs the project's own code and has no network of its own; its host's
// may reach localhost and private addresses, so the host fetches for it, only what is here.

/** Reads a URL of the npm registry, for a Worker that has no network. */
export type Registry = (url: string) => Promise<Response>;

const REGISTRY = "https://registry.npmjs.org";

/** `fetchImpl` for the npm registry only: a plain GET that takes nothing of its caller's but the
 * URL and follows no redirect, which could lead anywhere. */
export function registryOnly(fetchImpl: typeof fetch): Registry {
  return async (input) => {
    const url = new URL(String(input));
    if (url.origin !== REGISTRY)
      throw new Error(`An Astro build reaches the npm registry only, not ${url.origin}`);
    const res = await fetchImpl(`${REGISTRY}${url.pathname}${url.search}`, { redirect: "manual" });
    // a redirect is no package: its caller reads a failure, and not where it leads
    if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
      await res.body?.cancel();
      return new Response(null, { status: 502 });
    }
    // the body alone: fetch decoded it, whatever its headers say
    return new Response(res.body, { status: res.status });
  };
}
