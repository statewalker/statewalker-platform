// A repository of builds, in the server part (statewalker/statewalker-root#966): what a builder
// makes of a fragment's sources is written straight into a git repository of its own, apart from
// the sources' one. The built files are its blobs: no folder holds them too.
//
//   refs/heads/builds/<n>       a development build, one commit with no parent; HEAD names the
//                               newest. The others go with the next build, but for those in use
//   refs/tags/<id>@<version>    a stable version, for good: its manifest names the commit of its
//                               sources
//
// What no branch or tag reaches is removed after each build.

import type { FragmentManifest } from "@statewalker/core.sdk/archive";
import { checkRelease, manifestText, readManifest } from "@statewalker/core.sdk/archive";
import { Git } from "@statewalker/vcs-commands";
import { type History, ObjectType } from "@statewalker/vcs-core";
import { prune } from "@statewalker/vcs-store-files";
import type { FilesApi } from "@statewalker/webrun-files";
import { decode, fileAt, gitDirOf, MIRROR, openAt, TAGS, TEXT_LIMIT, underName } from "./git.js";
import { MANIFEST, type Release, sha256 } from "./names.js";

const BUILDS = "refs/heads/builds/";
const HEAD = "HEAD";
const encode = (text: string) => new TextEncoder().encode(text);

/** Who a commit is by, and when (ms since the epoch). */
export interface By {
  by: string;
  at: number;
}
const signature = ({ by, at }: By) => ({
  name: by,
  email: `${by.replace(/[^\w.-]+/g, "-")}@users.noreply.statewalker`,
  timestamp: Math.floor(at / 1000),
  tzOffset: "+0000",
});

/** The bare repository in the folder `files`, made when there is none. */
async function builds(files: FilesApi): Promise<History> {
  if ((await gitDirOf(files, "")) === undefined) {
    const init = Git.init().setFilesApi(underName(files)).setGitDir(MIRROR).setBare(true);
    (await init.setInitialBranch("builds/0").call()).git.close();
    // the repository of the sources, whose folder this one is in, leaves it out
    await files.write("/.gitignore", [encode("*\n")]);
  }
  return openAt(files, "");
}

/** Keeps the built file `text`; its name in the repository. */
export const storeFile = async (files: FilesApi, text: string): Promise<string> =>
  (await builds(files)).blobs.store([encode(text)]);

/** The built file that `storeFile` named `id`; undefined when the repository lost it. */
export async function storedFile(files: FilesApi, id: string): Promise<string | undefined> {
  const content = await (await builds(files)).blobs.load(id);
  if (!content) return undefined;
  const decoder = new TextDecoder();
  let text = "";
  for await (const part of content) text += decoder.decode(part, { stream: true });
  return text + decoder.decode();
}

async function headOf(history: History): Promise<{ n: number; commit: string } | undefined> {
  const ref = await history.refs.resolve(HEAD);
  const n = ref?.name.startsWith(BUILDS) ? Number(ref.name.slice(BUILDS.length)) : Number.NaN;
  return ref?.objectId && n > 0 ? { n, commit: ref.objectId } : undefined;
}

async function manifestAt(history: History, commit: string): Promise<FragmentManifest> {
  const text = await fileAt(history, commit, MANIFEST, TEXT_LIMIT);
  if (!text) throw new Error(`${commit} has no ${MANIFEST}`);
  return readManifest(JSON.parse(decode(text)));
}

/** The newest development build of a repository of builds. */
export async function newestBuild(history: History): Promise<Release | undefined> {
  const head = await headOf(history);
  if (!head) return undefined;
  const { id, version } = await manifestAt(history, head.commit);
  return { id, version, commit: head.commit };
}

type Entries = Record<string, string>;
const treeOf = (history: History, entries: Entries) =>
  history.trees.store(Object.entries(entries).map(([name, id]) => ({ mode: 0o100644, name, id })));

async function commitOf(history: History, tree: string, by: By, message: string) {
  const who = signature(by);
  return history.commits.store({ tree, parents: [], author: who, committer: who, message });
}

/** Commits a build: `stored`, its files by the names `storeFile` gave, and its manifest. The same
 * build again is the one that is there. `used`: the commits of the builds that run somewhere. */
