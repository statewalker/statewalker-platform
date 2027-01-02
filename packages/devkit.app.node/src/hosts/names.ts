// The names of a server on the internet. Anybody may ask to sign in as any name, and asking for one
// makes its profile, which takes room on the disk. So the server keeps a list of the names it was
// asked to let in, by an invite that the host signed or as its first visitor, and of those that the
// host made for its visitors, and answers for every
// other name itself.

import { appendFileSync, readFileSync } from "node:fs";
import { publicNameAt } from "@statewalker/core.host";
import { isUserName } from "@statewalker/core.sdk/access/sign-in";
import { readInvite } from "@statewalker/core.sdk/access/tokens";

type Fetch = (request: Request) => Promise<Response>;

/** The sign-in routes that ask about the name in their body (core.host's edge). */
const BY_NAME =
  /^\/auth\/(sign-in|devices(\/remove)?|people|passkeys\/(add|remove|open)|link(\/(open|state|answer))?)$/;
/** Of those, the ones that answer "gone" for a ticket they do not know. */
const BY_TICKET = /^\/auth\/link\/(state|answer)$/;

/** `fetch`, for the names listed in `file` (one a line). An enrolment adds its invite's name first,
 * so nobody who holds a name is missing from the list. */
export function forNames(
  file: string,
  publicKey: string,
  fetch: Fetch,
  /** The host's `PUBLIC_ORIGIN`, and the page's own host: a site's paths are its own. */
  sites?: { origin: string; own?: string },
): Fetch {
  const names = new Set(readFileSync(file, "utf8").split("\n").filter(Boolean));
  const add = (name: string) => {
    if (!names.has(name)) appendFileSync(file, `${name}\n`);
    names.add(name);
  };
  return async (request) => {
    const { pathname, hostname } = new URL(request.url);
    if (publicNameAt(sites?.origin, hostname, sites?.own) !== undefined) return fetch(request);
    if (pathname === "/auth/enter") {
      const reply = await fetch(request);
      const { name } = reply.ok ? ((await reply.clone().json()) as { name?: unknown }) : {};
      if (isUserName(name)) add(name);
      return reply;
    }
    const enrolls = pathname === "/auth/enroll";
    const setsUp = pathname === "/auth/setup";
    if (!enrolls && !setsUp && !BY_NAME.test(pathname)) return fetch(request);
    const text = await request.text();
    const on = () =>
      fetch(
        new Request(request.url, {
          method: request.method,
          headers: request.headers,
          ...(text ? { body: text } : {}),
        }),
      );
    let body: { name?: unknown; invite?: unknown } | null;
    try {
      body = JSON.parse(text);
    } catch {
      return on(); // the host says what is wrong with it
    }
    if (enrolls) {
      try {
        const { name } = readInvite(String(body?.invite), publicKey);
        add(name);
      } catch {
        // no invite to this host: refused there, before any name
      }
      return on();
    }
    const name = body?.name;
    if (setsUp) {
      // the host says whether they are its first
      const reply = await on();
      if (reply.ok && isUserName(name)) add(name);
      return reply;
    }
    if (!isUserName(name) || names.has(name)) return on();
    // nobody is listed yet: the first visitor may have come just before the server ended
    if (!names.size && pathname === "/auth/sign-in") {
      const reply = await on();
      if (reply.ok) add(name);
      return reply;
    }
    return BY_TICKET.test(pathname)
      ? Response.json({ error: "This link no longer works. Make a new one." }, { status: 410 })
      : Response.json({ error: "This key does not open that name here" }, { status: 401 });
  };
}
