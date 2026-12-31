// The network as the source of pages. A Worker's `fetch` (workerd, Cloudflare, CellB) reaches the
// public internet alone, and a browser's has the browser's rules for other sites. Node's reaches
// everything its machine does, so there the number a name leads to is looked at before the
// connection is made to it, and to no other.

import { isPublicNumber } from "./address.js";
import type { PageAnswer, PageSourceApi } from "./api.js";

/** A host that turned out to be no public one. */
export class NotPublic extends Error {
  override name = "NotPublic";
}

const HEADERS = {
  accept: "text/html, application/xhtml+xml, text/markdown;q=0.9, text/plain;q=0.8, */*;q=0.1",
  // some sites answer nothing to a reader that gives no name
  "user-agent": "Mozilla/5.0 (compatible; page reader)",
};

const fetched: PageSourceApi = {
  async read(address, signal) {
    let res = await fetch(address, { headers: HEADERS, redirect: "manual", signal });
    // a browser hides where a redirect leads, and follows it only by itself
    if (res.type === "opaqueredirect") res = await fetch(address, { signal });
    return {
      status: res.status,
      type: res.headers.get("content-type") ?? "",
      location: res.headers.get("location") ?? undefined,
      ...(res.redirected ? { address: res.url } : {}),
      body: res.body,
    };
  },
};

type Https = typeof import("node:https");
type Dns = typeof import("node:dns");
type Stream = Pick<typeof import("node:stream"), "Readable">;
type Lookup = NonNullable<import("node:net").TcpNetConnectOpts["lookup"]>;

/** Node's own modules, where this runs on Node itself: in a Worker they are its host's. */
function nodeModules() {
  const { process, navigator } = globalThis as {
    process?: { getBuiltinModule?(name: string): unknown; versions?: { node?: string } };
    navigator?: { userAgent?: string };
  };
  if (!/^(Node\.js|Bun)\b/.test(navigator?.userAgent ?? "") || !process?.getBuiltinModule) return;
  const load = <T>(name: string) => process.getBuiltinModule?.(name) as T | undefined;
  const [https, http, dns, stream] = [
    load<Https>("node:https"),
    load<Https>("node:http"),
    load<Dns>("node:dns"),
    load<Stream>("node:stream"),
  ];
  return https && http && dns && stream ? { https, http, dns, stream } : undefined;
}

/** Reads a page on Node: `allowed` says which numbers may be connected to. */
export function nodeSource(
  { https, http, dns, stream }: NonNullable<ReturnType<typeof nodeModules>>,
  allowed: (ip: string) => boolean = isPublicNumber,
): PageSourceApi {
  // the connection is made to the numbers given here: a name can't lead elsewhere in between
  const lookup: Lookup = (host, options, done) => {
    dns.lookup(host, { ...options, all: true }, (error, all) => {
      if (error) return done(error, "", 0);
      const found = all.filter(({ address }) => allowed(address));
      const [first] = found;
      if (!first) return done(new NotPublic(host), "", 0);
      if ((options as { all?: boolean }).all) done(null, found as never);
      else done(null, first.address, first.family);
    });
  };
  return {
    read: (address, signal) =>
      new Promise<PageAnswer>((resolve, reject) => {
        const url = new URL(address);
        const number = url.hostname.replace(/^\[|\]$/g, "");
        // a number is looked up nowhere
        if (/^[\d.]+$|:/.test(number) && !allowed(number)) return reject(new NotPublic(number));
        const request = (url.protocol === "http:" ? http : https).get(
          url,
          { headers: { ...HEADERS, "accept-encoding": "gzip" }, lookup, signal, agent: false },
          (answer) => {
            const { headers, statusCode = 0 } = answer;
            // what comes is a fault of the reading once the answer began
            answer.on("error", () => {});
            let body = stream.Readable.toWeb(answer) as ReadableStream<Uint8Array>;
            if (/gzip/i.test(headers["content-encoding"] ?? ""))
              body = body.pipeThrough(new DecompressionStream("gzip") as never);
            resolve({
              status: statusCode,
              type: headers["content-type"] ?? "",
              location: headers.location,
              body,
            });
          },
        );
        request.on("error", reject);
      }),
  };
}

/** The host's own way to the network. */
export function networkSource(): PageSourceApi {
  const node = nodeModules();
  return node ? nodeSource(node) : fetched;
}
