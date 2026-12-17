// The broker of one sandbox (statewalker/statewalker-root#848, S2 and S3): code of the page, the
// only way the sandbox reaches the system (ADR 2026-11-19-code-kinds-and-trust). It answers the
// sandbox's requests on a MessagePort within the sandbox's grant: one folder, selected commands,
// proxied network to selected origins.
//
// Commands and files go to the app runtime through a link under the page's token narrowed to the
// grant (`ClientContext.narrow`, src/grant.ts `narrowing`): the runtime's authorizer refuses what
// the grant does not name, whatever the broker does. Every change of the grant narrows a new token
// and revokes the old one; closing revokes the last. The sandbox never holds a token.
//
// What a sandbox never gets, whatever its grant says: a system fragment's command through `call`
// (installing fragments, the vault, security, files outside its folder), an operation the protocol
// does not list, a path outside its folder, an origin not granted, the page's credentials
// (requests go without cookies and refuse redirects), a secret value.

import type { NarrowedLink } from "@statewalker/core.kernel/client";
import {
  checkGrant,
  EMPTY_GRANT,
  inFolder,
  isGrantable,
  narrowing,
  type SandboxGrant,
  SandboxGrantError,
} from "../src/grant.js";
import type { BrokerErrorData, BrokerReply, FileListEntry, ProxiedResponse } from "./protocol.js";

/** How the broker narrows the page's token (`ClientContext.narrow`). */
export type Narrow = (
  code: string,
  params?: Readonly<Record<string, string>>,
) => Promise<NarrowedLink>;

export interface SandboxBrokerOptions {
  /** The sandbox's random id (its origin's). */
  readonly id: string;
  readonly narrow: Narrow;
  /** How proxied requests go out: the page's `fetch` by default. */
  readonly fetch?: typeof fetch;
}

export interface SandboxBroker {
  readonly id: string;
  /** The grant in force. */
  grant(): SandboxGrant;
  /** Replaces the grant: checks it whole (a `SandboxGrantError` keeps the old one), narrows a new
   * token, then revokes the old one. Calls are serialized. */
  setGrant(grant: SandboxGrant): Promise<void>;
  /** Called with every new grant; returns the unsubscribe. */
  observe(listener: (grant: SandboxGrant) => void): () => void;
  /** Answers the sandbox's requests on `port`; returns the stop. */
  serve(port: MessagePort): () => void;
  /** Revokes the token and refuses every request from now on. */
  close(): Promise<void>;
}

class Refusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const forbidden = (message: string) => new Refusal("forbidden", message);
const badRequest = (message: string) => new Refusal("bad-request", message);

function text(value: unknown, name: string): string {
  if (typeof value !== "string") throw badRequest(`${name} must be a string`);
  return value;
}

/** A refusal of the runtime (its status) as the sandbox sees it. */
function fromRuntime(error: unknown): Refusal {
  const e = error as { status?: number; message?: string; kind?: string };
  const message = e?.message ?? String(error);
  if (e?.status === 401 || e?.status === 403) return forbidden(message);
  if (e?.status === 404 || /no such|not found/i.test(message))
    return new Refusal("not-found", message);
  return new Refusal(e?.kind ?? "failed", message);
}

