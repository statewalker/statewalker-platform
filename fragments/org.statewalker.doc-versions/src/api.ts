// The versioned documents fragment's public contract (statewalker/statewalker-root#863, the
// projects ADR's decision 15, last step): a document taken apart into its parts (a .docx or .odt
// into the files of its ZIP archive), each version a commit of those parts in a hidden repository
// of the fragment's instance, never the project's `.git`. Versions are listed, compared part by
// part and reconstructed. Every command names its document by URI; what it reads or writes is the
// caller's to reach there.

import { adapterToken } from "@statewalker/core.kernel";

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
