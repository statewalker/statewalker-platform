// The runtime half's side of the requests a push or a pull sends to a peer: the server part has the
// git transports (./transports.ts), the workspace has the mesh (`GitMesh`). Lent for one operation.

import type { GitMeshApi } from "./api.js";
import { MESH_ORIGIN, type MeshAnswer, type MeshRequest, PART } from "./halves.js";

/** `url` with the peer's own URL in the place of `MESH_ORIGIN/<peer>`. */
function peerUrl(mesh: GitMeshApi, url: string): string {
  const [, peer, rest] = /^http:\/\/mesh\.invalid\/([A-Za-z0-9_-]+)(.*)$/.exec(url) ?? [];
  if (!peer) throw new Error(`Not a peer's URL (${MESH_ORIGIN}/…): ${url}`);
  return `${mesh.peerUrl(peer).replace(/\/+$/, "")}${rest}`;
}

/** Answers what the server part asks of `mesh`, by its operations' names (`mesh-…`). */
export function lendMesh(mesh: GitMeshApi) {
  const sent = new Map<string, Uint8Array<ArrayBuffer>[]>();
  const answers = new Map<string, ReadableStreamDefaultReader<Uint8Array>>();
  /** What a part of the answer left over: a chunk larger than a part. */
  const rests = new Map<string, Uint8Array>();
  const end = (id: string) => {
    answers.delete(id);
    rests.delete(id);
  };
  const ops: Record<string, (...args: never[]) => Promise<unknown>> = {
    "mesh-token": async () => (await mesh.token?.()) ?? "",
    "mesh-send": async (id: string, part: Uint8Array) => {
      sent.set(id, [...(sent.get(id) ?? []), new Uint8Array(part)]);
    },
    "mesh-fetch": async (
      id: string,
      { url, method, headers }: MeshRequest,
    ): Promise<MeshAnswer> => {
      const parts = sent.get(id);
      sent.delete(id);
      const response = await mesh.fetch(
        new Request(peerUrl(mesh, url), {
          method,
          headers,
          ...(parts ? { body: new Blob(parts) } : {}),
        }),
      );
      if (response.body) answers.set(id, response.body.getReader());
      return {
        status: response.status,
        headers: [...response.headers],
        body: response.body !== null,
      };
    },
    "mesh-read": async (id: string): Promise<Uint8Array | undefined> => {
      let bytes = rests.get(id);
      rests.delete(id);
      while (!bytes?.length) {
        const next = await answers.get(id)?.read();
        if (!next || next.done) {
          end(id);
          return undefined;
        }
        bytes = next.value;
      }
      if (bytes.length > PART) rests.set(id, bytes.subarray(PART));
      return bytes.slice(0, PART);
    },
    "mesh-end": async (id: string) => {
      await answers.get(id)?.cancel();
      end(id);
    },
  };
  return {
    answer: (op: string, args: unknown[]) => ops[op]?.(...(args as never[])),
    /** Ends the answers nobody read to their end. */
    async close() {
      sent.clear();
      const left = [...answers.values()];
      answers.clear();
      rests.clear();
      await Promise.all(left.map((reader) => reader.cancel().catch(() => undefined)));
    },
  };
}
