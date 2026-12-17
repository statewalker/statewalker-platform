// How the Sharer's page reaches a Service (sandclaw's peershare.share `builtInKinds`): `bridged`
// through the local proxy (httpeers-share's Bridge, on 127.0.0.1), `direct` to an https site that
// allows the page with CORS. Each also opens a Service's WebSocket, for Guests' live connections.

import { BRIDGE_MARKER, createUpstream } from "@statewalker/httpeers-share";
import type { Upstream } from "@statewalker/webrun-http-proxy";
import type { ServiceKind } from "../../src/api.js";

/** The local proxy's address and key, read per request: it may be set, or reset, later. */
export type BridgeSettings = () => { base: string; token: string } | undefined;

export interface UpstreamKind {
  create(target: string): Upstream;
  /** The Service's WebSocket at `path`. */
  socket(target: string, path: string, protocols: string[]): WebSocket;
}

export function upstreamKinds(bridge: BridgeSettings): Record<ServiceKind, UpstreamKind> {
  return {
    bridged: {
      create: (target) => async (request) => {
        const paired = bridge();
        if (paired == null)
          // The contract's own marker, so the Probe says "bridge-down", not "service-down".
          return new Response("The local proxy is not set.", {
            status: 502,
            headers: { [BRIDGE_MARKER]: "bridge-unreachable" },
          });
        return createUpstream({ kind: "bridged", target, bridge: paired })(request);
      },
      socket: (target, path, protocols) => {
        const paired = bridge();
        if (paired == null) throw new Error("The local proxy is not set.");
        // The key travels as a subprotocol: a browser cannot set headers on a WebSocket. The
        // app's own subprotocols are offered too, so the proxy hands back the one the app chose.
        const q = new URLSearchParams({
          target: `${target.replace(/\/$/, "")}${path}`,
          protocols: protocols.join(","),
        });
        return new WebSocket(`${paired.base.replace(/^http/, "ws")}/.peershare/socket?${q}`, [
          `peershare.${paired.token}`,
          ...protocols,
        ]);
      },
    },
    direct: {
      create: (target) => createUpstream({ kind: "direct", target }),
      // WebSockets are not subject to CORS: the Sharer's page opens the site's own.
      socket: (target, path, protocols) =>
        new WebSocket(`${target.replace(/^http/, "ws").replace(/\/$/, "")}${path}`, protocols),
    },
  };
}
