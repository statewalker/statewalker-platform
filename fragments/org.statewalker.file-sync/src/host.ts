// The host's place on an HTTPeers mesh (statewalker/statewalker-root#861): what a host's entry
// gives the file-sync fragment. It is @statewalker/system.peers/mesh' host mesh (kept per realm, so a
// Worker bundle sees the mesh its host's script joined, statewalker-platform#369): the host serves
// its edge to the mesh with system.peers' `servePlatform` (a Worker host: `workerEdge`), reaches
// other peers with `peersFetch`, and hands this peer's id and that fetch to `joinMesh`.

import {
  hostMesh as currentMesh,
  joinHostMesh,
  meshOverPeersFetch,
} from "@statewalker/system.peers/mesh";
import type { MeshLink } from "./api.js";

/** Puts this host on a mesh; returns the function that takes it off. */
export const joinMesh = (link: MeshLink): (() => void) => joinHostMesh(link);

/** The mesh this host joined, if any. */
export const hostMesh = (): MeshLink | undefined => currentMesh();

/** A `MeshLink` over system.peers' `peersFetch` (`/peers/<peer>/…` reaches that peer's edge). */
export const peersMeshLink = (
  self: string,
  peersFetch: (request: Request) => Promise<Response>,
): MeshLink => meshOverPeersFetch(self, peersFetch);
