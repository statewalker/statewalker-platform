// The files fragment's public contract: what other fragments (and the page) may import from it.
// Types and tokens only; no implementation (test/architecture.test.ts holds every fragment to it).

import type { FilesApi } from "@statewalker/webrun-files";
import type { JsonSchema } from "../../src/model/json-schema.ts";
import { adapterToken, commandToken } from "../../src/model/tokens.ts";
import type { FilesSpec } from "../../src/storage/files-backends.ts";

export type { FilesSpec };

export const FILES = "org.example.files";

/** The page component of a text editor (client.ts, on CodeMirror): `text` is bound to the view
 * object's draft field, `uri` names the file (its language). Mod-S runs the object's `save`. */
export const CODE_EDITOR = "CodeEditor";

export interface CodeEditorProps {
  text: string;
  uri: string;
}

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
  /** Writes, then marks the resource changed: every view derived from it recomputes. */
  write(content: string | Uint8Array): Promise<void>;
  remove(): Promise<boolean>;
  exists(): Promise<boolean>;
}

export const ProjectFiles = adapterToken<ProjectFiles>("files/project");
export const FileContent = adapterToken<FileContent>("files/content");

export const SaveFile = commandToken<{ uri: string; text: string }, string>("files/save");

// ---- the files commands (apps/files' `read`, `write`, `stat`, `list`, `mime-type`): a resource
// by URI, `resource://<project>/<path>`; a project's root is `resource://<project>`.

/** What is at a URI: a file, a folder, or nothing. */
export interface Entry {
  uri: string;
  name: string;
  kind: "file" | "directory";
  size?: number;
  mtime?: number;
  mimeType?: string;
}

/** A resource's URI, as a tool's argument. */
const uri = { type: "string", description: "A resource URI: resource://<project>/<path>" } as const;
const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

export const ReadFile = commandToken<
  { uri: string; encoding?: "text" | "base64" },
  { text?: string; base64?: string; mimeType: string; size: number; mtime?: number }
>("files/read", {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri, encoding: { type: "string", enum: ["text", "base64"] } }, ["uri"]),
});
/** Writes a file (creating its folders): `text`, or bytes as `base64`. */
export const WriteFile = commandToken<
  { uri: string; text?: string; base64?: string },
  { uri: string; size: number }
>("files/write", {
  expose: ["agent", "mcp"],
  input: object({ uri, text: { type: "string" }, base64: { type: "string" } }, ["uri"]),
});
export const StatFile = commandToken<
  { uri: string },
  (Entry & { exists: true }) | { uri: string; exists: false }
>("files/stat", { access: "read", expose: ["agent", "mcp"], input: object({ uri }, ["uri"]) });
/** A folder's entries; with no `uri`, the projects (each a root folder). */
export const ListFiles = commandToken<{ uri?: string }, { entries: Entry[] }>("files/list", {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }),
});
export const MimeType = commandToken<{ uri: string }, { mimeType: string }>("files/mime-type", {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }, ["uri"]),
});
