// Reading a git repository in a folder, for the server part: what the shelves (./shelf.ts) and the
// builds (./builds.ts) share.

import type { History } from "@statewalker/vcs-core";
import { createGitFilesBackend } from "@statewalker/vcs-store-files";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import type { Release } from "./names.js";

export const TAGS = "refs/tags/";
/** The tag of a release. */
export const tagOf = ({ id, version }: Pick<Release, "id" | "version">) =>
  `${TAGS}${id}@${version}`;
/** The largest `fragment.json` or `index.json` read, in bytes. */
export const TEXT_LIMIT = 4_000_000;
/** The largest file of a release: the server half's limit is 16 MB. */
export const FILE_LIMIT = 32_000_000;
export const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** The name of a git directory that is a root itself, or the one in a storage of its own. */
export const MIRROR = "git";

export async function open(files: FilesApi, gitDir: string): Promise<History> {
  const { history } = await createGitFilesBackend({ files, gitDir });
  await history.initialize();
  return history;
}

/** The file `name` at the root of `commit`; undefined when it has none. */
export async function fileAt(
  history: History,
  commit: string,
  name: string,
  limit: number,
): Promise<Uint8Array | undefined> {
  const tree = (await history.commits.load(commit))?.tree;
  const entry = tree && (await history.trees.getEntry(tree, name));
  const content = entry && (await history.blobs.load(entry.id));
  if (!content) return undefined;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of content) {
    size += part.length;
    if (size > limit) throw new Error(`${name} is larger than ${limit} bytes`);
    parts.push(part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** The git directory of the folder `at` ("" the folder itself), when it is a repository. */
export async function gitDirOf(files: FilesApi, at: string): Promise<string | undefined> {
  for (const dir of [at ? `${at}/.git` : ".git", at])
    if (
      (await files.exists(`/${dir ? `${dir}/` : ""}HEAD`)) &&
      (await files.exists(`/${dir ? `${dir}/` : ""}objects`))
    )
      return dir;
  return undefined;
}

/** A repository opened where it is. One whose git directory is the root itself (a bare one) is
 * seen under a name, which a git directory needs. */
export const openAt = (files: FilesApi, gitDir: string) =>
  gitDir ? open(files, gitDir) : open(underName(files), MIRROR);
export const underName = (files: FilesApi) =>
  new CompositeFilesApi(new MemFilesApi()).mount(`/${MIRROR}`, files);
