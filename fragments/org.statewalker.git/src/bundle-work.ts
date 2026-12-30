// A project's history as one file, a git bundle, written and read by the server part
// (statewalker/statewalker-platform#814). A bundle may be larger than the memory of its host (a
// Durable Object has 128 MB), so none is ever held whole: its bytes go to the runtime half, and
// come from it, a part at a time (./bundles.ts). A pack is imported within the limits for small
// hosts; an exported one is written with the library's usual caches, whose limits its bundle command
// does not take yet (statewalker/webrun-vcs#998).

import { fail } from "@statewalker/core.sdk";
import {
  type BundleHeader,
  FastForwardMode,
  type Git,
  readBundleStream,
  verifyBundleIn,
} from "@statewalker/vcs-commands";
import {
  historyWithoutLazyFetch,
  isValidRefName,
  SMALL_HOST_MEMORY_PROFILE,
} from "@statewalker/vcs-core";
import { connectivityErrors, createRepositoryFacade, ReceivedPack } from "@statewalker/vcs-transport";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import { ExportBundle, ImportBundle, type Imported } from "./api.js";
import type { Ask } from "./halves.js";
import { GIT_DIR } from "./project.js";
import { openRepository } from "./repo.js";
import {
  broughtBy,
  changedBetween,
  EMPTY_TREE,
  filesOf,
  headOf,
  making,
  takenBack,
  Wrote,
} from "./work.js";

/** The bytes of a bundle that go from one half to the other at once. */
export const BUNDLE_PART = 1024 * 1024;

/** Where the branches of a bundle go that have other commits than the project's own: as the
 * branches of a remote named so ("bundle/main"), to be merged. */
const THEIRS = "bundle";

/** The bytes of an object's name: only SHA-1 bundles are read. */
const SHA1_BYTES = 20;

const HEADS = "refs/heads/";
const TAGS = "refs/tags/";

/** A project whose history is written to a bundle, or read from one. */
export interface Bundled {
  files: FilesApi;
  project: string;
  ask: Ask;
  give(part: Uint8Array): Promise<void>;
}

/** The chunks of `bytes` in parts of `BUNDLE_PART`: a pack is written in many small ones. */
async function* inParts(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let part = new Uint8Array(BUNDLE_PART);
  let length = 0;
  for await (const chunk of bytes)
    for (let at = 0; at < chunk.length; ) {
      const taken = chunk.subarray(at, at + BUNDLE_PART - length);
      part.set(taken, length);
      at += taken.length;
      length += taken.length;
      if (length < BUNDLE_PART) continue;
      yield part;
      part = new Uint8Array(BUNDLE_PART);
      length = 0;
    }
  if (length) yield part.subarray(0, length);
}

/** The bundle's bytes, asked of the runtime half a part at a time. */
async function* lentBundle(ask: Ask): AsyncGenerator<Uint8Array> {
  for (let at = 0; ; ) {
    const part = (await ask("bundle", at, BUNDLE_PART)) as Uint8Array;
    if (!part.length) return;
    yield part;
    at += part.length;
  }
}

const open = (files: FilesApi, project: string) =>
  openRepository(files, project, {}, GIT_DIR, SMALL_HOST_MEMORY_PROFILE);

/** Every ref with the object it names, by its full name. */
async function refsOf(git: Git): Promise<Map<string, string>> {
  const refs = new Map<string, string>();
  const store = git.workingCopy.history.refs;
  for await (const { name } of store.list("refs/")) {
    const id = (await store.resolve(name))?.objectId;
    if (id) refs.set(name, id);
  }
  return refs;
}

/** Stores the bundle's objects, once it is known that nothing its refs reach is missing: until
 * then they are apart, and a bundle that is refused leaves none. */
async function storeObjects(
  git: Git,
  header: BundleHeader,
  pack: AsyncIterable<Uint8Array>,
  known: string[],
) {
  const history = historyWithoutLazyFetch(git.workingCopy.history);
  const facade = createRepositoryFacade({ history, memory: SMALL_HOST_MEMORY_PROFILE });
  const shallow = new Set((await history.refs.getShallow?.()) ?? []);
  // what each object refers to is noted as the pack is stored, so the check does not read it again
  const received = new ReceivedPack({ rawLength: SHA1_BYTES, shallow });
  const { quarantine } = await facade.importPack(pack, {
    keepPack: true,
    quarantine: true,
    onObject: received.onObject,
    onContent: received.onContent,
  });
  const tips = header.references.map((r) => r.id);
  try {
    const missing = await connectivityErrors(quarantine?.repository ?? facade, tips, {
      known,
      shallow,
      received,
    });
    if (missing) throw new Error(`The bundle is not whole: ${missing.join(" ")}`);
    await quarantine?.commit();
  } catch (e) {
    await quarantine?.discard().catch(() => {});
    throw e;
  }
}

