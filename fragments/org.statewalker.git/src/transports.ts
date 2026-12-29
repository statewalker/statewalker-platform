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

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 20;

/** What `asked` sends to another address: nothing that tells who the person is. */
function plain(asked: Request): RequestInit {
  const headers = new Headers(asked.headers);
  for (const name of ["authorization", "cookie", "proxy-authorization"]) headers.delete(name);
  return { headers, redirect: "follow", signal: asked.signal };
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
          const signed = (url: string | Request) =>
            session.fetchImpl(
              new Request(url, { headers, redirect: "manual", signal: asked.signal }),
            );
          if (asked.method !== "GET") return signed(asked);
          // redirects are followed here, as the token goes on to the same origin alone; a server
          // may show one only to a request that carries it (a private repository that was renamed)
          let url = asked.url;
          for (let hops = 0; ; hops++) {
            const answer = await signed(hops ? url : asked);
            const location = answer.headers.get("location");
            const hidden = answer.type === "opaqueredirect";
            const redirects = hidden || (REDIRECTS.has(answer.status) && location !== null);
            if (!redirects || asked.redirect !== "follow") return answer;
            if (hops >= MAX_REDIRECTS) throw new Error("too many redirects");
            await answer.body?.cancel();
            // a browser hides where it leads: asked again without the token, to see where it ends
            const landed = hidden
              ? await session.fetchImpl(new Request(url, plain(asked)))
              : undefined;
            const next = landed ? landed.url : new URL(location ?? "", url).href;
            if (landed && (!next || next === url || new URL(next).origin !== origin)) return landed;
            await landed?.body?.cancel();
            if (new URL(next).origin !== origin)
              return session.fetchImpl(new Request(next, plain(asked)));
            url = next;
          }
        },
      };
    },
  };
}
