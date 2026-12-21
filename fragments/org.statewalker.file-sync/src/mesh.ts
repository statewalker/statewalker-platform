// The joiner's side (statewalker/statewalker-root#861): the runtime's `GitMesh`, through which
// org.statewalker.git reaches `httpeers://<peer>/<user>/<runtime>/<share>` remotes. Each smart
// HTTP request of a push or a pull becomes one serve command on the sharer's runtime, called over
// the host's mesh with the grant the join keeps; the reply becomes the response git reads. It is
// the runtime's own work (the join's grant, not the caller's token, goes out), so it reads the
// server part as the runtime.

import type { GitMeshApi } from "@statewalker/fragment.git/api";
import { type MeshLink, ServeRead, type ServeResponse, ServeWrite } from "./api.js";
import { fromBase64, toBase64 } from "./bytes.js";
import type { Server } from "./server.js";

/** `httpeers://<peer>/<user>/<name>/<share>`: its parts, or undefined. */
export function parseRemote(url: string) {
  const m = /^httpeers:\/\/([^/#?]+)\/([^/#?]+)\/([^/#?]+)\/([a-z0-9]+)\/?$/.exec(url);
  if (!m) return undefined;
  const [, peer = "", user = "", name = "", share = ""] = m;
  return { peer, user, name, share };
}

const BASE = "http://mesh/";

export function gitMesh(server: Server, mesh: () => MeshLink | undefined): GitMeshApi {
  return {
    peerUrl: (peer) => `${BASE}${peer}`,
    fetch: async (request) => {
      const link = mesh();
      if (!link) return new Response("This host is on no mesh", { status: 503 });
      const url = new URL(request.url);
      const [peer = "", user = "", name = "", share = "", ...rest] = url.pathname
        .slice(1)
        .split("/");
      const remote = `httpeers://${peer}/${user}/${name}/${share}`;
      const join = (await server.joins()).find((j) => j.url === remote);
      if (!join) return new Response(`Not a joined share: ${remote}`, { status: 404 });
      const path = `/${rest.join("/")}`;
      const query = Object.fromEntries(url.searchParams);
      const writes = path.endsWith("/git-receive-pack") || query.service === "git-receive-pack";
      const headers: Record<string, string> = {};
      request.headers.forEach((v, k) => {
        headers[k] = v;
      });
      const body =
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : new Uint8Array(await request.arrayBuffer());
      const args = {
        share,
        method: request.method,
        path,
        query,
        headers,
        ...(body?.length ? { body: toBase64(body) } : {}),
      };
      const res = await link.fetch(
        peer,
        new Request(
          `http://local/runtimes/${encodeURIComponent(user)}/${encodeURIComponent(name)}/api/run`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${join.grant}`, "content-type": "application/json" },
            body: JSON.stringify({ args: [(writes ? ServeWrite : ServeRead).id, args] }),
          },
        ),
      );
      const reply = (await res.json().catch(() => ({}))) as {
        value?: ServeResponse;
        error?: { message?: string } | string;
      };
      if (res.status !== 200 || !reply.value) {
        // the edge's envelope `{ error: { code, message } }` (an older edge's: the message)
        const said = typeof reply.error === "string" ? reply.error : reply.error?.message;
        return new Response(said ?? `HTTP ${res.status}`, { status: res.status || 502 });
      }
      return new Response(fromBase64(reply.value.body) as BodyInit, {
        status: reply.value.status,
        headers: reply.value.headers,
      });
    },
  };
}
