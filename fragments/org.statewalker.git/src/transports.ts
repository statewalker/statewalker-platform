// The transports of a push and a pull, in the server part: smart HTTP with the default ones (the
// global fetch), and `httpeers://<peer>/<repo>` through the mesh the runtime joined. The mesh is the
// runtime half's (the workspace's `GitMesh`), so each request to a peer goes through it
// (./mesh.ts): its body, then the answer's, in parts a call between a host's parts can carry.

import { createDefaultTransports, type GitTransportRegistry } from "@statewalker/vcs-transport";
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