/** Whether the project's folder holds a file, the bundle at `at` aside. */
const holdsFiles = async (files: FilesApi, at?: string) =>
  (await filesOf(files)).some((path) => path !== at);

/** Whether the path `name` can be beside `refs`, of git's refs or of files: `a` and `a/b` cannot both be. */
const fits = (name: string, refs: Iterable<string>) =>
  [...refs].every((r) => !r.startsWith(`${name}/`) && !name.startsWith(`${r}/`));

/** Checks out `id` as the branch `name`, which has no commit yet, in a folder that holds nothing but
 * the bundle at `at`: all of it, or nothing. The files it brought. */
async function firstCheckout(git: Git, name: string, id: string, files: FilesApi, at?: string) {
  const store = git.workingCopy.history.refs;
  const brings = await changedBetween(git, EMPTY_TREE, id);
  // (a file where the bundle's folder is, or a folder in its place, would remove it too)
  if (at && (brings.includes(at) || !fits(at, brings)))
    throw new Error(`The history has a file where the bundle lies, ${at}: move the bundle`);
  const index = `/${GIT_DIR}/index`;
  const staged = (await files.exists(index)) ? await readFile(files, index) : undefined;
  await store.set(name, id, { message: "bundle: imported" });
  try {
    await git.checkout().setName(name.slice(HEADS.length)).setForced(true).call();
  } catch (e) {
    await takenBack(files, await broughtBy(git).catch(() => []));
    if (staged) await files.write(index, [staged]);
    else await files.remove(index);
    await store.remove(name);
    throw e;
  }
  return brings;
}

/** Brings the bundle's branches and tags to a repository that holds its objects. No commit of the
 * project's own is lost: a branch only moves forward. */
