// PROTOTYPE: the frames of one subscriber connection, A2UI 1.0 plus the profile's `hello`.
//
//   client → server  hello (first) · callAgentFunction setData {path, value} · action
//   server → client  createSurface · updateComponents · updateDataModel · deleteSurface ·
//                    agentFunctionResponse (to the one who wrote or acted)
//
// Source: statewalker-shared packages/shared-views/src/a2ui/profile.ts and src/wire/port.ts (the
// statewalker A2UI profile, root ADR a2ui-profile-the-one-wire). Simplified: no write policies
// (every field is a draft: the last writer wins), no versions or `base`, no stale check, no
// change log, no `knownSurfaces` beyond resume/delete, no `metadata.extensions.sw_views`.

import type { A2uiMessage } from "../a2ui/messages.ts";

export const SET_DATA = "setData";

export interface Hello {
  hello: { clientId: string; knownSurfaces: string[] };
}

export interface CallAgentFunction {
  version: "1.0";
  callAgentFunction: {
    surfaceId: string;
    functionCallId: string;
    callFunction: { call: string; args: { path: string; value: unknown } };
  };
}

export interface ActionFrame {
  version: "1.0";
  action: {
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    context: Record<string, unknown>;
    /** Set when the runner wants the outcome: `agentFunctionResponse` to this id. */
    actionId?: string;
  };
}

export interface AgentFunctionResponse {
  version: "1.0";
  agentFunctionResponse: { functionCallId: string; value?: unknown; error?: { message: string } };
}

export type ClientFrame = Hello | CallAgentFunction | ActionFrame;
export type ServerFrame = A2uiMessage | AgentFunctionResponse;

/** What the stubs talk over: a MessagePort, a WebSocket, or anything with the same two calls.
 * Frames are JSON strings. */
export interface Port {
  postMessage(data: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
  /** Called when present: a MessagePort delivers nothing before it. */
  start?(): void;
}

/** A WebSocket as a Port (both ends: the browser's and the Durable Object's accepted one). */
export const socketPort = (ws: {
  send(data: string): void;
  addEventListener(type: "message", l: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", l: (e: { data: unknown }) => void): void;
}): Port => ({
  postMessage: (data) => ws.send(data),
  addEventListener: (type, l) => ws.addEventListener(type, l),
  removeEventListener: (type, l) => ws.removeEventListener(type, l),
});

/** Calls `handle` with each JSON frame `port` receives; returns the unsubscriber.
 * Source: shared-views src/wire/port.ts `onFrames`. */
export function onFrames(port: Port, handle: (frame: unknown) => void): () => void {
  const listener = (event: { data: unknown }) => {
    if (typeof event.data !== "string") return;
    let frame: unknown;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }
    handle(frame);
  };
  port.addEventListener("message", listener);
  port.start?.();
  return () => port.removeEventListener?.("message", listener);
}
