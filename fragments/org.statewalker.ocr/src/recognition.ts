// The runtime half's part of the recognition: what is asked of the server part for a file, and the
// steps of its job, which read the files as the runtime and have them read again when their text is
// known.

import { Jobs, Projects, plainUri, type Workspace } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type PictureFile, type PlacedPage, type TextRecognitionApi } from "./api.js";
import { LIMITS } from "./limits.js";
import { lending, readRange } from "./ranges.js";
import type { RecognizerApi, Wanted } from "./server.js";
import type { Part } from "./workflow.js";

const TITLE = "Recognize the text of scanned pages and pictures";

/** A file so large is known by samples of it, its size and its date: reading it all takes long. */
const LARGE = 30 * 1024 * 1024;
const SAMPLES = 16;
const SAMPLE = 64 * 1024;

async function hashOf(...parts: BlobPart[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What tells a file's content from another's, and its size; undefined when it is not there. */
export async function identify(
  content: FileContent,
): Promise<{ size: number; hash: string } | undefined> {
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  const { size, lastModified } = stats;
  if (size <= LARGE) {
    const bytes = await content.bytes();
    return bytes && { size: bytes.length, hash: await hashOf(bytes as BlobPart) };
  }
  const parts: Uint8Array[] = [new TextEncoder().encode(`${size} ${lastModified}`)];
  for (let i = 0; i < SAMPLES; i++)
    parts.push(await readRange(content, Math.floor(((size - SAMPLE) * i) / (SAMPLES - 1)), SAMPLE));
  return { size, hash: await hashOf(...(parts as BlobPart[])) };
}

/** Has the job go on, or started when there is none, or the last one was cancelled or failed. */
async function work(ws: Workspace, server: RecognizerApi, job?: string): Promise<void> {
  // reading it asks its Workflow's engine where it stands, which wakes an engine that did not go on
  // by itself after a host restart
  const its =
    job &&
    (await ws
      .require(Jobs)
      .get(job)
      .catch(() => undefined));
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  // also when it runs: it may just have found nothing more to do
  await server.start(
    t ? t("job.title", TITLE) : TITLE,
    its && its.ended === undefined ? undefined : job,
  );
}

/** Has the files read that wait since before the runtime slept, or its job failed. */
export async function resume(ws: Workspace, server: RecognizerApi): Promise<void> {
  if (!ws.registry.has(Jobs.id)) return;
  const waits = await server.waits();
  if (!waits) return;
  await work(ws, server, waits.job);
  // what was read before the restart is told now: the job's step that was cut may be tried again
  // only once its time is over (Cloudflare's local runtime)
  while (await server.waits()) {
    const turn = await server.turn();
    if (!turn?.read) return;
    for (const uri of turn.uris) await readAgain(ws, uri);
    await server.told(turn.key);
  }
}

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

export async function recognize(
  ws: Workspace,
  server: RecognizerApi,
  file: PictureFile,
): ReturnType<TextRecognitionApi["read"]> {
  const its = await wanted(ws, file);
  const found = its && (await server.find(its));
  if (!found) return undefined;
  if (found.pending) await work(ws, server, found.job);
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
  if (found.waiting) await work(ws, server, found.job);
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

/** The resource at `uri`; undefined when its mount is there no more. */
function resourceAt(ws: Workspace, uri: string) {
  try {
    return ws.resource(uri);
  } catch {
    return undefined;
  }
}

/** The file at `uri` is read again by the chain: it looks the same, and now has text. */
async function readAgain(ws: Workspace, uri: string): Promise<void> {
  const products = ws.getFor(Products, undefined);
  if (!products) return;
  const mount = resourceAt(ws, uri)?.mount;
  if (!mount) return;
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const folder = [mount.root, ...projects.map((p) => p.uri)]
    .map((u) => plainUri(u.replace(/\/+$/, "")))
    .filter((u) => plainUri(uri).startsWith(`${u}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!folder) return;
  const path = plainUri(uri).slice(folder.length + 1);
  // waits for no step: only that the chain has taken it
  await products.ready(folder, [], { path, force: true });
}

/** One step of the job: some pages of the file whose turn it is, or having it read again. A file
 * whose storage fails is put off, and stays. */
export async function part(ws: Workspace, server: RecognizerApi): Promise<Part> {
  for (;;) {
    const turn = await server.turn();
    if (!turn) return { done: true, count: 0, left: 0 };
    const { key, uris, left } = turn;
    const putOff = async (uri: string, e: unknown): Promise<Part> => {
      console.warn(`${ID}: ${uri} waits, its storage failed:`, e);
      await server.later(key);
      return { done: false, count: 0, left, away: true };
    };
    if (turn.read) {
      for (const uri of uris) {
        try {
          await readAgain(ws, uri);
        } catch (e) {
          return putOff(uri, e);
        }
      }
      await server.told(key);
      return { done: false, count: 0, left };
    }
    let failed: { uri: string; e: unknown } | undefined;
    for (const uri of uris) {
      const content = resourceAt(ws, uri)?.get(FileContent);
      let its: Awaited<ReturnType<typeof identify>>;
      try {
        its = content && (await identify(content));
      } catch (e) {
        failed = { uri, e };
        continue;
      }
      if (content && its && key.startsWith(`${its.hash}:`)) {
        const count = await lending(content, its.size, (file) => server.read(key, file));
        if (count === "away") {
          failed = { uri, e: "its ranges could not be read" };
          continue;
        }
        return { done: false, count, left: left - count, uri };
      }
      // it is gone, or another one now: read anew when it is asked for
      await server.forget(uri, key);
    }
    if (failed) return putOff(failed.uri, failed.e);
  }
}
