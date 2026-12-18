// PROTOTYPE: what a host can run. Applications and features are plain data (templates); fragments
// are modules bundled with the Worker, one version each. In the real platform the catalog is
// versioned archives (kernel-legacy.core archives.ts, resolver.ts).
//
// A host may carry several versions of an application (`releases`): an app runtime keeps the
// version it was created from until its owner accepts a newer one (statewalker-root#741).

import type { AnyFragment } from "./fragment.js";

/** A view an application opens when its page starts (statewalker-platform#340): the command that
 * shows it, its arguments, and the dock area it goes to (else the one its client half declares,
 * else `main`). */
export interface LayoutView {
  command: string;
  args?: Record<string, unknown>;
  zone?: "main" | "side" | "aside";
}

export interface Application {
  id: string;
  version: string;
  title?: string;
  /** The fragments the application includes itself. */
  fragments: string[];
  /** The features it includes: each brings its fragments and features (`Feature.includes`). */
  features?: string[];
  branding?: Record<string, string>;
  /** Application-level setting defaults, "<fragment-id>/<key>" -> value. */
  settings?: Record<string, unknown>;
  /** Its initial layout: the views its page opens when it starts, in this order. A view whose
   * fragment the runtime does not run (removed, or excluded by an overlay) is skipped. */
  layout?: LayoutView[];
}

/** A named set of fragments and features, added or excluded in one step. */
export interface Feature {
  id: string;
  version: string;
  title?: string;
  /** Fragment and feature ids. */
  includes: string[];
  /** Setting defaults, "<fragment-id>/<key>" -> value, below the application's. */
  settings?: Record<string, unknown>;
}

export interface Catalog {
  /** The newest version of each application. */
  applications: Map<string, Application>;
  /** Every version of each application, by "<id>@<version>". */
  releases: Map<string, Application>;
  features: Map<string, Feature>;
  fragments: Map<string, AnyFragment>;
}

/** Compares two dotted versions ("1.10.0" > "1.9.2"); a pre-release tag is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (v.split("-")[0] ?? "").split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export const newCatalog = (
  applications: Application[],
  fragments: AnyFragment[],
  features: Feature[] = [],
): Catalog => {
  const newest = new Map<string, Application>();
  for (const a of applications) {
    const current = newest.get(a.id);
    if (!current || compareVersions(a.version, current.version) > 0) newest.set(a.id, a);
  }
  return {
    applications: newest,
    releases: new Map(applications.map((a) => [`${a.id}@${a.version}`, a])),
    features: new Map(features.map((f) => [f.id, f])),
    fragments: new Map(fragments.map((f) => [f.id, f])),
  };
};

/** The application an app runtime refers to: its own version while the host has it, else the
 * newest (a host that dropped a version cannot run it). Undefined when the host has none. */
export const applicationOf = (
  catalog: Catalog,
  ref: { id: string; version?: string },
): Application | undefined =>
  (ref.version && catalog.releases.get(`${ref.id}@${ref.version}`)) ||
  catalog.applications.get(ref.id);
