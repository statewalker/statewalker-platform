// What a repository of fragments holds, in the server part, which has webrun-vcs
// (statewalker/statewalker-root#966; ADR fragment-archives-in-git-repositories). A release is a
// commit tagged `<fragment id>@<version>`, whose tree has `fragment.json` and the files it lists.
//
// A repository is one of two things:
//   a git repository at a URL   its tags are listed there, and a release is fetched, alone, into a
//                               bare repository of the instance's own storage; one with no release
//                               but an `index.json` is an index, which names the repositories of
//                               fragments
//   a folder of a storage       itself a git repository, or a folder of them and of git bundles
//                               (`*.bundle`). The repositories are read where they are; a bundle is
//                               brought to the instance's own storage, a part at a time.

import { Git, readBundleStream, TagOption } from "@statewalker/vcs-commands";
import { type History, SMALL_HOST_MEMORY_PROFILE } from "@statewalker/vcs-core";
import { openGitLinkedWorktrees } from "@statewalker/vcs-store-files";
import { createDefaultTransports, createRepositoryFacade } from "@statewalker/vcs-transport";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { newestBuild } from "./builds.js";
import {
  decode,
  FILE_LIMIT,
  fileAt,
  gitDirOf,
  MIRROR,
  open,
  openAt,
  TAGS,
  TEXT_LIMIT,
  tagOf,
} from "./git.js";
import {
  type IndexedFragment,
  isRemote,
  type Release,
  releaseOf,
  type Shelf,
  sha256,
} from "./names.js";

const INDEX = "index.json";
/** The most entries of a folder looked at. */
const ENTRIES = 1_000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function releasesIn(history: History, at?: string): Promise<Release[]> {
  const out: Release[] = [];
  for await (const { name } of history.refs.list(TAGS)) {
    const release = releaseOf(name.slice(TAGS.length));
    if (!release) continue;
    const id = (await history.refs.resolve(name))?.objectId;
    const commit = id && ((await history.tags.getTarget(id, true)) ?? id);
    if (commit) out.push({ ...release, commit, ...(at === undefined ? {} : { at }) });
  }
  return out;
}

/** `index.json` read; what is not a fragment's entry is left out. */
function indexOf(text: string): IndexedFragment[] {
  const { fragments } = (JSON.parse(text) ?? {}) as { fragments?: unknown };
  if (!Array.isArray(fragments)) return [];
  const words = (value: unknown) =>
    typeof value === "string" && value ? value.slice(0, 2_000) : undefined;
  return fragments.flatMap((f): IndexedFragment[] => {
    const { id, repository } = (f ?? {}) as Record<string, unknown>;
    if (!words(id) || !words(repository) || !isRemote(String(repository))) return [];
    const [title, description, publisher] = ["title", "description", "publisher"].map((k) =>
      words((f as Record<string, unknown>)[k]),
    );
    return [
      {
        id: String(id),
        repository: String(repository),
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(publisher ? { publisher } : {}),
      },
    ];
  });
}

/** The name of a folder of the storage, after `text`. */
const digits = async (text: string) => (await sha256(text)).slice(0, 32);

/** The bare repository, in `storage`, of what was brought from `from` (a URL, a bundle). */
async function mirror(storage: FilesApi, ...from: string[]) {
  const folder = (await Promise.all(from.map(digits))).join("/");
  const files = new CompositeFilesApi(storage, `/${folder}`);
  if (!(await files.exists(`/${MIRROR}/HEAD`))) {
    const init = Git.init().setFilesApi(files).setGitDir(MIRROR).setBare(true);
    (await init.setInitialBranch("main").call()).git.close();
  }
  return { files, history: await open(files, MIRROR) };
}

/** Forgets what was brought from the repository `uri`. */
export async function forget(storage: FilesApi, uri: string): Promise<void> {
  await storage.remove(`/${await digits(uri)}`);
}

// ---- at a URL -----------------------------------------------------------------------------------

async function withGit<T>(
  storage: FilesApi,
  url: string,
  use: (git: Git, history: History) => Promise<T>,
): Promise<T> {
  const { files, history } = await mirror(storage, url);
  const worktrees = await openGitLinkedWorktrees({
    files,
    gitDir: MIRROR,
    history,
    currentWorkTree: "/",
  });
  const git = Git.fromWorkingCopy(await worktrees.openCurrent(), {
    transports: createDefaultTransports(),
  });
  try {
    return await use(git, history);
  } finally {
    git.close();
  }
}

/** One commit of the repository at `url`, without its history. */
const fetchOne = (git: Git, url: string, from: string, to: string) =>
  git
    .fetch()
    .setRemote(url)
    .setRefSpecs(`+${from}:${to}`)
    .setTagOpt(TagOption.NO_TAGS)
    .setWriteFetchHead(false)
    .setDepth(1)
    .call();

const HEAD = "refs/brought/HEAD";

