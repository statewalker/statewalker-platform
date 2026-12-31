// Visitors with no account (statewalker/statewalker-root#1166): a fragment takes a public address, a
// host name of its own that the host gives, and answers the requests that come there (`Visited`).
// Nothing else of the platform answers at one, and no token of the platform is ever sent there.

import { adapterToken } from "./tokens.js";

/** A name an address may have: a DNS label, no other label's look-alike ("xn--…") and none of the
 * origins that the workbench's own pages use ("ps-…", "sbx-…"). */
export const PUBLIC_NAME = "^(?!ps-|sbx-|.{2}--)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$";
const NAME = new RegExp(PUBLIC_NAME);
export const isPublicName = (name: string): boolean => NAME.test(name);

/** The host's public addresses, for this app runtime. Who uses it checks what its caller may do. */
export interface PublicAddressesApi {
  /** The address that `name` has, `https://<name>.sites.example.org`; undefined on a host that has
   * no public addresses. */
  url(name: string): string | undefined;
  /** Gives `name` to `key` of the fragment `fragment`, whose `Visited` answers there from now on;
   * false when it is taken. */
  take(fragment: string, key: string, name: string): Promise<boolean>;
  /** Nothing answers at `name` any more. It stays this runtime's: nobody else gets it. */
  free(name: string): Promise<void>;
}
export const PublicAddresses = adapterToken<PublicAddressesApi>("runtime/public-addresses");

/** A visitor's request, as data. Its cookies and its `Authorization` are the site's own. */
export interface VisitRequest {
  /** At the public address. */
  url: string;
  method: string;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}
export interface VisitAnswer {
  status: number;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}

/** What a fragment that takes public addresses contributes: the answers there. Asked as the runtime,
 * since a visitor is nobody here; undefined when nothing is at that address (any more). */
export interface VisitedApi {
  visit(name: string, key: string, request: VisitRequest): Promise<VisitAnswer | undefined>;
}
export const Visited = adapterToken<VisitedApi>("runtime/visited");
