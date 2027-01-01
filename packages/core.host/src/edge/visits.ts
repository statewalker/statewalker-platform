// A visitor's request to a public address (../addresses.ts): to the app runtime whose address it is,
// with no token, and to nothing else. No route of the platform answers here, whatever the path.

import type { AddressTarget, Env, VisitAnswer, VisitRequest } from "../index.js";
import { ADDRESSES_OBJECT, peerOf, publicOrigin, tellVisitor } from "../index.js";

/** The longest body of a visitor's request, in bytes. */
export const MAX_VISIT = 10_000_000;

/** The names found, by the host they were found on: an address seldom changes hands, and the app
 * runtime says when one is no longer its own. */
const found = new WeakMap<object, Map<string, AddressTarget>>();

const said = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

/** A request's body; undefined for one that is too long. */
async function bodyOf(request: Request): Promise<Uint8Array | undefined> {
  if (Number(request.headers.get("content-length")) > MAX_VISIT) return undefined;
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let r = await reader?.read(); r && !r.done; r = await reader?.read()) {
    size += r.value.length;
    if (size > MAX_VISIT) {
      void reader?.cancel().catch(() => {});
      return undefined;
    }
    parts.push(r.value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.length;
  }
  return body;
}

/** A cookie that a site sets is that site's alone: never its neighbours'. */
const ownCookie = (cookie: string) => cookie.replace(/;\s*domain\s*=[^;]*/gi, "");

const NO_BODY = new Set([101, 204, 205, 304]);

export async function visit(request: Request, env: Env, name: string): Promise<Response> {
  const nothing = () => said(404, "Nothing is here");
  if (!name || !env.ADDRESSES || !env.PUBLIC_ORIGIN) return nothing();
  if (request.headers.get("upgrade")) return said(426, "No WebSocket at this address");
  const { method } = request;
  const sends = method !== "GET" && method !== "HEAD";
  const body = sends ? await bodyOf(request) : undefined;
  if (sends && !body) return said(413, "The request is too long");
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(request.headers);
  tellVisitor(headers, peerOf(request), env.TRUSTED_PROXIES);
  const asked: VisitRequest = {
    // as the visitor sees it: a web server in front may have ended TLS
    url: `${publicOrigin(env.PUBLIC_ORIGIN, name)}${pathname}${search}`,
    method,
    headers: [...headers].filter(([header]) => header !== "proxy-authorization"),
    ...(body?.length && { body }),
  };
  const names = found.get(env) ?? new Map<string, AddressTarget>();
  found.set(env, names);
  try {
    const known = names.get(name);
    for (const its of known ? [known, undefined] : [undefined]) {
      const to =
        its ??
        (await env.ADDRESSES.getByName(ADDRESSES_OBJECT).call("target", [name])) ??
        undefined;
      if (!to) break;
      const answer = (await env.RUNTIME.getByName(to.runtime).call("visit", [name, to, asked])) as
        | VisitAnswer
        | undefined
        | null;
      if (!answer) {
        names.delete(name);
        continue;
      }
      if (names.size >= 1000) names.clear();
      names.set(name, to);
      const headers = new Headers();
      for (const [header, value] of answer.headers)
        headers.append(header, /^set-cookie$/i.test(header) ? ownCookie(value) : value);
      const none = method === "HEAD" || NO_BODY.has(answer.status);
      return new Response(none ? null : ((answer.body ?? null) as BodyInit | null), {
        status: answer.status,
        headers,
      });
    }
    return nothing();
  } catch (e) {
    // why is the host's to know, not a visitor's
    console.error(`The public address "${name}" failed:`, e);
    return said(500, "This page could not be shown");
  }
}
