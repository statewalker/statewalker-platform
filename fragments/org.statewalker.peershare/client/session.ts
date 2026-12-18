// Each shared Service in an isolated origin of its own (sandclaw's peershare.app guest-app.tsx and
// socket-channel.ts). The Guest's page frames the session origin's `relay.html` (the session shell,
// `shell/`), hands it a port, and answers every request of that origin over the mesh; the origin
// cannot touch the page's storage, and the page reaches the origin only through that port.
//
// Where sessions live: on the loopback, `ps-<name>.localhost` on the page's own port (browsers
// resolve every `*.localhost` to the loopback, and the development server answers it with the
// shell); elsewhere the template a deployment puts in the page,
// `<meta name="peershare-session-origin" content="https://{name}.s.example.org">`, behind a
// wildcard DNS name and certificate whose shell accepts this page as its parent. Without one, no
// Service opens: the page's own origin is never a fallback.

import type { TunnelSocket } from "@statewalker/httpeers-share";
import { APP_SERVICE_KEY, openSession, type Session } from "./shell/client.js";

// The session origins are this fragment's to share (`@statewalker/fragment.peershare/session`):
// another fragment's client half serves a page of its own on one (the previewer, statewalker/
// statewalker-root#859), through the same shell.
export { APP_SERVICE_KEY, openSession, type Session };

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The origin of the session `name`, for a page at `page`; undefined when none is configured. */
export function sessionOrigins(
  page: URL,
  template?: string,
): ((name: string) => string) | undefined {
  if (template) {
    return (name) => {
      const url = new URL(template.replaceAll("{name}", name));
      if (!url.hostname.includes(name) || url.origin === page.origin)
        throw new Error(`the session origin template "${template}" must have {name} in its host`);
      return url.origin;
    };
  }
  if (!LOOPBACK.has(page.hostname)) return undefined;
  return (name) => `${page.protocol}//ps-${name}.localhost${page.port ? `:${page.port}` : ""}`;
}

/** The template a deployment configured in the page, if any. */
export const sessionTemplate = (doc: Document = document) =>
  doc.querySelector<HTMLMetaElement>('meta[name="peershare-session-origin"]')?.content || undefined;

/** Puts the WebSocket shim first in an HTML page, before the page's own scripts. */
export async function withSocketShim(response: Response): Promise<Response> {
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const html = await response.text();
  const shim = '<script src="/_shell/ws-shim.js"></script>';
  const patched = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (head) => head + shim)
    : shim + html;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(patched, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Opens a session origin that answers every request with `handler`. */
export function openServiceSession(
  origin: (name: string) => string,
  handler: (request: Request) => Promise<Response>,
): Promise<Session> {
  return openSession({
    origin,
    services: [
      {
        key: APP_SERVICE_KEY,
        path: "/",
        handler: async (request: Request) => withSocketShim(await handler(request)),
      },
    ],
  });
}

export interface SessionFrame {
  serviceId: string;
  origin: string;
}

/**
 * The Guest page's side of the WebSocket shim: a session frame asks for a socket with a
 * MessagePort, and the page opens it over the mesh and relays events both ways. Only ports from
 * the page's own session frames, from their own origins, are accepted.
 */
export function listenForSockets(
  frames: () => Map<MessageEventSource, SessionFrame>,
  open: (serviceId: string, path: string, protocols: string[]) => TunnelSocket,
  win: Window = window,
): () => void {
  const onMessage = (event: MessageEvent) => {
    if (event.data?.peershare !== "socket") return;
    const frame = event.source == null ? undefined : frames().get(event.source);
    const port = event.ports[0];
    if (frame == null || frame.origin !== event.origin || port == null) return;
    const socket = open(
      frame.serviceId,
      String(event.data.path),
      (event.data.protocols ?? []).map(String),
    );
    socket.onopen = () => port.postMessage({ event: "open", protocol: socket.protocol });
    socket.onmessage = (e) =>
      typeof e.data === "string"
        ? port.postMessage({ event: "message", data: e.data })
        : port.postMessage({ event: "message", data: e.data }, [e.data]);
    socket.onerror = () => port.postMessage({ event: "error" });
    socket.onclose = (e) => {
      port.postMessage({ event: "close", code: e.code, reason: e.reason });
      port.close();
    };
    port.onmessage = (e) => {
      if (e.data?.close != null) socket.close(e.data.close.code, e.data.close.reason);
      else if (e.data?.send != null) socket.send(e.data.send);
    };
  };
  win.addEventListener("message", onMessage);
  return () => win.removeEventListener("message", onMessage);
}
