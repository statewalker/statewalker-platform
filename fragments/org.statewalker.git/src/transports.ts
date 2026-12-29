// The transports of a push and a pull, in the server part: smart HTTP with the default ones (the
// global fetch), and `httpeers://<peer>/<repo>` through the mesh the runtime joined. The mesh is the
// runtime half's (the workspace's `GitMesh`), so each request to a peer goes through it
// (./mesh.ts): its body, then the answer's, in parts a call between a host's parts can carry.

import {
  createDefaultTransports,
  type GitTransportConnector,
  GitTransportRegistry,
} from "@statewalker/vcs-transport";
import { createHttpeersConnector } from "@statewalker/vcs-transport-httpeers";
import { type Ask, type Lent, MESH_ORIGIN, type MeshAnswer, PART } from "./halves.js";

/** The bytes of `stream` in parts of `PART` at most. */
async function* partsOf(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    for (let at = 0; at < value.length; at += PART) yield value.slice(at, at + PART);
  }
}

/** `request` sent by the mesh of the runtime half, and its answer. */
export async function fetchThrough(ask: Ask, request: Request): Promise<Response> {
  const id = crypto.randomUUID();
  if (request.body)
    for await (const part of partsOf(request.body)) await ask("mesh-send", id, part);
  const { status, headers, body } = (await ask("mesh-fetch", id, {
    url: request.url,
    method: request.method,
    headers: [...request.headers],
  })) as MeshAnswer;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const part = (await ask("mesh-read", id)) as Uint8Array | undefined;
      if (part) controller.enqueue(part);
      else controller.close();
    },
    async cancel() {
      await ask("mesh-end", id);
    },
  });
  return new Response(body ? stream : null, { status, headers });
}

/** The transports for a call: smart HTTP, and HTTPeers when the runtime lends its mesh. */
export function transportsOf(mesh: Lent["mesh"], ask: Ask): GitTransportRegistry {
  const transports = createDefaultTransports();
  if (mesh)
    transports.register(
      createHttpeersConnector({
        fetchImpl: (request: Request) => fetchThrough(ask, request),
        // the runtime half puts the peer's own URL in its place
        peerUrl: (peer: string) => `${MESH_ORIGIN}/${peer}`,
        ...(mesh.token ? { token: async () => String(await ask("mesh-token")) } : {}),
      }),
    );
  return transports;
}

/** Has `command` send `token` to `urls` alone. Not its credentials: those would also go to whatever
 * else the repository's configuration makes git contact on the way, such as the remote a partial
 * clone fetches missing objects from, and anyone who writes the project's files writes that. */
export function sendToken(
  command: {
    getTransports(): GitTransportRegistry;
    setTransports(transports: GitTransportRegistry): unknown;
  },
  token: string | undefined,
  urls: readonly string[],
): void {
  if (!token) return;
  const guarded = new GitTransportRegistry();
  // (the highest first: among equals, the last one registered wins)
  for (const connector of [...command.getTransports().list()].reverse())
    guarded.register(withToken(connector, token, urls));
  command.setTransports(guarded);
}

function withToken(
  connector: GitTransportConnector,
  token: string,
  urls: readonly string[],
): GitTransportConnector {
  return {
    ...connector,
    async connect(request) {
      const session = await connector.connect(request);
      if (session.kind !== "http" || !urls.includes(request.url.raw)) return session;
      const { origin } = new URL(session.baseUrl);
      const bytes = new TextEncoder().encode(`x-access-token:${token}`);
      const authorization = `Basic ${btoa(String.fromCharCode(...bytes))}`;
      return {
        ...session,
        async fetchImpl(asked) {
          if (new URL(asked.url).origin !== origin) return session.fetchImpl(asked);
          const headers = new Headers(asked.headers);
          headers.set("Authorization", authorization);
          if (asked.method !== "GET")
            return session.fetchImpl(new Request(asked, { headers, redirect: "manual" }));
          // a redirect is followed without the token, which goes again only to the same origin
          const answer = await session.fetchImpl(
            new Request(asked, { headers, redirect: "manual" }),
          );
          const redirects =
            answer.type === "opaqueredirect" || (answer.status > 300 && answer.status < 309);
          if (!redirects || asked.redirect !== "follow") return answer;
          await answer.body?.cancel();
          const landed = await session.fetchImpl(new Request(asked, { redirect: "follow" }));
          if (!landed.url || landed.url === asked.url || new URL(landed.url).origin !== origin)
            return landed;
          await landed.body?.cancel();
          return session.fetchImpl(new Request(landed.url, { headers, redirect: "manual" }));
        },
      };
    },
  };
}
