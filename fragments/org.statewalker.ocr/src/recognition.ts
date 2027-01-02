// The runtime half's part of the recognition: what is asked of the server part for a file, and the
// files that wait, which its job reads (background.ts).

import { Jobs, type Workspace } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type PictureFile, type PlacedPage, type TextRecognitionApi } from "./api.js";
import { type Background, resourceAt, work } from "./background.js";
import { LIMITS } from "./limits.js";
import { identify, lending } from "./ranges.js";
import type { RecognizerApi, Wanted } from "./server.js";

const TITLE = "Recognize the text of scanned pages and pictures";

/** What the server part is asked of a file; undefined when it is not there, or too large. */
async function wanted(
  ws: Workspace,
  { uri, kind, pages = [1] }: PictureFile,
): Promise<Wanted | undefined> {
  const content = resourceAt(ws, uri)?.get(FileContent);
  if (!content || !ws.registry.has(Jobs.id)) return undefined;
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file" || stats.size > (kind === "pdf" ? LIMITS.size : LIMITS.picture))
    return undefined;
  const its = await identify(content);
  return its && { uri, hash: its.hash, kind, pages };
}

/** The files that wait, as their job reads them. */
export const waiting = (ws: Workspace, server: RecognizerApi): Background => ({
  id: ID,
  server,
  title: async () =>
    ws.registry.has(L10n.id) ? (await ws.require(L10n).translator(ID))("job.title", TITLE) : TITLE,
  read: (key, content, size) => lending(content, size, (file) => server.read(key, file)),
});

export async function recognize(
  ws: Workspace,
  server: RecognizerApi,
  file: PictureFile,
): ReturnType<TextRecognitionApi["read"]> {
  const its = await wanted(ws, file);
  const found = its && (await server.find(its));
  if (!found) return undefined;
  if (found.pending) await work(ws, waiting(ws, server), found.job);
  return { pages: found.pages, pending: found.pending };
}

export async function prepare(
  ws: Workspace,
  server: RecognizerApi,
  file: PictureFile,
): ReturnType<TextRecognitionApi["prepare"]> {
  const its = await wanted(ws, file);
  const found = its && (await server.prepare(its));
  if (!found) return undefined;
  if (found.waiting) await work(ws, waiting(ws, server), found.job);
  return { waiting: found.waiting };
}

export async function places(
  ws: Workspace,
  server: RecognizerApi,
  file: PictureFile,
): Promise<PlacedPage[]> {
  const its = await wanted(ws, file);
  return its ? server.places(its) : [];
}
