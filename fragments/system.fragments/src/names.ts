// How a repository, its releases and its index are named: what both halves read, without
// webrun-vcs, which only the server part has.

import { isVersion } from "@statewalker/core.sdk/archive";

/** A release as its tag names it. */
export interface Release {
  id: string;
  version: string;
  commit: string;
  /** Where in the folder it is (a repository's folder, a bundle); absent at a URL. */
  at?: string;
}

/** A fragment an index names. */
export interface IndexedFragment {
  id: string;
  repository: string;
  title?: string;
  description?: string;
  publisher?: string;
}

export interface Shelf {
  releases: Release[];
  /** The newest development build of each repository of builds. */
  builds: Release[];
  /** What an index names; absent for a repository that is none. */
  index?: IndexedFragment[];
  /** What in it could not be read, and why. */
  problems: { at: string; message: string }[];
}

/** Whether `uri` is a git repository's address, and not a folder's. */
export const isRemote = (uri: string) => /^https?:\/\//.test(uri);

export const MANIFEST = "fragment.json";

/** A tag that names a release; undefined for another. */
export function releaseOf(tag: string): { id: string; version: string } | undefined {
  const at = tag.lastIndexOf("@");
  const [id, version] = [tag.slice(0, at), tag.slice(at + 1)];
  return at > 0 && /^[a-z0-9][a-z0-9.-]*$/.test(id) && isVersion(version) && !/^v/.test(version)
    ? { id, version }
    : undefined;
}

/** The SHA-256 of `text`, in hex. */
export async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
