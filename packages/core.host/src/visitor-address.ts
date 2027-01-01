// Which network address a request comes from (statewalker/statewalker-platform#1006). A connection
// says it, and nobody else can; a proxy in front writes the address it saw in `X-Forwarded-For`, and
// so can any visitor of a server that has none.

/** `address` without its port, brackets, zone or the IPv6 dress of an IPv4 one, in lower case. */
function plain(address: string): string {
  const text = address.trim().toLowerCase();
  const [, bracketed] = /^\[([^\]]*)\]/.exec(text) ?? [];
  const bare = bracketed ?? (/^[^:]*:\d+$/.test(text) ? text.slice(0, text.indexOf(":")) : text);
  return bare.replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/, "");
}

/** This machine and the networks that no visitor from the internet connects from: loopback, private,
 * link-local, and shared by a provider (100.64/10). */
const NEAR = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^::1$/,
  /^f[cd][0-9a-f]{2}:/,
  /^fe[89ab][0-9a-f]:/,
];

const isProxy = (peer: string, proxies: string | undefined) =>
  NEAR.some((range) => range.test(peer)) ||
  (proxies ?? "").split(/[\s,]+/).some((proxy) => proxy && plain(proxy) === peer);

/** Headers that name a visitor, as proxies write them. */
const NAMING = ["x-forwarded-for", "cf-connecting-ip", "true-client-ip", "x-real-ip", "forwarded"];

/** Makes `headers` tell the address of the visitor, where the host knows the connection's own, `peer`
 * (undefined: nothing changes). What the headers say stays when a proxy connects: one on this machine
 * or its private network, or one of `proxies` (`TRUSTED_PROXIES`, addresses by commas). Anybody else
 * is the visitor: what they wrote is dropped, and `X-Forwarded-For` holds their address. */
export function tellVisitor(headers: Headers, peer: string | undefined, proxies?: string): void {
  const address = plain(peer ?? "");
  if (!address) return;
  if (isProxy(address, proxies) && NAMING.some((name) => headers.has(name))) return;
  for (const name of NAMING) headers.delete(name);
  headers.set("x-forwarded-for", address);
}

/** The address that workerd itself says a request comes from; none on Cloudflare, whose own servers
 * write the headers. */
export const peerOf = (request: Request): string | undefined => {
  const { clientIp } = (request as { cf?: { clientIp?: unknown } }).cf ?? {};
  return typeof clientIp === "string" ? clientIp : undefined;
};
