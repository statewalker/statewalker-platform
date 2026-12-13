// COPIED from statewalker-shared packages/shared-views/src/wire/port.ts at 9dc9573 (NOTES.md §13).
/** What the stubs talk over: anything with `postMessage` and "message" events, such as a
 * MessagePort, a Worker or a wrapped WebSocket. Frames are sent as JSON strings. */
export interface Port {
  postMessage(data: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
  /** Called when present: a MessagePort delivers nothing to listeners before it. */
  start?(): void;
}

/** Calls `handle` with each frame `port` receives (a string that is not JSON is dropped);
 * returns the unsubscriber. */
export function onFrames(port: Port, handle: (frame: unknown) => void): () => void {
  const listener = (event: { data: unknown }) => {
    const data = event.data;
    if (typeof data !== "string") return handle(data);
    let frame: unknown;
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    handle(frame);
  };
  port.addEventListener("message", listener);
  port.start?.();
  return () => port.removeEventListener?.("message", listener);
}
