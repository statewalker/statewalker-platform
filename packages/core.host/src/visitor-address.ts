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

/** An address as its bits ("11001011…", 32 of them or 128); undefined for what is none. */
function bitsOf(address: string): string | undefined {
  const bits = (values: number[], each: number) =>
    values.map((value) => value.toString(2).padStart(each, "0")).join("");
  if (/^\d+(\.\d+){3}$/.test(address)) {
    const parts = address.split(".").map(Number);
    return parts.every((part) => part < 256) ? bits(parts, 8) : undefined;
  }
  if (!/^[0-9a-f:]+$/.test(address) || !address.includes(":")) return undefined;
  const [head = [], tail, ...more] = address
    .split("::")
    .map((half) => (half ? half.split(":") : []));
  const missing = 8 - head.length - (tail?.length ?? 0);
  if (more.length || (tail ? missing < 1 : missing !== 0)) return undefined;
  const groups = [...head, ...Array<string>(tail ? missing : 0).fill("0"), ...(tail ?? [])];
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))
    ? bits(
        groups.map((group) => Number.parseInt(group, 16)),
        16,
      )
    : undefined;
}

/** Whether `address` is `range`, an address or a network (`172.70.0.0/16`). */
function isIn(address: string, range: string): boolean {
  const [network = "", length] = range.split("/");
  const own = bitsOf(address);
  const its = bitsOf(plain(network));
  if (!own || !its || own.length !== its.length) return false;
  if (length !== undefined && !(/^\d+$/.test(length) && Number(length) <= its.length)) return false;
  return own.startsWith(its.slice(0, length === undefined ? its.length : Number(length)));
}

/** This machine and the networks that no visitor from the internet connects from: loopback, private,
 * link-local, and shared by a provider. */
const NEAR = [
  ...["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
  ...["169.254.0.0/16", "100.64.0.0/10", "::1", "fc00::/7", "fe80::/10"],
];

const isProxy = (peer: string, proxies: string | undefined) =>
  [...NEAR, ...(proxies ?? "").split(/[\s,]+/)].some((range) => range && isIn(peer, range));

/** Headers that name a visitor, as proxies write them. */
const NAMING = ["x-forwarded-for", "cf-connecting-ip", "true-client-ip", "x-real-ip", "forwarded"];

/** Makes `headers` tell the address of the visitor, where the host knows the connection's own, `peer`
 * (undefined: nothing changes). What the headers say stays when a proxy connects: one on this machine
 * or its private network, or one of `proxies` (`TRUSTED_PROXIES`, addresses and networks by commas). Anybody else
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

/** The network a request comes from, to count by: its address, or the first half of an IPv6 one,
 * which one visitor has to themselves. Of the addresses that proxies wrote, each behind the one it
 * saw, the last that is no proxy's: what stands before it a visitor may have made up. */
export function networkOf(headers: Headers, proxies?: string): string {
  const all = (headers.get("x-forwarded-for") ?? "").split(",").map(plain).filter(Boolean);
  const address = all.findLast((a) => !isProxy(a, proxies)) ?? all.at(-1) ?? "";
  const bits = address.includes(":") ? bitsOf(address) : undefined;
  return bits ? BigInt(`0b${bits.slice(0, 64)}`).toString(16) : address.slice(0, 64);
}
