// Which addresses are read: public ones. A name or a number that leads into the network the host
// is in (its own services, its neighbours, a cloud's metadata) is refused, for whoever asks.

/** The numbers of no public host, as `[first bits, how many of them]`: IPv4. */
const PRIVATE_4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];
const number4 = (ip: string) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
const isPublic4 = (ip: string) =>
  !PRIVATE_4.some(([of, bits]) => {
    const size = 2 ** (32 - bits);
    return Math.floor(number4(ip) / size) === Math.floor(number4(of) / size);
  });

/** The eight numbers of an IPv6 address; undefined when it is none. */
function numbers6(ip: string): number[] | undefined {
  const four = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (four) {
    const [, head, a, b, c, d] = four.map(String);
    const pair = (x: unknown, y: unknown) => (Number(x) * 256 + Number(y)).toString(16);
    return numbers6(`${head}${pair(a, b)}:${pair(c, d)}`);
  }
  const [head = "", tail, more] = ip.split("::");
  if (more !== undefined) return undefined;
  const parts = (text: string | undefined) => (text ? text.split(":") : []);
  const [left, right] = [parts(head), parts(tail)];
  const gap = tail === undefined ? 0 : 8 - left.length - right.length;
  if (gap < 0) return undefined;
  const all = [...left, ...Array<string>(gap).fill("0"), ...right].map((p) =>
    /^[0-9a-f]{1,4}$/i.test(p) ? Number.parseInt(p, 16) : Number.NaN,
  );
  return all.length === 8 && !all.some(Number.isNaN) ? all : undefined;
}

/** Whether the number `ip` is a public host's. */
export function isPublicNumber(ip: string): boolean {
  if (/^\d+(\.\d+){3}$/.test(ip)) return isPublic4(ip);
  const all = numbers6(ip.replace(/%.*$/, ""));
  if (!all) return false;
  const [a = 0, b = 0] = all;
  const last = () => {
    const [x = 0, y = 0] = all.slice(6);
    return isPublic4([x >> 8, x & 255, y >> 8, y & 255].join("."));
  };
  // an IPv4 host under an IPv6 number: 64:ff9b::a.b.c.d (and mapped ones, which are in no range below)
  if (a === 0x64 && b === 0xff9b) return all.slice(2, 6).every((n) => n === 0) && last();
  if (all.slice(0, 5).every((n) => n === 0) && all[5] === 0xffff) return last();
  // 2000::/3 is all that is given out; of it, 6to4, Teredo and the documentation's are no host's own
  if (a >> 13 !== 1) return false;
  return !(a === 0x2002 || (a === 0x2001 && (b < 0x200 || b === 0xdb8)) || a === 0x3fff);
}

/** Names no public host has. */
const INSIDE =
  /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa)$/;

/** What an address typed or pasted means; undefined for one that is no page's. `example.com/a` is
 * read as `https://example.com/a`. */
export function pageAddress(text: string): URL | undefined {
  const typed = text.trim();
  if (!typed || /\s/.test(typed)) return undefined;
  const whole = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed) ? typed : `https://${typed}`;
  const url = URL.parse(whole);
  // a name and a password in an address are someone's
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return undefined;
  url.hash = "";
  return url;
}

/** Whether `url`'s host may be public, by its name or number alone: what a name leads to is known
 * where it is asked for (source.ts). */
export function mayBePublic({ hostname }: URL): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) return isPublicNumber(host.slice(1, -1));
  if (/^\d+(\.\d+){3}$/.test(host)) return isPublicNumber(host);
  return host.includes(".") && !INSIDE.test(host);
}
