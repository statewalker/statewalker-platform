// The ServiceWorker of the player's frame (player.html, client/media.ts). The browser asks for
// `media/<id>` by ranges, as its player needs them, and this asks the page for each: only the page
// may read the file, under its member's session, on a server or in the browser itself. It answers
// for nothing else and keeps nothing but the frame's own document, for use without a network.

const KEPT = "statewalker-player";
const PAGE = new URL("player.html", self.location.href).href;
/** How long the page may take for a range. */
const WAIT = 60_000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(KEPT).then((kept) => kept.add(PAGE)));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request, clientId } = event;
  const url = new URL(request.url);
  if (url.href === PAGE && request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(PAGE)) ?? Response.error()),
    );
    return;
  }
  const [, id] = /\/media\/([\w-]+)$/.exec(url.pathname) ?? [];
  if (id && request.method === "GET") event.respondWith(ranged(id, request, clientId));
});

async function ranged(id, request, clientId) {
  const frame = await self.clients.get(clientId);
  if (!frame) return new Response(null, { status: 404 });
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
  const start = Number(from ?? 0);
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise((resolve) => {
    port1.onmessage = ({ data }) => resolve(data);
    setTimeout(resolve, WAIT);
  });
  frame.postMessage({ media: id, start, ...(to ? { end: Number(to) } : {}) }, [port2]);
  const its = await answer;
  port1.close();
  if (!its?.bytes) return new Response(null, { status: its ? 404 : 504 });
  const { bytes, size, type } = its;
  const headers = { "accept-ranges": "bytes", "cache-control": "no-store", "content-type": type };
  if (!bytes.length)
    return new Response(null, {
      status: 416,
      headers: { ...headers, "content-range": `bytes */${size}` },
    });
  return new Response(bytes, {
    status: 206,
    headers: {
      ...headers,
      "content-length": String(bytes.length),
      "content-range": `bytes ${start}-${start + bytes.length - 1}/${size}`,
    },
  });
}