async function bringRefs(git: Git, header: BundleHeader, files: FilesApi, at?: string) {
  const { refs: store, commits } = git.workingCopy.history;
  const had = await refsOf(git);
  const { branch } = await headOf(git);
  const current = branch && `${HEADS}${branch}`;
  const value: Imported = { created: [], updated: [], diverged: [], kept: [] };
  let changed: string[] = [];
  const log = { message: "bundle: imported" };
  const theirs = header.references
    .filter(({ name }) => (name.startsWith(HEADS) || name.startsWith(TAGS)) && isValidRefName(name))
    // the branch that is checked out first: when its files cannot follow, no ref has moved
    .sort((a, b) => Number(b.name === current) - Number(a.name === current));
  try {
    for (const { name, id } of theirs) {
      const short = name.replace(/^refs\/(heads|tags)\//, "");
      const mine = had.get(name);
      if (mine === id) continue;
      if (!mine) {
        // (the branch that is checked out has no commit yet: its files come with it)
        if (name === current) {
          if (await holdsFiles(files, at)) {
            value.kept.push(short);
            continue;
          }
          changed = await firstCheckout(git, name, id, files, at);
        } else if (fits(name, had.keys())) await store.set(name, id, log);
        else {
          value.kept.push(short);
          continue;
        }
        had.set(name, id);
        value.created.push(short);
        continue;
      }
      if (name.startsWith(TAGS)) {
        value.kept.push(short);
        continue;
      }
      if (await commits.isAncestor(id, mine)) continue;
      if (await commits.isAncestor(mine, id)) {
        if (name === current) {
          const result = await git
            .merge()
            .include(id)
            .setFastForwardMode(FastForwardMode.FF_ONLY)
            .call();
          if ((await git.workingCopy.getHead()) !== id)
            throw new Error(
              `${short} stays as it is: ${[...(result.failingPaths?.keys() ?? [])].join(", ") || result.message || result.status}`,
            );
          changed = await changedBetween(git, mine, id);
        } else await store.set(name, id, log);
        value.updated.push(short);
        continue;
      }
      const beside = `refs/remotes/${THEIRS}/${short}`;
      // (an earlier import may have left `bundle/x` where `bundle/x/y` would go)
      if (!fits(beside, had.keys())) {
        value.kept.push(short);
        continue;
      }
      await store.set(beside, id, log);
      had.set(beside, id);
      value.diverged.push(`${THEIRS}/${short}`);
    }
  } catch (e) {
    // (the files that moved before it failed are news all the same)
    throw changed.length ? new Wrote(e, changed) : e;
  }
  return { value, changed };
}

/** The branch a new repository is on: the one the bundle's HEAD was on. */
function branchOf(header: BundleHeader): string | undefined {
  const heads = header.references.filter((r) => r.name.startsWith(HEADS) && isValidRefName(r.name));
  const head = header.references.find((r) => r.name === "HEAD")?.id;
  const on = heads.filter((r) => r.id === head);
  const among = on.length ? on : heads;
  const its = among.find((r) => /^refs\/heads\/(main|master)$/.test(r.name)) ?? among[0];
  return its?.name.slice(HEADS.length);
}

export const bundling = {
  /** The branches and tags, or `branch` alone, with their history; with `since`, without what that
   * commit already has. Given in parts. */
  exportBundle: async (
    { files, project, give }: Bundled,
    { since, branch }: { since?: string; branch?: string },
  ) => {
    const git = await open(files, project);
    try {
      const create = git.bundleCreate();
      if (branch) create.addArgument(`${HEADS}${branch}`);
      else {
        if (await git.workingCopy.getHead()) create.addArgument("HEAD");
        create.addArgument("--branches").addArgument("--tags");
      }
      if (since) create.addArgument(`^${since}`);
      const made = await create.callStream().catch((e: unknown) => {
        if (!/Refusing to create empty bundle/.test(String(e))) throw e;
        return fail(ExportBundle, "nothing-to-export", { project });
      });
      if (!made.bundle) throw new Error(made.stderr);
      for await (const part of inParts(made.bundle)) await give(part);
      return { value: {} };
    } finally {
      await git.close?.();
    }
  },

  /** The history a bundle holds, brought to the project's repository; a folder that holds nothing
   * but the bundle (`at`, when it is in there) becomes one first. */
  importBundle: async (
    { files, project, ask }: Bundled,
    { file, at }: { file: string; at?: string },
  ) => {
    const opened = await readBundleStream(lentBundle(ask));
    if (!opened.ok) return fail(ImportBundle, "not-a-bundle", { file });
    const { header, pack, close } = opened.bundle;
    const isNew = !(await files.exists(`/${GIT_DIR}/HEAD`));
    let made = false;
    try {
      if (header.objectFormat.name !== "sha1" || header.filter !== undefined)
        throw new Error("A bundle with SHA-256 names, or without some of its files, is not read");
      if (isNew) {
        // a damaged repository, or the file that links a worktree: its history is not ours to replace
        if (await files.exists(`/${GIT_DIR}`))
          throw new Error(`${GIT_DIR} is there, but is no repository that can be opened`);
        if (await holdsFiles(files, at)) fail(ImportBundle, "holds-files", { project });
        made = true;
        await making.init(files, { branch: branchOf(header) });
      }
      const git = await open(files, project);
      try {
        const { history } = git.workingCopy;
        const known = [...new Set((await refsOf(git)).values())];
        const lacking: string[] = [];
        for (const { id } of header.prerequisites)
          if (!(await history.commits.has(id))) lacking.push(id);
        const { ok } = await verifyBundleIn(
          {
            history,
            refValues: async () => known,
            shallow: async () => (await history.refs.getShallow?.()) ?? [],
          },
          header,
          { quiet: true },
        );
        if (!ok)
          fail(ImportBundle, "missing-base", {
            project,
            commits: (lacking.length ? lacking : header.prerequisites.map((p) => p.id)).join(", "),
          });
        await storeObjects(git, header, pack, known);
        return await bringRefs(git, header, files, at);
      } finally {
        await git.close?.();
      }
    } catch (e) {
      // an import that failed leaves no repository of its making, nor the files it brought
      if (made) {
        if (e instanceof Wrote) await takenBack(files, e.changed);
        await files.remove(`/${GIT_DIR}`);
      }
      throw e;
    } finally {
      await close();
    }
  },
};