/** What the repository at `url` holds: its tags are listed there, and no release is fetched. */
export const remoteShelf = (storage: FilesApi, url: string): Promise<Shelf> =>
  withGit(storage, url, async (git, history) => {
    const { refs } = await git.lsRemote().setRemote(url).setTags(true).call();
    const releases = refs.flatMap((r): Release[] => {
      const release = r.name.startsWith(TAGS) ? releaseOf(r.name.slice(TAGS.length)) : undefined;
      return release ? [{ ...release, commit: r.peeledObjectId ?? r.objectId }] : [];
    });
    if (releases.length) return { releases, builds: [], problems: [] };
    await fetchOne(git, url, "HEAD", HEAD);
    const head = (await history.refs.resolve(HEAD))?.objectId;
    const index = head && (await fileAt(history, head, INDEX, TEXT_LIMIT));
    return {
      releases,
      builds: [],
      problems: [],
      ...(index ? { index: indexOf(decode(index)) } : {}),
    };
  });

const remoteFile = (storage: FilesApi, url: string, release: Release, name: string) =>
  withGit(storage, url, async (git, history) => {
    if (!(await history.commits.has(release.commit))) {
      const tag = tagOf(release);
      await fetchOne(git, url, tag, tag);
    }
    return fileAt(history, release.commit, name, FILE_LIMIT);
  });

// ---- in a folder --------------------------------------------------------------------------------

/** The bundle at `at` brought to `storage`, unless it is there already as it is now. */
async function bundleHistory(storage: FilesApi, uri: string, files: FilesApi, at: string) {
  const stats = await files.stats(`/${at}`);
  const now = stats?.kind === "file" ? `${stats.size} ${stats.lastModified}` : "";
  let { files: kept, history } = await mirror(storage, uri, at);
  const had = (await kept.exists("/of")) ? decode(await readFile(kept, "/of")) : "";
  if (had === now) return history;
  if (had) {
    await storage.remove(`/${await digits(uri)}/${await digits(at)}`);
    ({ files: kept, history } = await mirror(storage, uri, at));
  }
  const opened = await readBundleStream(files.read(`/${at}`));
  if (!opened.ok) throw new Error("It is not a git bundle");
  const { header, pack, close } = opened.bundle;
  try {
    if (header.prerequisites.length)
      throw new Error("The bundle lacks the history it was made on: make it with all of it");
    if (header.objectFormat.name !== "sha1" || header.filter !== undefined)
      throw new Error("A bundle with SHA-256 names, or without some of its files, is not read");
    const facade = createRepositoryFacade({ history, memory: SMALL_HOST_MEMORY_PROFILE });
    await facade.importPack(pack, { keepPack: true });
    for (const { name, id } of header.references)
      if (name.startsWith(TAGS) && releaseOf(name.slice(TAGS.length)))
        await history.refs.set(name, id);
  } finally {
    await close();
  }
  await kept.write("/of", [new TextEncoder().encode(now)]);
  return history;
}

const isBundle = (at: string) => at.endsWith(".bundle");

export async function folderHistory(storage: FilesApi, uri: string, files: FilesApi, at: string) {
  if (isBundle(at)) return bundleHistory(storage, uri, files, at);
  const gitDir = await gitDirOf(files, at);
  if (gitDir === undefined) throw new Error("It is not a git repository");
  return openAt(files, gitDir);
}

/** What the folder `uri` holds, `files` its files: its own repository's releases, or those of the
 * repositories and bundles in it. */
export async function folderShelf(storage: FilesApi, uri: string, files: FilesApi): Promise<Shelf> {
  const shelf: Shelf = { releases: [], builds: [], problems: [] };
  const places: string[] = [];
  if ((await gitDirOf(files, "")) !== undefined) places.push("");
  else {
    let seen = 0;
    for await (const { name, kind } of files.list("/")) {
      if (++seen > ENTRIES) {
        shelf.problems.push({ at: "", message: `Only its first ${ENTRIES} entries are read` });
        break;
      }
      if (kind === "file" ? isBundle(name) : (await gitDirOf(files, name)) !== undefined)
        places.push(name);
    }
  }
  const known = new Set<string>();
  for (const at of places.sort())
    try {
      const history = await folderHistory(storage, uri, files, at);
      const build = await newestBuild(history);
      if (build) shelf.builds.push({ ...build, at });
      for (const release of await releasesIn(history, at)) {
        // the same release twice (a repository, and a bundle of it) is the first
        const tag = tagOf(release);
        if (!known.has(tag)) shelf.releases.push(release);
        known.add(tag);
      }
    } catch (e) {
      shelf.problems.push({ at, message: messageOf(e) });
    }
  return shelf;
}

// ---- a release ----------------------------------------------------------------------------------

/** The file `name` of `release` of the repository `uri`, whose files are `files` when it is a
 * folder. */
export async function releaseFile(
  storage: FilesApi,
  uri: string,
  files: FilesApi | undefined,
  release: Release,
  name: string,
): Promise<string> {
  const bytes = files
    ? await fileAt(
        await folderHistory(storage, uri, files, release.at ?? ""),
        release.commit,
        name,
        FILE_LIMIT,
      )
    : await remoteFile(storage, uri, release, name);
  if (!bytes) throw new Error(`${tagOf(release)} has no ${name} in ${uri}`);
  return decode(bytes);
}
