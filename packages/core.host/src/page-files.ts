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
// The same connection carries the runtime's vault requests (core.shell.browser's vaultAgent): the page
// holds the vault's key, so it seals the secrets the runtime keeps and unseals them for it:
//   runtime -> page  { id, vault: VaultRequest }
// Bytes travel as { $bytes: base64 }. A call waits at most 30 s; with no page connected, or once the
// page it asked is gone, it fails at once, and the explorer shows the error under the storage's root
// (the files are where the page keeps them, nowhere else).

import type { FilesRpc } from "@statewalker/webrun-files-rpc";
import { decode, encode, type FramePort } from "./page-protocol.js";

export type { FramePort };

import type { FilesSpec, VaultAnswer, VaultRequest } from "@statewalker/core.sdk";

type Pending = {
  resolve(v: unknown): void;
  reject(e: Error): void;
  timer: ReturnType<typeof setTimeout>;
  /** The page asked, and what its call fails with when it goes. */
  page: FramePort;
  gone: string;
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
      // nobody answers what it was asked
      for (const [id, { page, gone, timer, reject }] of this.#pending) {
        if (page !== port) continue;
        this.#pending.delete(id);
        clearTimeout(timer);
        reject(new Error(gone));
      }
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
      "The vault is locked: its owner has to open the app in a browser and unlock it",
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
      this.#pending.set(id, { resolve, reject, timer, page, gone: none });
      page.postMessage(encode({ id, ...message }));
    });
  }
}
