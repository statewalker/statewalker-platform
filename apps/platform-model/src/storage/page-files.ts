// PROTOTYPE: storages a page holds, mounted on any host. A browser's private storage (OPFS) and
// the folders a person picked (File System Access API) exist only in that browser, and the app
// runtime may run anywhere (workerd, CellB on a server, CellB in the tab). So the page serves them:
//
//   page                                       app runtime (RuntimeCell)
//   PageFilesServer ── /ws/storage/<runtime> ── PageFilesHub ── ProjectFiles of a project
//   (a FilesRpc server per storage)            (the latest page that connected)  { backend:
//                                                                                 "page-opfs" | "page-local" }
//
// The protocol is webrun-files-rpc's (one call per method, content in chunks), as JSON frames:
//   runtime -> page  { id, spec, method, args }
//   page -> runtime  { id, value } | { id, error }
// The same connection carries the runtime's vault requests (src/vault/vault-client.ts): the page
// holds the vault's key, so it seals the secrets the runtime keeps and unseals them for it:
//   runtime -> page  { id, vault: VaultRequest }
// Bytes travel as { $bytes: base64 }. A call waits at most 30 s; with no page connected it fails
// at once, and the explorer shows the error under the storage's root (the files are where the
// page keeps them, nowhere else).

import type { FilesApi } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import type { VaultAgent, VaultAnswer, VaultRequest } from "../vault/vault-client.ts";
import type { FilesSpec } from "./files-backends.ts";

/** The backends a page serves. */
export const PAGE_BACKENDS = ["page-opfs", "page-local"] as const;
export const isPageBackend = (backend: string) => backend.startsWith("page-");

/** One end of a socket or a MessagePort, as both hubs use it. */
export interface FramePort {
  postMessage(data: string): void;
  addEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  start?(): void;
}

const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** JSON with bytes: a Uint8Array becomes { $bytes: base64 } and back. */
export const encode = (value: unknown) =>
  JSON.stringify(value, (_, v) =>
    v instanceof Uint8Array
      ? { $bytes: toBase64(v) }
      : ArrayBuffer.isView(v) && !(v instanceof DataView)
        ? { $bytes: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
        : v,
  );
export const decode = (text: string) =>
  JSON.parse(text, (_, v) =>
    v && typeof v === "object" && typeof v.$bytes === "string"
      ? Uint8Array.from(atob(v.$bytes), (c) => c.charCodeAt(0))
      : v,
  );

type Pending = {
  resolve(v: unknown): void;
  reject(e: Error): void;
  timer: ReturnType<typeof setTimeout>;
};

/** The runtime's end: calls go to the page that connected last. */
export class PageFilesHub {
  #pages: FramePort[] = [];
  #pending = new Map<number, Pending>();
  #next = 0;

  /** Serves one page's connection; returns what stops it (the socket closed). */
  serve(port: FramePort): () => void {
    this.#pages.push(port);
    port.addEventListener("message", ({ data }) => {
      let reply: { id: number; value?: unknown; error?: string };
      try {
        reply = decode(String(data));
      } catch (e) {
        // a broken frame fails its call by timeout; it must not take the host down
        console.warn(`page storage: a frame that is not JSON: ${(e as Error).message}`);
        return;
      }
      const p = this.#pending.get(reply.id);
      if (!p) return;
      this.#pending.delete(reply.id);
      clearTimeout(p.timer);
      if (reply.error !== undefined) p.reject(new Error(reply.error));
      else p.resolve(reply.value);
    });
    port.start?.();
    return () => {
      this.#pages = this.#pages.filter((p) => p !== port);
    };
  }

  get connected(): boolean {
    return this.#pages.length > 0;
  }

  call(spec: FilesSpec, method: keyof FilesRpc, args: unknown[]): Promise<unknown> {
    const where = `${spec.backend}: ${spec.root ?? spec.handle}`;
    return this.#send(
      { spec, method, args },
      30_000,
      `This storage is kept by a browser (${where}): open the app there`,
      `The page holding ${where} did not answer`,
    );
  }

  /** Asks the latest page for its vault: it may ask the person for the password first, so it
   * waits longer. */
  vault(request: VaultRequest): Promise<VaultAnswer> {
    return this.#send(
      { vault: request },
      300_000,
      "The vault is locked: open the app in a browser and unlock it",
      "The vault was not unlocked in time",
    ) as Promise<VaultAnswer>;
  }

  #send(message: object, timeout: number, none: string, late: string): Promise<unknown> {
    const page = this.#pages.at(-1);
    if (!page) return Promise.reject(new Error(none));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(late));
      }, timeout);
      this.#pending.set(id, { resolve, reject, timer });
      page.postMessage(encode({ id, ...message }));
    });
  }
}

/** The page's end: opens each storage once (`open`) and answers the runtime's calls with a
 * FilesRpc server over it; answers its vault requests with `vault`, if this end holds one. */
export function servePageFiles(
  port: FramePort,
  open: (spec: FilesSpec) => Promise<FilesApi>,
  vault?: VaultAgent,
): void {
  const servers = new Map<string, Promise<ReturnType<typeof newFilesRpcServer>>>();
  const serverOf = (spec: FilesSpec) => {
    const key = `${spec.backend}:${spec.root ?? spec.handle}`;
    let server = servers.get(key);
    if (!server) {
      server = open(spec).then((fs) => newFilesRpcServer({ fs }));
      servers.set(key, server);
      server.catch(() => servers.delete(key)); // a refused grant may be granted later
    }
    return server;
  };
  port.addEventListener("message", async ({ data }) => {
    const {
      id,
      spec,
      method,
      args,
      vault: request,
    } = decode(String(data)) as {
      id: number;
      spec: FilesSpec;
      method: keyof FilesRpc;
      args: unknown[];
      vault?: VaultRequest;
    };
    try {
      if (request) {
        if (!vault) throw new Error("This client holds no vault");
        return port.postMessage(encode({ id, value: await vault.answer(request) }));
      }
      const rpc = await serverOf(spec);
      const value = await (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
      port.postMessage(encode({ id, value: value ?? null }));
    } catch (e) {
      port.postMessage(encode({ id, error: String((e as Error)?.message ?? e) }));
    }
  });
  port.start?.();
}
