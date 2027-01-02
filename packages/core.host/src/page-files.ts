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
//   page -> runtime  { id, value } | { id, error, refused? }   refused: a `StorageError`'s reason
// The same connection carries the runtime's vault requests (core.shell.browser's vaultAgent): the page
// holds the vault's key, so it seals the secrets the runtime keeps and unseals them for it:
//   runtime -> page  { id, vault: VaultRequest }
// Bytes travel as { $bytes: base64 }. A call waits at most 30 s; with no page connected, or once the
// page it asked is gone, it fails at once, and the explorer shows the error under the storage's root
// (the files are where the page keeps them, nowhere else) until a page connects (`onReturn`).
// A vault request of a page that is gone is put to the next one: an editor with unsaved typing may
// wait for it, and would be lost if it failed.

import type { FilesRpc } from "@statewalker/webrun-files-rpc";
import { decode, encode, type FramePort } from "./page-protocol.js";

export type { FramePort };

import {
  type FilesSpec,
  StorageError,
  type VaultAnswer,
  type VaultRequest,
} from "@statewalker/core.sdk";

type Pending = {
  resolve(v: unknown): void;
  reject(e: Error): void;
  timer: ReturnType<typeof setTimeout>;
  /** The page asked; none while a vault request waits for the next one. */
  page: FramePort | undefined;
  /** What it was asked, and what it fails with when the page goes. */
  frame: string;
  gone: string;
  /** Put to the next page when this one goes. */
  moves: boolean;
};

/** The runtime's end: calls go to the page that connected last. */
export class PageFilesHub {
  #pages: FramePort[] = [];
  #pending = new Map<number, Pending>();
  #next = 0;
  /** Something failed for want of a page. */
  #refused = false;
  /** A page is there again, after something failed for want of one. */
  onReturn: () => void = () => {};

  /** Serves one page's connection; returns what stops it (the socket closed). */
  serve(port: FramePort): () => void {
    this.#pages.push(port);
    port.addEventListener("message", ({ data }) => {
      let reply: { id: number; value?: unknown; error?: string; refused?: unknown };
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
      if (reply.error !== undefined)
        p.reject(
          typeof reply.refused === "string"
            ? new StorageError(reply.refused, reply.error)
            : new Error(reply.error),
        );
      else p.resolve(reply.value);
    });
    port.start?.();
    for (const p of this.#pending.values()) if (!p.page) this.#ask(p, port);
    this.#returned();
    return () => {
      this.#pages = this.#pages.filter((p) => p !== port);
      const next = this.#pages.at(-1);
      // nobody answers what it was asked
      for (const [id, p] of this.#pending) {
        if (p.page !== port) continue;
        if (p.moves) {
          this.#ask(p, next);
          continue;
        }
        this.#pending.delete(id);
        clearTimeout(p.timer);
        this.#refused = true;
        p.reject(new Error(p.gone));
      }
      if (next) this.#returned();
    };
  }

  #ask(pending: Pending, page: FramePort | undefined) {
    pending.page = page;
    page?.postMessage(pending.frame);
  }

  #returned() {
    if (!this.#refused) return;
    this.#refused = false;
    this.onReturn();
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
      true,
    ) as Promise<VaultAnswer>;
  }

  #send(
    message: object,
    timeout: number,
    none: string,
    late: string,
    moves = false,
  ): Promise<unknown> {
    const page = this.#pages.at(-1);
    if (!page) {
      this.#refused = true;
      return Promise.reject(new Error(none));
    }
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(late));
      }, timeout);
      const frame = encode({ id, ...message });
      const pending = { resolve, reject, timer, page, frame, gone: none, moves };
      this.#pending.set(id, pending);
      this.#ask(pending, page);
    });
  }
}
