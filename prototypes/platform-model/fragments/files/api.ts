// The files fragment's public contract: what other fragments (and the page) may import from it.
// Types and tokens only; no implementation (test/architecture.test.ts holds every fragment to it).

import type { FilesApi } from "@statewalker/webrun-files";
import { adapterToken, commandToken } from "../../src/model/tokens.ts";
import type { FilesSpec } from "../../src/storage/files-backends.ts";

export type { FilesSpec };

export const FILES = "org.example.files";

/** A project's storage, as a real FilesApi (each call travels to the files fragment's instance). */
export interface ProjectFiles {
  readonly files: FilesApi;
  readonly spec: FilesSpec;
  /** The project's files as resource URIs (the first 500; dot paths skipped). */
  list(): Promise<string[]>;
}

/** One resource's content, read and written through its project's FilesApi. */
export interface FileContent {
  readonly files: FilesApi;
  /** The resource's path in `files` ("/docs/a.md"). */
  readonly path: string;
  text(): Promise<string | undefined>;
  bytes(): Promise<Uint8Array | undefined>;
  /** For JSON transports (the page's API): the bytes as base64. */
  base64(): Promise<string | undefined>;
  /** Writes, then marks the resource changed: every view derived from it recomputes. */
  write(content: string | Uint8Array): Promise<void>;
  /** For JSON transports (the page's uploads): writes bytes given as base64. */
  writeBase64(content: string): Promise<void>;
  remove(): Promise<boolean>;
  exists(): Promise<boolean>;
}

export const ProjectFiles = adapterToken<ProjectFiles>("files/project");
export const FileContent = adapterToken<FileContent>("files/content");

export const SaveFile = commandToken<{ uri: string; text: string }, string>("files/save");
