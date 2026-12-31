// The runtime half's way to the language service, which its server part runs (./server.ts). It
// sends a program's files once, then only what changed since the last question: a keystroke's
// completions carry the edited text and nothing else.

import { adapter, fail, isFailed, type ServerOf, type Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { ID, Symbols } from "./api.js";
import {
  type Answers,
  type Change,
  type OwnTypes,
  PART,
  type Question,
  type TypeScriptWorkApi,
} from "./halves.js";

/** The fragment's own gateway. It acts as the runtime: the files were narrowed to what the caller
 * sees before (./projects.ts). Internal: no other fragment requires it. */
const Work = declare(ID).adapter<TypeScriptWorkApi>("work");
export const typeScriptWork = () =>
  adapter<TypeScriptWorkApi, ServerOf<TypeScriptWorkApi>>(Work, (f) => {
    const { server } = f.asRuntime();
    return {
      work: (id, change, question) => server.work(id, change, question),
      types: (id, packages, own) => server.types(id, packages, own),
    };
  });

/** The programs whose files are remembered as sent; the server part keeps as many. */
const KEEP = 8;

/** What the server part has of a program. */
interface Sent {
  /** Names it there: made anew with each first sending, so that no other sending (a workspace made
   * again while questions of the one before still run) ever adds to it or is answered from it. */
  id: string;
  revision: number;
  files: ReadonlyMap<string, string>;
  /** Settles when the last question asked was answered: one at a time. */
  last: Promise<unknown>;
}
const nothing = () => ({ id: crypto.randomUUID(), revision: 0, files: new Map() });
const sentBy = new WeakMap<Workspace, Map<string, Sent>>();

/** What makes `before` `after`, in calls of `PART` characters of files at most. */
export function changesOf(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): Omit<Change, "since">[] {
  let part = { put: [] as [string, string][], removed: [] as string[] };
  const parts = [part];
  for (const path of before.keys()) if (!after.has(path)) part.removed.push(path);
  let size = 0;
  for (const [path, text] of after) {
    if (before.get(path) === text) continue;
    size += text.length;
    if (size > PART && part.put.length) {
      part = { put: [], removed: [] };
      parts.push(part);
      size = text.length;
    }
    part.put.push([path, text]);
  }
  return parts;
}

/** What a program answers, the packages it imports and has no types of, and those it was given. */
export interface Answered<T> {
  answer: T;
  missing: string[];
  given: string[];
}

/** Asks the program `key`, whose files are `files`. */
export function ask<N extends keyof Answers>(
  workspace: Workspace,
  key: string,
  files: ReadonlyMap<string, string>,
  question: Question & { name: N },
): Promise<Answered<ReturnType<Answers[N]>>> {
  const programs = sentBy.get(workspace) ?? new Map<string, Sent>();
  sentBy.set(workspace, programs);
  const sent = programs.get(key) ?? { ...nothing(), last: Promise.resolve() };
  // the most recently used last
  programs.delete(key);
  programs.set(key, sent);
  for (const old of [...programs.keys()].slice(0, -KEEP)) programs.delete(old);

  const { work } = workspace.requireFor(Work, undefined);
  /** Whether it was answered; not when the server part is behind. */
  const send = async () => {
    const parts = changesOf(sent.files, files);
    let reply: Awaited<ReturnType<typeof work>> = {};
    for (const [i, part] of parts.entries()) {
      const last = i === parts.length - 1;
      reply = await work(sent.id, { since: sent.revision, ...part }, last ? question : undefined);
      if (!isFailed(reply) && "behind" in reply) return undefined;
      sent.revision++;
    }
    sent.files = files;
    return { reply };
  };
  const forget = () => Object.assign(sent, nothing());
  const answer = async () => {
    try {
      let done = await send();
      if (!done) {
        forget();
        done = await send();
      }
      if (!done) throw new Error("The language service lost the project's files twice");
      const { reply } = done;
      // every command declares it: the runtime tells it in the caller's language
      if (isFailed(reply)) return fail(Symbols, "no-libs", {});
      const { answer, missing = [], given = [] } = reply as Partial<Answered<unknown>>;
      return { answer: answer as ReturnType<Answers[N]>, missing, given };
    } catch (e) {
      // what the server part has is not known
      forget();
      throw e;
    }
  };
  const answered = sent.last.then(answer, answer);
  sent.last = answered;
  answered.catch(() => undefined);
  return answered;
}

/** Gets the types of `packages`, which the program `key` was missing: from `own`, else from the npm
 * registry. */
export async function getTypes(
  workspace: Workspace,
  key: string,
  packages: string[],
  own: OwnTypes = {},
) {
  const sent = sentBy.get(workspace)?.get(key);
  if (sent) await workspace.requireFor(Work, undefined).types(sent.id, packages, own);
}
