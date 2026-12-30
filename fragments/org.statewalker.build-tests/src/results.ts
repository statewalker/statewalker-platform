// What each test file said last, kept in the fragment's own instance beside its engines' state:
// one file per project and test file.

import { readText, writeBytes } from "@statewalker/fragment.build/builder";
import type { FilesApi } from "@statewalker/webrun-files";
import type { FileResult } from "./api.js";

const folderOf = (project: string) => `/results/${encodeURIComponent(project)}`;
const fileOf = (project: string, path: string) =>
  `${folderOf(project)}/${encodeURIComponent(path)}.json`;

export const keep = (storage: FilesApi, project: string, result: FileResult) =>
  writeBytes(storage, fileOf(project, result.path), JSON.stringify(result));

export async function forget(storage: FilesApi, project: string, path: string): Promise<void> {
  await storage.remove(fileOf(project, path));
}

/** The results of `project`, by path. */
export async function kept(storage: FilesApi, project: string): Promise<FileResult[]> {
  const folder = folderOf(project);
  if (!(await storage.exists(folder))) return [];
  const out: FileResult[] = [];
  for await (const { kind, path } of storage.list(folder)) {
    const json = kind === "file" ? await readText(storage, path) : undefined;
    if (json) out.push(JSON.parse(json) as FileResult);
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
