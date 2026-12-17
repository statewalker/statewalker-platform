// How a wiki indexes itself (wiki.core's scan, without its LLM stages): its files are read through
// its project's FilesApi (the files fragment's `ProjectFiles`) as the runtime, so the index is the
// same whoever used it last; what each caller may read is decided at search (`access.check`). A
// file whose mtime and size are unchanged is not read again, one whose text hashes the same is not
// split again, and a file gone leaves the index. Each wiki is a top-level folder of a project.

import type { Workspace } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { type FilesApi, readText } from "@statewalker/webrun-files";
import type { IndexReport } from "./api.js";
import { hashOf, indexable, sectionsOf } from "./index-core.js";
import type { Link } from "./server.js";

/** The largest file indexed, and the most files a wiki indexes. */
const MAX_SIZE = 2 * 1024 * 1024;
const MAX_FILES = 2000;

export interface WikiRef {
  /** `<project>/<folder>`. */
  id: string;
  uri: string;
  title: string;
  files: FilesApi;
  /** Its folder in its project's FilesApi: "/<folder>". */
  folder: string;
}

const isDot = (name: string) => name.startsWith(".");

/** The wikis: every top-level folder of every project, but dot folders. */
export async function wikisOf(workspace: Workspace): Promise<WikiRef[]> {
  const found: WikiRef[] = [];
  for (const project of workspace.projects()) {
    const files = project.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = project.root.replace(/\/+$/, "");
    for await (const e of files.list("/"))
      if (e.kind === "directory" && !isDot(e.name))
        found.push({
          id: `${root.replace(/^resource:\/\//, "")}/${e.name}`,
          uri: `${root}/${e.name}`,
          title: e.name,
          files,
          folder: `/${e.name}`,
        });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** The wikis `wiki` names (all when absent); an unknown one is refused. */
export async function pick(workspace: Workspace, wiki?: string): Promise<WikiRef[]> {
  const all = await wikisOf(workspace);
  if (!wiki) return all;
  const id = wiki.replace(/^resource:\/\//, "").replace(/\/$/, "");
  const found = all.filter((w) => w.id === id);
  if (!found.length) throw new Error(`No wiki "${wiki}"`);
  return found;
}

interface WikiFile {
  /** In the wiki: "faq/sky.txt". */
  path: string;
  mtime: number;
  size: number;
}

/** A wiki's indexable files, recursively, dot folders skipped. */
async function filesOf(wiki: WikiRef): Promise<WikiFile[]> {
  const found: WikiFile[] = [];
  const prefix = `${wiki.folder}/`;
  for await (const e of wiki.files.list(wiki.folder, { recursive: true })) {
    if (e.kind !== "file" || found.length >= MAX_FILES) continue;
    const full = e.path.startsWith("/") ? e.path : `/${e.path}`;
    if (!full.startsWith(prefix)) continue;
    const path = full.slice(prefix.length);
    if (indexable(path) && e.size <= MAX_SIZE)
      found.push({ path, mtime: e.lastModified, size: e.size });
  }
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/** Brings one wiki's index up to date with its files. */
export async function refresh(f: Link, wiki: WikiRef, force = false): Promise<IndexReport> {
  // the runtime's own work: the index is not the caller's
  const server = f.server;
  const [files, stored] = await Promise.all([filesOf(wiki), server.docs(wiki.id)]);
  const known = new Map(stored.map((d) => [d.path, d]));
  const report: IndexReport = {
    id: wiki.id,
    documents: files.length,
    added: 0,
    updated: 0,
    removed: 0,
  };
  for (const file of files) {
    const before = known.get(file.path);
    known.delete(file.path);
    if (!force && before && before.mtime === file.mtime && before.size === file.size) continue;
    const text = await readText(wiki.files, `${wiki.folder}/${file.path}`);
    const hash = hashOf(text);
    if (!force && before?.hash === hash) {
      // touched, not changed: its new mtime only
      await server.touch(wiki.id, file.path, file.mtime, file.size);
      continue;
    }
    await server.put(wiki.id, {
      path: file.path,
      hash,
      mtime: file.mtime,
      size: file.size,
      sections: sectionsOf(file.path, text),
    });
    if (before) report.updated++;
    else report.added++;
  }
  const gone = [...known.keys()];
  if (gone.length) await server.remove(wiki.id, gone);
  report.removed = gone.length;
  await server.scanned(wiki.id, Date.now());
  return report;
}
