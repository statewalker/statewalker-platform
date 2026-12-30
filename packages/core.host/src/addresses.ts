// The host's PUBLIC ADDRESSES (statewalker/statewalker-root#1166): a host name of its own for each
// thing that a fragment opens to visitors who have no account here, `<name>.sites.example.org`. The
// host's `PUBLIC_ORIGIN` says which (`https://{name}.sites.example.org`); one Durable Object per host
// (`ADDRESSES`, named "host") keeps whose each name is. A name stays its app runtime's for as long as
// that runtime lives, so an address somebody was given never shows another's pages.
//
// The edge answers nothing of the platform on these host names (edge/visits.ts): each request goes to
// the app runtime the name belongs to, whose fragment answers it.

import { isPublicName } from "@statewalker/core.sdk";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { sqlKv } from "./kv.js";

export type { VisitAnswer, VisitRequest } from "@statewalker/core.sdk";

/** The one object per host: `env.ADDRESSES.getByName(ADDRESSES_OBJECT)`. */
export const ADDRESSES_OBJECT = "host";

/** How many names an app runtime has at most. */
export const MAX_ADDRESSES = 100;

/** What answers at an address: `key` of `fragment` in `runtime`. */
export interface AddressTarget {
  runtime: string;
  fragment: string;
  key: string;
}
/** With no `key`, the name is kept for the runtime and nothing answers there. */
type Kept = Pick<AddressTarget, "runtime" | "fragment"> & { key?: string };

const template = (origin: string) => {
  const at = new URL(origin.replace("{name}", "name-of-site"));
  if (!/^https?:$/.test(at.protocol) || !at.hostname.startsWith("name-of-site."))
    throw new Error(`PUBLIC_ORIGIN "${origin}" is not such as https://{name}.sites.example.org`);
  return at;
};

/** The address `name` has where the host's `PUBLIC_ORIGIN` is `origin`. */
export function publicOrigin(origin: string, name: string): string {
  const at = template(origin);
  at.hostname = at.hostname.replace("name-of-site", name);
  return at.origin;
}

/** The name that a request to `hostname` is for: undefined for a host name that is no public
 * address, "" for one that can be nobody's. `own`: the workbench's own host, never an address. */
export function publicNameAt(
  origin: string | undefined,
  hostname: string,
  own?: string,
): string | undefined {
  if (!origin) return undefined;
  const asked = hostname.toLowerCase().replace(/\.$/, "");
  if (own && asked === own.replace(/:\d+$/, "").toLowerCase()) return undefined;
  const suffix = template(origin).hostname.slice("name-of-site".length);
  if (!asked.endsWith(suffix)) return undefined;
  const name = asked.slice(0, -suffix.length);
  return isPublicName(name) ? name : "";
}

export class AddressesCell {
  #storage;
  constructor(storage: DoSqlStorage) {
    this.#storage = sqlKv(storage.sql);
  }

  /** What answers at `name`. */
  target(name: string): AddressTarget | undefined {
    const its = this.#storage.get<Kept>(`name/${name}`);
    return its?.key === undefined ? undefined : (its as AddressTarget);
  }

  /** Gives `name` to `key` of a runtime's fragment; false when it is somebody else's. */
  take(
    runtime: string,
    { fragment, key, name }: Omit<AddressTarget, "runtime"> & { name: string },
  ) {
    if (!isPublicName(name)) return false;
    const its = this.#storage.get<Kept>(`name/${name}`);
    if (its && its.runtime !== runtime) return false;
    if (its?.key !== undefined && (its.key !== key || its.fragment !== fragment)) return false;
    if (!its && this.#storage.list(`of/${runtime}/`).length >= MAX_ADDRESSES)
      throw new Error(`An application has at most ${MAX_ADDRESSES} public addresses`);
    this.#storage.put(`name/${name}`, { runtime, fragment, key } satisfies Kept);
    this.#storage.put(`of/${runtime}/${name}`, true);
    return true;
  }

  /** Nothing answers at a runtime's `name` any more; the name stays that runtime's. */
  free(runtime: string, name: string): void {
    const its = this.#storage.get<Kept>(`name/${name}`);
    if (its?.runtime === runtime)
      this.#storage.put(`name/${name}`, { runtime, fragment: its.fragment } satisfies Kept);
  }

  /** The runtime is gone for good, and its names with it. */
  leave(runtime: string): void {
    const prefix = `of/${runtime}/`;
    for (const [at] of this.#storage.list(prefix)) {
      this.#storage.delete(`name/${at.slice(prefix.length)}`);
      this.#storage.delete(at);
    }
  }
}
