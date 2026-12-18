// A proven peer on a Worker host (statewalker/statewalker-platform#369). In process, a host hands
// the edge the peer HTTPeers proved as an argument (`edge(request, env, peer)`); a Worker's
// `fetch(request, env)` has no such argument. So the host's mesh server attests the peer in the
// request it hands its Worker: `x-statewalker-peer: <peer>;<expires ms>;<hmac>`, the HMAC-SHA256
// of its context (`statewalker-peer-attestation/v1`), the peer, the expiry, the method and the
// path with its query under the gateway's secret key (`AUTH_SECRET_KEY`), which only the host and its Worker hold. The edge takes the peer from
// a valid attestation only, strips the header from every request before anything else reads it,
// and refuses (401) one it cannot verify: a request from outside cannot claim a peer.

/** The header a host's mesh server attests a peer in. */
export const PEER_HEADER = "x-statewalker-peer";

/** How long an attestation holds (ms): one request's way from the mesh to the edge. */
export const PEER_ATTESTATION_TTL = 30_000;

const PEER_ID = /^[A-Za-z0-9._-]+$/;

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`statewalker-peer:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What an attestation signs starts with this: the gateway key also signs the platform's tokens,
 * and nothing signed for another purpose may verify as an attestation, nor the reverse. */
export const PEER_ATTESTATION_CONTEXT = "statewalker-peer-attestation/v1";

/** The signed text: the context, the peer, the expiry, the method, and the URL's path with its
 * query (a git `service=`, a command's arguments select behaviour by query). The origin is left
 * out: a Worker host may address its Worker under another host name than the mesh server's. */
const signed = (request: Request, peer: string, expires: number) => {
  const url = new URL(request.url);
  return [
    PEER_ATTESTATION_CONTEXT,
    peer,
    String(expires),
    request.method.toUpperCase(),
    `${url.pathname}${url.search}`,
  ].join("\n");
};

/** `request` with `peer` attested for the Worker whose gateway key is `secret` (a host's mesh
 * server calls it for every request HTTPeers proved; `ttl` in ms). */
export async function attestPeer(
  request: Request,
  peer: string,
  secret: string,
  ttl = PEER_ATTESTATION_TTL,
): Promise<Request> {
  if (!PEER_ID.test(peer)) throw new Error(`Not a peer id: "${peer}"`);
  if (!secret) throw new Error("No gateway key to attest a peer with");
  const expires = Date.now() + ttl;
  const headers = new Headers(request.headers);
  headers.set(
    PEER_HEADER,
    `${peer};${expires};${await hmac(secret, signed(request, peer, expires))}`,
  );
  return new Request(request, { headers });
}

/** Constant-time comparison of two hex strings. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * The request without the attestation header, and the peer it attests: `undefined` when there is
 * none, `false` when there is one that does not hold (not signed with `secret`, for another
 * method or path, expired, malformed).
 */
export async function attestedPeer(
  request: Request,
  secret: string | undefined,
): Promise<{ request: Request; peer?: string | false }> {
  const value = request.headers.get(PEER_HEADER);
  if (value === null) return { request };
  const headers = new Headers(request.headers);
  headers.delete(PEER_HEADER);
  const stripped = new Request(request, { headers });
  const [peer = "", expires = "", sig = ""] = value.split(";");
  const at = Number(expires);
  if (!secret || !PEER_ID.test(peer) || !Number.isFinite(at) || at < Date.now())
    return { request: stripped, peer: false };
  const ok = same(sig, await hmac(secret, signed(request, peer, at)));
  return { request: stripped, peer: ok ? peer : false };
}
