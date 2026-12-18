// The versioned documents fragment's public contract (statewalker/statewalker-root#863, the
// projects ADR's decision 15, last step): a document taken apart into its parts (a .docx or .odt
// into the files of its ZIP archive), each version a commit of those parts in a hidden repository
// of the fragment's instance, never the project's `.git`. Versions are listed, compared part by
// part and reconstructed. Every command names its document by URI; what it reads or writes is the
// caller's to reach there.

import { adapterToken, commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.doc-versions";

// ---- formats: how a document is taken apart and put back together. A fragment adds one by
// providing `DocumentFormat` at the resource level for its MIME types or extensions; the
// resource's provider of the highest priority takes it.

/** A document's parts, by their path in it ("word/document.xml"). */
export type Parts = Record<string, Uint8Array>;

export interface DocumentFormatApi {
  /** The format's id ("ooxml", "odf"). */
  id: string;
  title: string;
  /** The document's parts; throws when the bytes are not a document of this format. */
  decompose(bytes: Uint8Array): Promise<Parts>;
  /** The document the parts make, as the format's readers expect it. */
  reconstruct(parts: Parts): Promise<Uint8Array>;
}
export const DocumentFormat = adapterToken<DocumentFormatApi>(`${ID}/format`);

// ---- versions

/** A version of a document: a commit of its parts in the hidden repository. */
export interface Version {
  id: string;
  /** 1 for the first version. */
  number: number;
  message: string;
  /** Who saved it: a member's name, or `auto` for a version the change stream took. */
  author: string;
  /** When (ms). */
  at: number;
}

/** A part of a version (or of the document as it is now): its path, size and blob id. */
export interface PartInfo {
  path: string;
  size: number;
  id: string;
}

/** How a part differs between two versions. */
export interface PartChange {
  path: string;
  change: "added" | "removed" | "modified";
  /** Its size in the older version (absent when added). */
  before?: number;
  /** Its size in the newer one (absent when removed). */
  after?: number;
}

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const uri: JsonSchema = {
  type: "string",
  description: "The document's URI (resource://<project>/<path>.docx)",
};
const version: JsonSchema = { type: "string", description: "A version's id" };
const tools = { expose: ["agent", "mcp"] as const };

/** Records the document as it is now as a new version; `taken` false when its parts are the
 * newest version's already (its id). */
export const SaveVersion = commandToken<
  { uri: string; message?: string },
  { id: string; taken: boolean; number: number }
>(`${ID}/save`, {
  ...tools,
  input: object({ uri, message: { type: "string", description: "What changed" } }, ["uri"]),
});
/** The document's versions, the newest first; `changed`: the file differs from the newest. */
export const ListVersions = commandToken<
  { uri: string; max?: number },
  { versions: Version[]; changed: boolean }
>(`${ID}/versions`, {
  access: "read",
  ...tools,
  input: object({ uri, max: { type: "number" } }, ["uri"]),
});
/** A version's parts (the file as it is now without `id`). */
export const ListParts = commandToken<{ uri: string; id?: string }, { parts: PartInfo[] }>(
  `${ID}/parts`,
  { access: "read", ...tools, input: object({ uri, id: version }, ["uri"]) },
);
/** How two versions differ part by part (`to` absent: the file as it is now); `path` adds that
 * part's change as unified diff text (an XML part a tag per line). */
export const CompareVersions = commandToken<
  { uri: string; from: string; to?: string; path?: string },
  { changes: PartChange[]; diff?: string }
>(`${ID}/compare`, {
  access: "read",
  ...tools,
  input: object(
    {
      uri,
      from: version,
      to: version,
      path: { type: "string", description: "A part's path (word/document.xml)" },
    },
    ["uri", "from"],
  ),
});
/** Rebuilds a version as a document at `to` (beside the document by default); a file there is
 * not overwritten. */
export const ReconstructVersion = commandToken<
  { uri: string; id: string; to?: string },
  { uri: string }
>(`${ID}/reconstruct`, {
  ...tools,
  input: object(
    { uri, id: version, to: { type: "string", description: "Where to write it (a URI)" } },
    ["uri", "id"],
  ),
});
/** A version rebuilt as a document: its name and bytes (base64), which a page saves. */
export const DownloadVersion = commandToken<
  { uri: string; id: string },
  { name: string; base64: string }
>(`${ID}/download`, {
  access: "read",
  input: object({ uri, id: version }, ["uri", "id"]),
});
/** Puts the document back as a version holds it; `before` is the version saved of the state it
 * replaced (restore it to undo). */
export const RestoreVersion = commandToken<
  { uri: string; id: string },
  { before: string; id: string }
>(`${ID}/restore`, {
  ...tools,
  input: object({ uri, id: version }, ["uri", "id"]),
});

// ---- the versions view: a member's (`params.user`), per document (`params.uri`); its data is
// filled as that member (their path rules), by the Show command and by each of its actions.

/** The versions view's component (the client half's). */
export const VERSIONS_PANEL = "DocVersionsPanel";
export const VERSIONS_TYPE = `${ID}/versions`;
export const VERSIONS_VIEW_PREFIX = "doc-versions-";
/** A member's versions view of a document. */
export const versionsView = (user: string, uri: string) =>
  `${VERSIONS_VIEW_PREFIX}${user ? `${encodeURIComponent(user)}-` : ""}${encodeURIComponent(uri)}`;

/** Opens the caller's versions view of a document (the selected file by default). */
export const ShowVersions = commandToken<{ uri?: string }, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
  input: object({ uri }),
});
