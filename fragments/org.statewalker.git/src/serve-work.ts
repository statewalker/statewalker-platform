// One exchange of git's smart HTTP, answered from a project's repository
// (statewalker/statewalker-root#861), in the server part: the peer of a share pulls or pushes
// (`GitServer`, ./serving.ts, decides who may).
//
// The project's folder is a working copy, not a bare repository: before answering, its changes are
// committed (so the peer pulls what the folder holds now); after a push moved its current branch,
// its files are brought to the new commit (git's `receive.denyCurrentBranch=updateInstead`, safe
// here because the folder was just committed).

import { AuthError } from "@statewalker/core.sdk/access";
import { type Git, ResetMode } from "@statewalker/vcs-commands";
import {
  createFetchHandler,
  createRepositoryFacade,
  createTransportRefStore,
  type RefStore,
} from "@statewalker/vcs-transport";
import type { FilesApi } from "@statewalker/webrun-files";
import { type Ask, PART } from "./halves.js";
import { changedBetween, filesOf, stage } from "./work.js";

const AUTHOR = { name: "File sync", email: "file-sync@statewalker.local" };

/** A project that answers a peer. */
export interface Served {
  files: FilesApi;
  project: string;
  /** Opens the repository as the storage has it now. */
  open(): Promise<Git>;
  ask: Ask;
  give(part: Uint8Array): Promise<void>;
}

/** A smart HTTP request, its body lent by the runtime half (`size` bytes). */
export interface Exchange {
  method: string;
  /** `/info/refs`, `/git-upload-pack` or `/git-receive-pack`. */
  path: string;
  service?: string;
  headers: Record<string, string>;
  size: number;
  /** Whether it is a push. */
  receives: boolean;
}

async function withGit<T>(at: Served, fn: (git: Git) => Promise<T>): Promise<T> {
  const git = await at.open();
  try {
    return await fn(git);
  } finally {
    await git.close?.();
  }
}

/** Every change of the working tree committed (`git add -A`), as the runtime's own work. */
async function commitPending(git: Git, message: string): Promise<boolean> {
  if ((await git.status().call()).isClean()) return false;
  await stage(git, []);
  await git
    .commit()
    .setMessage(message)
    .setAuthor(AUTHOR.name, AUTHOR.email)
    .setCommitter(AUTHOR.name, AUTHOR.email)
    .call();
  return true;
}

/** The ref store receive-pack updates, which first checks every path a pushed commit changes
 * against what the caller may write (the runtime half says), and that nothing was saved in the
 * folder since it was committed: either rejects the ref's update, so the refs stay as they were
 * (the pack's objects are unreachable garbage). */
function guardedRefs(base: RefStore, at: Served): RefStore {
  const check = (from: string | null | undefined, to: string | null | undefined) =>
    // opened anew: what was saved since the folder was committed shows
    withGit(at, async (git) => {
      if (!to) throw new AuthError(403, "A share's refs are not deleted by its peer");
      // the folder was committed before the exchange; a save since (an editor's, a command's,
      // which take no git lock) would be lost to the folder following the push: the push waits
      // for the next sync instead
      if (!(await git.status().call()).isClean())
        throw new Error("The shared folder changed during the push: sync again");
      const paths = from
        ? await changedBetween(git, from, to)
        : (await git.diff().setNewTree(to).call()).flatMap((e) => (e.newPath ? [e.newPath] : []));
      const refused = await at.ask("refused", paths);
      if (refused !== undefined)
        throw new AuthError(403, `The push changes ${refused}, which this share may not write`);
    });
  return new Proxy(base, {
    get(target, key) {
      if (key === "update")
        return async (name: string, oid: string) => {
          await check(await target.get(name), oid);
          return target.update(name, oid);
        };
      if (key === "batch" && target.batch)
        return async (
          commands: Parameters<NonNullable<RefStore["batch"]>>[0],
          options?: object,
        ) => {
          for (const c of commands) await check(c.old ?? (await target.get(c.name)), c.new);
          return target.batch?.(commands, options);
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The request's body, asked of the runtime half in parts. */
async function bodyOf({ ask }: Served, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const body = new Uint8Array(size);
  for (let at = 0; at < size; at += PART) body.set((await ask("body", at)) as Uint8Array, at);
  return body;
}

/** The operation that answers a peer. */
export const serving = {
  exchange: async (at: Served, request: Exchange) => {
    const { method, path, service, headers, size, receives } = request;
    return withGit(at, async (git) => {
      const wrote = await commitPending(git, `Changes in ${at.project}`);
      const before = await git.workingCopy.getHead();
      const history = git.history;
      if (!history) throw new Error(`${at.project} has no history`);
      const refs = createTransportRefStore(history.refs);
      const handler = createFetchHandler({
        resolveRepository: async () => ({
          repository: createRepositoryFacade({ history }),
          refStore: receives ? guardedRefs(refs, at) : refs,
        }),
      });
      const response = await handler(
        new Request(`http://share/repo.git${path}${service ? `?service=${service}` : ""}`, {
          method,
          headers,
          ...(size ? { body: await bodyOf(at, size) } : {}),
        }),
      );
      await at.give(new Uint8Array(await response.arrayBuffer()));
      // a push moved the current branch: the folder follows it
      const changed = receives ? await follow(at, before) : [];
      return {
        value: { status: response.status, headers: Object.fromEntries(response.headers), wrote },
        changed,
      };
    });
  },
};

/** The files brought from commit `before` to the one the current branch is on now; their paths. */
const follow = (at: Served, before: string | undefined) =>
  withGit(at, async (git) => {
    const after = await git.workingCopy.getHead();
    if (!after || after === before) return [];
    await git.reset().setMode(ResetMode.HARD).setRef(after).call();
    // a first push into an empty folder: every file it brought is news
    return before ? changedBetween(git, before, after) : filesOf(at.files);
  });
