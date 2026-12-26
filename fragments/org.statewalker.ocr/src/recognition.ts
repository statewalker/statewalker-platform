// The runtime half's part of the recognition: what is asked of the server part for a file, and the
// steps of its job, which read the files as the runtime and have them read again when their text is
// known.

import { Jobs, Projects, type Workspace } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type PictureFile, type TextRecognitionApi } from "./api.js";
import { LIMITS } from "./limits.js";
import type { RecognizerApi } from "./server.js";
import type { Part } from "./workflow.js";

const TITLE = "Recognize the text of scanned pages and pictures";

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Has the job go on, or started when there is none, or the last one was cancelled or failed. */
async function work(ws: Workspace, server: RecognizerApi, job?: string): Promise<void> {
  if (job) {
    const its = await ws
      .require(Jobs)
      .get(job)
      .catch(() => undefined);
    if (its && its.ended === undefined) return;
  }
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  await server.start(t ? t("job.title", TITLE) : TITLE, job);
}

export async function recognize(
  ws: Workspace,
  server: RecognizerApi,
  { uri, bytes, kind, pages = [1] }: PictureFile,
): ReturnType<TextRecognitionApi["read"]> {
  if (bytes.length > LIMITS.size || !ws.registry.has(Jobs.id)) return undefined;
  const found = await server.find({ uri, hash: await hashOf(bytes), kind, pages });
  if (!found) return undefined;
  if (found.pending) await work(ws, server, found.job);
  return { pages: found.pages, pending: found.pending };
}

/** The file at `uri` is read again by the chain: it looks the same, and now has text. */
async function readAgain(ws: Workspace, uri: string): Promise<void> {
  const products = ws.getFor(Products, undefined);
  if (!products) return;
  const mount = ws.resource(uri).mount;
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const folder = [mount.root, ...projects.map((p) => p.uri)]
    .map((u) => u.replace(/\/+$/, ""))
    .filter((u) => uri.startsWith(`${u}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!folder) return;
  const path = decodeURIComponent(uri.slice(folder.length + 1));
  // waits for no step: only that the chain has taken it
  await products.ready(folder, [], { path, force: true });
}

/** One step of the job: some pages of the file whose turn it is, or having it read again. */
export async function part(ws: Workspace, server: RecognizerApi): Promise<Part> {
  for (;;) {
    const turn = await server.turn();
    if (!turn) return { done: true, count: 0, left: 0 };
    const { key, uris, left } = turn;
    if (turn.read) {
      for (const uri of uris)
        await readAgain(ws, uri).catch((e) =>
          console.error(`${ID}: ${uri} was not read again:`, e),
        );
      await server.told(key);
      return { done: false, count: 0, left };
    }
    let uri: string | undefined;
    let bytes: Uint8Array | undefined;
    for (const each of uris) {
      const content = ws.resource(each).get(FileContent);
      const its = await content?.bytes().catch(() => undefined);
      if (its && key.startsWith(`${await hashOf(its)}:`)) {
        uri = each;
        bytes = its;
        break;
      }
      // it is gone, or another one now: read anew when it is asked for
      await server.forget(each, key);
    }
    if (!uri || !bytes) continue;
    const count = await server.read(key, bytes);
    return { done: false, count, left: left - count, uri };
  }
}
