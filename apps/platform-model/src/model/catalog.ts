// PROTOTYPE: what a host can run. Applications are plain data (templates); fragments are modules
// bundled with the Worker, one version each. In the real platform the catalog is versioned
// archives (kernel-legacy.core archives.ts, resolver.ts).

import type { AnyFragment } from "./fragment.ts";

export interface Application {
  id: string;
  version: string;
  title?: string;
  fragments: string[];
  branding?: Record<string, string>;
  /** Application-level setting defaults, "<fragment-id>/<key>" -> value. */
  settings?: Record<string, unknown>;
}

export interface Catalog {
  applications: Map<string, Application>;
  fragments: Map<string, AnyFragment>;
}

export const newCatalog = (applications: Application[], fragments: AnyFragment[]): Catalog => ({
  applications: new Map(applications.map((a) => [a.id, a])),
  fragments: new Map(fragments.map((f) => [f.id, f])),
});
