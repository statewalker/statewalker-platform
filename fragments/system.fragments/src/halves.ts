// What the two halves agree on. The server part holds webrun-vcs and reads the repositories
// (./shelf.ts); the runtime half decides what a caller may do, and lends it the folder a call is
// about, under a token, for the time of that call.

import type { Proposal } from "./api.js";
import type { Release, Shelf } from "./names.js";

/** A repository, and its folder's files by the token they are lent under; none at a URL. */
export interface Source {
  uri: string;
  files?: string;
}

/** What a call gives, or why it could not: an error loses its words between a host's parts. */
export type Outcome<T> = { value: T } | { failure: string };

export interface RepositoriesApi {
  shelf(source: Source): Promise<Outcome<Shelf>>;
  /** The text of the file `name` of `release`. */
  file(source: Source, release: Release, name: string): Promise<Outcome<string>>;
  /** Copies a release of a folder to the folder lent as `to`, as it is. */
  publish(source: Source, release: Release, to: string): Promise<Outcome<Release>>;
  /** A repository of builds, in the folder lent: see ./builds.ts. */
  store(source: Source, text: string): Promise<Outcome<string>>;
  stored(source: Source, id: string): Promise<Outcome<string | undefined>>;
  commit(
    source: Source,
    files: Record<string, string>,
    manifest: string,
    used: string[],
    by: string,
  ): Promise<Outcome<Release>>;
  release(
    source: Source,
    from: { repository: string; commit: string },
    by: string,
  ): Promise<Outcome<Release>>;
  /** Forgets what was brought from the repository `uri`. */
  forget(uri: string): Promise<void>;
  /** The workspace's own list. Not a setting: an editor may write those. */
  places(): Promise<string[]>;
  /** Adds `uri` to it, or moves it there. */
  addPlace(uri: string, first: boolean): Promise<void>;
  removePlace(uri: string): Promise<void>;
  proposals(): Promise<Proposal[]>;
  propose(proposal: Proposal): Promise<Proposal[]>;
  dismiss(ids: string[]): Promise<Proposal[]>;
}

/** What the server part asks of the runtime half: a method of the files lent under a token. */
export const FILES = "files";
