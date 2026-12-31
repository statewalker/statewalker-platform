// What a visitor with no account gets at a deployment's public address (statewalker/statewalker-root
// #1166): the pages of the release in use, else what its scripts answer. A deployment open to who has
// its secret link takes the secret from the link once, and keeps it in a cookie of that address.

import {
  Projects,
  type VisitAnswer,
  type VisitedApi,
  type VisitRequest,
  type Workspace,
} from "@statewalker/core.sdk";
import { outputFolder } from "@statewalker/fragment.build/api";
import { pathsOf, typeOf } from "@statewalker/fragment.preview/pages";
import { Releases } from "@statewalker/fragment.scripts/api";
import { deployed, filesOf, instancesIn } from "./storage.js";

/** The link's parameter that has the secret, and the cookie that keeps it. */
export const LINK = "_visit";
const COOKIE = "statewalker-visit";
/** How long a browser keeps it (s). */
const KEPT = 30 * 24 * 3600;
/** The most of a file that one answer has: a longer one is read in parts (`Range`). */
export const MAX_ANSWER = 25_000_000;

type Headers = VisitAnswer["headers"];

const say = (status: number, text: string, headers: Headers = []): VisitAnswer => ({
  status,
  headers: [
    ["content-type", "text/plain; charset=utf-8"],
    ["cache-control", "no-store"],
    ...headers,
  ],
  body: new TextEncoder().encode(text),
});

const headerOf = ({ headers }: VisitRequest, name: string) =>
  headers.find(([its]) => its.toLowerCase() === name)?.[1];

/** Compares two secrets in a time that does not say where they differ. */
function same(a: string, b: string): boolean {
  let other = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) other |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return other === 0;
}

const cookiesOf = (value: string) =>
  value.split(";").map((pair) => {
    const at = pair.indexOf("=");
    return { name: pair.slice(0, at).trim(), value: pair.slice(at + 1).trim(), pair: pair.trim() };
  });

/** The request without the link's secret and its cookie, and the secrets it had: the scripts do not
 * see them. */
function withoutSecret(request: VisitRequest) {
  const url = new URL(request.url);
  const given = url.searchParams.getAll(LINK);
  // the query as it was written, where it had none
  if (given.length) url.searchParams.delete(LINK);
  const kept: string[] = [];
  const headers = request.headers.flatMap(([name, value]): Headers => {
    if (name.toLowerCase() !== "cookie") return [[name, value]];
    const all = cookiesOf(value);
    kept.push(...all.filter((c) => c.name === COOKIE).map((c) => c.value));
    const others = all.filter((c) => c.name !== COOKIE).map((c) => c.pair);
    return others.length ? [[name, others.join("; ")]] : [];
  });
  return { asked: { ...request, url: url.href, headers }, given, kept };
}

/** The part of a file of `size` bytes that `Range` asks for; undefined for all of it, null for none
 * that is there. */
function rangeOf(range: string | undefined, size: number) {
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "") ?? [];
  if (!from && !to) return undefined;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = Math.min(from && to ? Number(to) : size - 1, size - 1, start + MAX_ANSWER - 1);
  return start > end ? null : { start, end };
}

export const visits = (workspace: Workspace): VisitedApi => ({
  async visit(name, key, request) {
    const its = deployed(workspace).find(({ spec }) => spec.deployment === key);
    if (!its) return undefined;
    const { mount, spec } = its;
    const { asked, given, kept } = withoutSecret(request);
    const reads = request.method === "GET" || request.method === "HEAD";
    const instance = instancesIn(workspace).of(key);
    const project = await workspace.requireFor(Projects, undefined).of(mount.root);
    const output = outputFolder(project ?? {});
    let path: string;
    try {
      path = decodeURIComponent(new URL(asked.url).pathname);
    } catch {
      return say(400, "Not an address");
    }
    const { opened, file } = await instance.visited(
      spec.release,
      reads ? pathsOf(path).map((at) => `${output}/${at}`) : [],
    );
    if (opened.address !== name || opened.visitors === "nobody") return undefined;

    const byLink = opened.visitors === "link";
    if (byLink) {
      const knows = (secrets: string[]) => secrets.some((s) => same(s, opened.key));
      if (!opened.key || !(knows(given) || knows(kept)))
        return say(403, "This page opens with the link that its owner gives", [
          NOT_FOUND_BY_SEARCH,
        ]);
      if (given.length && reads) return entered(asked.url, knows(given) ? opened.key : undefined);
    }
    const answer = file
      ? await fileAnswer(asked, file, `"${key.slice(0, 8)}-${spec.release}"`, (options) =>
          filesOf(instance, spec.release).read(`/${file.path}`, options),
        )
      : ((workspace.registry.has(Releases.id)
          ? await workspace.requireFor(Releases, undefined).answer(mount.root, asked)
          : undefined) ?? say(404, "Nothing is here"));
    if (!byLink) return answer;
    // no cache on the way, and no search engine, keeps what a link opens
    const headers = answer.headers.filter(([h]) => h.toLowerCase() !== "cache-control");
    return {
      ...answer,
      headers: [...headers, ["cache-control", "private, no-cache"], NOT_FOUND_BY_SEARCH],
    };
  },
});

const NOT_FOUND_BY_SEARCH: Headers[number] = ["x-robots-tag", "noindex"];

/** To the same page without the secret in its address, which the browser keeps in a cookie. */
function entered(url: string, key: string | undefined): VisitAnswer {
  const secure = url.startsWith("https:") ? "; Secure" : "";
  const cookie = `${COOKIE}=${key}; Path=/; Max-Age=${KEPT}; HttpOnly; SameSite=Lax${secure}`;
  return say(303, "", [
    ["location", url],
    ["referrer-policy", "no-referrer"],
    ...(key ? ([["set-cookie", cookie]] as Headers) : []),
  ]);
}

/** A file of the release, as `If-None-Match` and `Range` ask for it. */
async function fileAnswer(
  request: VisitRequest,
  { path, size }: { path: string; size: number },
  tag: string,
  read: (options: { start: number; length: number }) => AsyncIterable<Uint8Array>,
): Promise<VisitAnswer> {
  const headers: Headers = [
    ["cache-control", "no-cache"],
    ["etag", tag],
  ];
  const known = headerOf(request, "if-none-match")?.split(",") ?? [];
  if (known.some((k) => k.trim().replace(/^W\//, "") === tag)) return { status: 304, headers };
  headers.push(
    ["content-type", typeOf(path)],
    ["x-content-type-options", "nosniff"],
    ["accept-ranges", "bytes"],
  );
  if (request.method === "HEAD") return { status: 200, headers };
  const since = headerOf(request, "if-range");
  const part = since && since !== tag ? undefined : rangeOf(headerOf(request, "range"), size);
  if (part === null) return say(416, "", [["content-range", `bytes */${size}`]]);
  if (!part && size > MAX_ANSWER) {
    console.error(`${path} is over ${MAX_ANSWER} bytes: it can only be read in parts`);
    return say(500, "This file is too large to be sent whole");
  }
  const { start, end } = part ?? { start: 0, end: size - 1 };
  const body = new Uint8Array(end - start + 1);
  let at = 0;
  if (body.length)
    for await (const bytes of read({ start, length: body.length })) {
      const some = bytes.subarray(0, body.length - at);
      body.set(some, at);
      at += some.length;
      if (at === body.length) break;
    }
  if (!part) return { status: 200, headers, body };
  return {
    status: 206,
    headers: [...headers, ["content-range", `bytes ${start}-${end}/${size}`]],
    body,
  };
}