export function createSandboxBroker({
  id,
  narrow,
  fetch: send = (...args) => globalThis.fetch(...args),
}: SandboxBrokerOptions): SandboxBroker {
  let grant = EMPTY_GRANT;
  const first = narrowing(EMPTY_GRANT);
  let link: Promise<NarrowedLink> = narrow(first.code, first.params);
  let closed = false;
  let queue: Promise<unknown> = link;
  const listeners = new Set<(grant: SandboxGrant) => void>();

  async function run(command: string, input: unknown): Promise<unknown> {
    try {
      return await (await link).run(command, input);
    } catch (error) {
      throw fromRuntime(error);
    }
  }

  const path = (value: unknown) => {
    try {
      return inFolder(grant, text(value, "path"));
    } catch (error) {
      if (error instanceof SandboxGrantError) throw forbidden(error.message);
      throw error;
    }
  };

  async function call(command: unknown, input: unknown) {
    const name = text(command, "command");
    // a system command never goes through `call`, granted or not (the files go through files.*)
    if (!isGrantable(name))
      throw forbidden(`${name}: sandboxes never call a system command nor the sandbox's own`);
    return run(name, input ?? {});
  }

  async function list(value: unknown): Promise<FileListEntry[]> {
    const { entries } = (await run("system.files/list", { uri: path(value) })) as {
      entries: { name: string; kind: "file" | "directory" }[];
    };
    return entries
      .map(({ name, kind }) => ({ name, kind }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async function read(value: unknown): Promise<string> {
    const { text: content } = (await run("system.files/read", { uri: path(value) })) as {
      text?: string;
    };
    if (typeof content !== "string") throw new Refusal("not-found", `${String(value)}: no text`);
    return content;
  }

  async function proxy(request: Record<string, unknown>): Promise<ProxiedResponse> {
    let url: URL;
    try {
      url = new URL(text(request.url, "url"));
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw forbidden(`"${request.url}" is not a URL`);
    }
    if (!grant.network.includes(url.origin) || !/^https?:$/.test(url.protocol))
      throw forbidden(`${url.origin} is not granted to this sandbox`);
    const headers = request.headers ?? [];
    if (!Array.isArray(headers)) throw badRequest("headers must be a list of pairs");
    const body = request.body;
    if (body !== undefined && !(body instanceof ArrayBuffer))
      throw badRequest("body must be an ArrayBuffer");
    const response = await send(url.href, {
      method: request.method === undefined ? "GET" : text(request.method, "method"),
      headers: headers as [string, string][],
      ...(body ? { body } : {}),
      // never the page's cookies, and no redirect to an origin nobody granted
      credentials: "omit",
      redirect: "error",
    });
    return {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
      body: await response.arrayBuffer(),
    };
  }

  const operations: Record<string, (request: Record<string, unknown>) => Promise<unknown>> = {
    call: (r) => call(r.command, r.input),
    "files.list": (r) => list(r.path),
    "files.read": (r) => read(r.path),
    "files.write": async (r) => {
      await run("system.files/write", { uri: path(r.path), text: text(r.text, "text") });
      return null;
    },
    fetch: (r) => proxy(r),
  };

  async function answer(request: Record<string, unknown>): Promise<unknown> {
    if (closed) throw forbidden("the sandbox is closed");
    const op = request.op;
    if (typeof op !== "string" || !Object.hasOwn(operations, op))
      throw new Refusal("unknown-operation", `the broker has no operation "${String(op)}"`);
    return (operations[op] as (r: Record<string, unknown>) => Promise<unknown>)(request);
  }

  /** Runs `step` after the grant changes before it. */
  const serial = <T>(step: () => Promise<T>): Promise<T> => {
    const next = queue.then(step, step);
    queue = next.catch(() => {});
    return next;
  };

  return {
    id,
    grant: () => grant,
    setGrant: (next) =>
      serial(async () => {
        if (closed) throw new SandboxGrantError("the sandbox is closed");
        const checked = checkGrant(next);
        const { code, params } = narrowing(checked);
        const fresh = await narrow(code, params);
        const previous = link;
        link = Promise.resolve(fresh);
        grant = checked;
        // the old token goes once the new one is in force
        await (await previous).revoke();
        for (const listener of listeners) listener(grant);
      }),
    observe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    serve(port) {
      const onMessage = async (event: MessageEvent) => {
        const request = event.data as Record<string, unknown> | null;
        const replyId = typeof request?.id === "number" ? request.id : -1;
        let reply: BrokerReply;
        try {
          if (!request || typeof request !== "object") throw badRequest("not a request");
          reply = { id: replyId, value: await answer(request) };
        } catch (error) {
          const data: BrokerErrorData =
            error instanceof Refusal
              ? { code: error.code, message: error.message }
              : { code: "failed", message: (error as Error)?.message ?? String(error) };
          reply = { id: replyId, error: data };
        }
        const transfer =
          "value" in reply && (reply.value as ProxiedResponse | null)?.body instanceof ArrayBuffer
            ? [(reply.value as ProxiedResponse).body]
            : [];
        port.postMessage(reply, transfer);
      };
      port.addEventListener("message", onMessage);
      port.start();
      return () => port.removeEventListener("message", onMessage);
    },
    close: () =>
      serial(async () => {
        if (closed) return;
        closed = true;
        await (await link).revoke();
      }),
  };
}
