// A page read at its address: each address on the way is looked at before it is asked, an answer is
// taken up to a size and a time, and what it says is made Markdown (page.ts).

import { decodeText, MAX_CONTENT, unreadableReason } from "@statewalker/system.files/content";
import { mayBePublic, pageAddress } from "./address.js";
import type { PageAnswer, PageSourceApi } from "./api.js";
import type { PageText } from "./page.js";

export interface ReadPage extends PageText {
  /** The address it was read at in the end. */
  address: string;
}

/** Why a page can't be kept: a code and data of the commands' errors. */
export class PageProblem extends Error {
  readonly code: string;
  readonly data: Record<string, unknown>;
  constructor(code: string, data: Record<string, unknown>) {
    super(`The page can't be read (${code})`);
    this.name = "PageProblem";
    this.code = code;
    this.data = data;
  }
}

/** The largest page taken, in bytes; how many redirects are followed; and how long it may take. */
export const LIMITS = { size: 8 * 1024 * 1024, redirects: 5, time: 30_000 };

/** The bytes of an answer, up to the limit. */
async function bytesOf({ body }: PageAnswer, address: string): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (body)
    for (const reader = body.getReader(); ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > LIMITS.size) {
        await reader.cancel().catch(() => {});
        throw new PageProblem("too-large", { address });
      }
      chunks.push(value);
    }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

/** A page's text in the charset its server names, else the page itself, else as any text. */
function htmlOf(bytes: Uint8Array, type: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const named =
    /charset=\s*["']?([\w:.-]+)/i.exec(type)?.[1] ??
    /<meta[^>]{0,200}charset=\s*["']?([\w:.-]+)/i.exec(head)?.[1];
  if (named && !/^utf-?8$/i.test(named)) {
    try {
      return new TextDecoder(named).decode(bytes);
    } catch {
      // a charset nobody knows
    }
  }
  return decodeText(bytes);
}

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

async function answerOf(source: PageSourceApi, given: string, signal: AbortSignal) {
  let url = pageAddress(given);
  if (!url) throw new PageProblem("not-an-address", { address: given });
  for (let i = 0; i <= LIMITS.redirects; i++) {
    const address = url.href;
    if (!mayBePublic(url)) throw new PageProblem("not-public", { address });
    const answer = await source.read(address, signal).catch((e: unknown): never => {
      const name = e instanceof Error ? e.name : "";
      throw new PageProblem(name === "NotPublic" ? "not-public" : "unreachable", { address });
    });
    if (!isRedirect(answer.status) || !answer.location) {
      const last = pageAddress(answer.address ?? address);
      return { answer, address: last?.href ?? address };
    }
    await answer.body?.cancel().catch(() => {});
    const next = pageAddress(URL.parse(answer.location, address)?.href ?? "");
    if (!next) break;
    url = next;
  }
  throw new PageProblem("unreachable", { address: url.href });
}

/** The page at `given`; throws a `PageProblem` when it can't be kept. */
export async function readPage(source: PageSourceApi, given: string): Promise<ReadPage> {
  const signal = AbortSignal.timeout(LIMITS.time);
  const { answer, address } = await answerOf(source, given, signal);
  const type = answer.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const drop = () => answer.body?.cancel().catch(() => {});
  if (answer.status < 200 || answer.status > 299) {
    await drop();
    throw new PageProblem("refused", { address, status: answer.status });
  }
  const isText = type === "text/plain" || type === "text/markdown";
  if (type && !isText && !/^(text\/html|application\/xhtml\+xml)$/.test(type)) {
    await drop();
    throw new PageProblem("not-a-page", { address, type });
  }
  const bytes = await bytesOf(answer, address).catch((e: unknown): never => {
    throw e instanceof PageProblem ? e : new PageProblem("unreachable", { address });
  });
  try {
    const text = htmlOf(bytes, answer.type);
    let page: PageText | undefined;
    if (isText) page = plainPage(text, address);
    else {
      const { pageText } = await import("./page.js");
      page = pageText(text, address);
      if (!page) throw new PageProblem("needs-a-browser", { address });
    }
    if (!page.markdown.trim()) throw new PageProblem("no-text", { address });
    if (page.markdown.length > MAX_CONTENT) throw new PageProblem("too-large", { address });
    return { ...page, address };
  } catch (e) {
    const reason = unreadableReason(e);
    if (!reason) throw e;
    throw reason === "too-large"
      ? new PageProblem("too-large", { address })
      : new PageProblem("not-a-page", { address, type: type || "?" });
  }
}

/** A text served as it is: Markdown, or one read as such. */
function plainPage(text: string, address: string): PageText {
  const heading = /^\s*#[ \t]+(.+?)[ \t#]*(?:\n|$)/.exec(text);
  const name = decodeURIComponent(new URL(address).pathname.replace(/%(?![0-9a-f]{2})/gi, "%25"))
    .split("/")
    .filter(Boolean)
    .pop();
  return {
    title: heading?.[1]?.slice(0, 300) ?? name ?? new URL(address).hostname,
    markdown: (heading ? text.slice(heading[0].length) : text).trim(),
  };
}
