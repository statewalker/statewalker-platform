// Files read in the background, as one job for all that wait, for a fragment whose server part takes
// long to get a text out of a file: the recognition here, and the recordings of
// org.statewalker.transcripts. Each step reads a part of the file whose turn it is, and has a file
// read again by the chain of org.statewalker.build once its text is known.

import { Jobs, Projects, plainUri, type Workspace } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { FileContent } from "@statewalker/system.files/api";
import type { Part } from "./background-server.js";
import { identify } from "./ranges.js";

export type { Part } from "./background-server.js";

/** The file whose turn it is, by any of its addresses; `read`: its text is known, and is to be told
 * of. `key` begins with its content's hash and ":". `left`: what waits, of all files. */
export interface Turn {
  key: string;
  uris: string[];
  read: boolean;
  left: number;
}
/** What the server part keeps of the files that wait. */
export interface Waiting {
  /** Starts the job for the files that wait, unless one runs: `ended` is one that does not. */
  start(title: string, ended?: string): Promise<null>;
  turn(): Promise<Turn | null>;
  told(key: string): Promise<null>;
  /** The file's storage failed: the others go first. */
  later(key: string): Promise<null>;
  waits(): Promise<{ job?: string } | null>;
  forget(uri: string, key: string): Promise<null>;
}
export interface Background {
  id: string;
  title(): Promise<string>;
  /** What its keys begin with: `identify` where it is absent. */
  identify?: typeof identify;
  server: Waiting;
  /** Reads a part of the file `key`. Answers how much of what waits was done; "away": its storage
   * failed. */
  read(key: string, content: FileContent, size: number): Promise<number | "away">;
}

/** Has the job go on, or started when there is none, or the last one was cancelled or failed. */
export async function work(
  ws: Workspace,
  { server, title }: Pick<Background, "server" | "title">,
  job?: string,
): Promise<void> {
  // reading it asks its Workflow's engine where it stands, which wakes an engine that did not go on
  // by itself after a host restart
  const its =
    job &&
    (await ws
      .require(Jobs)
      .get(job)
      .catch(() => undefined));
  // also when it runs: it may just have found nothing more to do
  await server.start(await title(), its && its.ended === undefined ? undefined : job);
}

/** Has the files read that wait since before the runtime slept, or its job failed. */
export async function resume(ws: Workspace, its: Background): Promise<void> {
  if (!ws.registry.has(Jobs.id)) return;
  const { server } = its;
  const waits = await server.waits();
  if (!waits) return;
  await work(ws, its, waits.job);
  // what was read before the restart is told now: the job's step that was cut may be tried again
  // only once its time is over (Cloudflare's local runtime)
  while (await server.waits()) {
    const turn = await server.turn();
    if (!turn?.read) return;
    for (const uri of turn.uris) await readAgain(ws, uri);
    await server.told(turn.key);
  }
}

/** The resource at `uri`; undefined when its mount is there no more. */
export function resourceAt(ws: Workspace, uri: string) {
  try {
    return ws.resource(uri);
  } catch {
    return undefined;
  }
}

/** The file at `uri` is read again by the chain: it looks the same, and now has text. */
export async function readAgain(ws: Workspace, uri: string): Promise<void> {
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
export async function part(ws: Workspace, its: Background): Promise<Part> {
  const { id, server, read } = its;
  for (;;) {
    const turn = await server.turn();
    if (!turn) return { done: true, count: 0, left: 0 };
    const { key, uris, left } = turn;
    const putOff = async (uri: string, e: unknown): Promise<Part> => {
      console.warn(`${id}: ${uri} waits, its storage failed:`, e);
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
      let file: Awaited<ReturnType<typeof identify>>;
      try {
        file = content && (await (its.identify ?? identify)(content));
      } catch (e) {
        failed = { uri, e };
        continue;
      }
      if (content && file && key.startsWith(`${file.hash}:`)) {
        const count = await read(key, content, file.size);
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
