// A project's history as one file, a git bundle, written and read by the server part
// (statewalker/statewalker-platform#814). A bundle may be larger than the memory of its host (a
// Durable Object has 128 MB), so none is ever held whole: its bytes go to the runtime half, and
// come from it, a part at a time (./bundles.ts), and the packs are written and indexed within the
// limits for small hosts.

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
import { connectivityErrors, createRepositoryFacade } from "@statewalker/vcs-transport";
import type { FilesApi } from "@statewalker/webrun-files";
import { ExportBundle, ImportBundle, type Imported } from "./api.js";
import type { Ask } from "./halves.js";
import { GIT_DIR } from "./project.js";
import { openRepository } from "./repo.js";
import { changedBetween, filesOf, headOf, making } from "./work.js";

/** The bytes of a bundle that go from one half to the other at once. */
export const BUNDLE_PART = 1024 * 1024;

/** Where the branches of a bundle go that have other commits than the project's own: as the
 * branches of a remote named so ("bundle/main"), to be merged. */
const THEIRS = "bundle";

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
  const { quarantine } = await facade.importPack(pack, { keepPack: true, quarantine: true });
  const tips = header.references.map((r) => r.id);
  try {
    const shallow = new Set((await history.refs.getShallow?.()) ?? []);
    const missing = await connectivityErrors(quarantine?.repository ?? facade, tips, {
      known,
      shallow,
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

/** Whether git can have the ref `name` beside `refs`: `a` and `a/b` cannot both be. */
const fits = (name: string, refs: Iterable<string>) =>
  [...refs].every((r) => !r.startsWith(`${name}/`) && !name.startsWith(`${r}/`));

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
        await store.set(name, id, log);
        await git.checkout().setName(short).setForced(true).call();
        changed = (await filesOf(files)).filter((path) => path !== at);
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
    await store.set(`refs/remotes/${THEIRS}/${short}`, id, log);
    value.diverged.push(`${THEIRS}/${short}`);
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
    const made = !(await files.exists(`/${GIT_DIR}/HEAD`));
    try {
      if (header.objectFormat.name !== "sha1" || header.filter !== undefined)
        throw new Error("A bundle with SHA-256 names, or without some of its files, is not read");
      if (made) {
        if (await holdsFiles(files, at)) fail(ImportBundle, "holds-files", { project });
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
      if (made) await files.remove(`/${GIT_DIR}`);
      throw e;
    } finally {
      await close();
    }
  },
};