export async function commitBuild(
  files: FilesApi,
  stored: Entries,
  manifest: string,
  used: readonly string[],
  by: By,
): Promise<Release> {
  const history = await builds(files);
  const { id, version } = readManifest(JSON.parse(manifest));
  const tree = await treeOf(history, {
    ...stored,
    [MANIFEST]: await history.blobs.store([encode(manifest)]),
  });
  const last = await headOf(history);
  if (last && (await history.commits.load(last.commit))?.tree === tree)
    return { id, version, commit: last.commit };
  const commit = await commitOf(history, tree, by, `${id} ${version}, a development build\n`);
  const branch = `${BUILDS}${(last?.n ?? 0) + 1}`;
  await history.refs.set(branch, commit);
  await history.refs.setSymbolic(HEAD, branch);
  const over: string[] = [];
  for await (const { name } of history.refs.list(BUILDS)) {
    const at = (await history.refs.resolve(name))?.objectId;
    if (name !== branch && !(at && used.includes(at))) over.push(name);
  }
  for (const name of over) await history.refs.remove(name);
  await prune({ history, files: underName(files), gitDir: MIRROR });
  return { id, version, commit };
}

/** Makes the newest build a stable version, from the committed sources `source`: a commit of the
 * same files, its manifest naming the sources, and its tag. */
export async function tagBuild(
  files: FilesApi,
  source: { repository: string; commit: string },
  by: By,
): Promise<Release> {
  const history = await builds(files);
  const head = await headOf(history);
  if (!head) throw new Error("Nothing is built yet");
  const built = await manifestAt(history, head.commit);
  // the source where a manifest has it: after the description
  const { manifestVersion, id, version, package: name, title, description, ...rest } = built;
  const manifest: FragmentManifest = {
    ...{ manifestVersion, id, version, package: name, title, description, source },
    ...rest,
    source,
  };
  checkRelease(manifest);
  const tag = `${TAGS}${id}@${version}`;
  if (await history.refs.has(tag))
    throw new Error(`${id}@${version} is there already: give package.json another version`);
  const text = manifestText(manifest);
  const entries: Entries = { [MANIFEST]: await history.blobs.store([encode(text)]) };
  const tree = (await history.commits.load(head.commit))?.tree as string;
  for await (const entry of (await history.trees.load(tree)) ?? [])
    entries[entry.name] ??= entry.id;
  const commit = await commitOf(history, await treeOf(history, entries), by, `${id} ${version}\n`);
  await history.refs.set(
    tag,
    await history.tags.store({
      object: commit,
      objectType: ObjectType.COMMIT,
      tag: `${id}@${version}`,
      tagger: signature(by),
      message: `id: ${id}\nversion: ${version}\n${MANIFEST} sha256: ${await sha256(text)}\n`,
    }),
  );
  return { id, version, commit };
}

/** Copies the release `id`@`version` of a repository to one of the folder `to`: that folder's own,
 * else its `<id>.git`, made when there is none. The same commit and the same tag. */
export async function copyRelease(from: History, to: FilesApi, release: Release): Promise<Release> {
  const { id, version, commit } = release;
  let gitDir = await gitDirOf(to, "");
  if (gitDir === undefined) {
    gitDir = `${id}.git`;
    if ((await gitDirOf(to, gitDir)) === undefined) {
      const init = Git.init().setFilesApi(to).setGitDir(gitDir).setBare(true);
      (await init.setInitialBranch("main").call()).git.close();
    }
  }
  const target = await openAt(to, gitDir);
  const name = `${TAGS}${id}@${version}`;
  if (await target.refs.has(name)) throw new Error(`${id}@${version} is there already`);
  const lost = (what: string) => new Error(`${id}@${version}: ${what} is missing`);
  const tree = async (treeId: string): Promise<void> => {
    const entries = [];
    for await (const entry of (await from.trees.load(treeId)) ?? []) entries.push(entry);
    for (const entry of entries) {
      if (entry.mode === 0o40000) await tree(entry.id);
      else {
        const content = await from.blobs.load(entry.id);
        if (!content) throw lost(entry.name);
        await target.blobs.store(content);
      }
    }
    await target.trees.store(entries);
  };
  // its history too, which another tool's releases have; a build has none
  const waiting = [commit];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const its = await from.commits.load(next);
    if (!its) throw lost(`the commit ${next}`);
    await tree(its.tree);
    if ((await target.commits.store(its)) !== next)
      throw new Error(`${id}@${version} can't be copied as it is: push it with git`);
    for (const parent of its.parents) if (!(await target.commits.has(parent))) waiting.push(parent);
  }
  const ref = (await from.refs.resolve(name))?.objectId as string;
  const tag = ref === commit ? undefined : await from.tags.load(ref);
  await target.refs.set(name, tag ? await target.tags.store(tag) : commit);
  return { id, version, commit };
}
