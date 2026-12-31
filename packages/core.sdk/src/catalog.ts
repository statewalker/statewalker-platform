// PROTOTYPE: what a host can run. Applications and features are plain data (templates); fragments
// are modules bundled with the Worker, one version each. In the real platform the catalog is
// versioned archives (kernel-legacy.core archives.ts, resolver.ts).
//
// A host may carry several versions of an application (`releases`): an app runtime keeps the
// version it was created from until its owner accepts a newer one (statewalker-root#741).

import type { AnyFragment } from "./fragment.js";
import type { Bundle } from "./registry.js";
import type { ViewPlace } from "./views.js";

/** A view an application opens when its page starts (statewalker-platform#340): the command that
 * shows it, its arguments, and the dock area it goes to (else where its view type or its client half
 * says, else `main`). What it opens at the end or below starts folded away: the page's icon bar shows
 * it. */
export interface LayoutView {
  command: string;
  args?: Record<string, unknown>;
  zone?: "main" | "side" | "aside" | "below";
  /** Where it opens, as a view type says it (`ViewType.place`), in place of `zone`: beside another
   * view, floating, with a size. The first wish that can be met, then the type's own. A tab beside
   * a view that opens with it opens behind that one. */
  place?: ViewPlace | readonly ViewPlace[];
}

/**
 * An application's brand (statewalker-root ADR rtl-and-white-labelling, decision 5): the
 * application's own, never a fragment's. Its page applies it from `describe()`: the title in the
 * header and the tab, the logo (else the accent) beside it, the favicon, the tokens as CSS
 * variables on `:root` (light) and `.dark`, and the fonts. A file it names (`logo`, `favicon`,
 * `fonts.stylesheets`) is a URL relative to the page's build, where the application's
 * `web/assets/` is copied (`assets/logo.svg`), or an absolute or `data:` URL.
 */
export interface Branding {
  /** The application's name, in the header and the tab's title. */
  title: string;
  /** Its colour (any CSS colour): the mark before the title when there is no logo, and
   * `--sw-brand-accent` on the page. */
  accent: string;
  /** Its logo, before the title: one file, or one per theme. */
  logo?: string | { light: string; dark: string };
  /** The tab's icon. */
  favicon?: string;
  /** shadcn/ui tokens by name, without the dashes (`primary`, `sidebar`, `radius`), each a CSS
   * value: `light` in the light theme, `dark` in the dark one, each winning over the page's own in
   * its theme. A token given for one theme only keeps the page's own value in the other. */
  tokens?: { light: BrandTokens; dark: BrandTokens };
  fonts?: BrandFonts;
  /** Whether the header shows the runtime's id (default true): a branded application may hide it
   * (statewalker/statewalker-root#917). */
  runtimeBadge?: boolean;
}

/** shadcn/ui token name (`primary`, `sidebar-foreground`) -> CSS value (`oklch(0.5 0.1 180)`). */
export type BrandTokens = Record<string, string>;

/** A brand's fonts: the families as CSS `font-family` lists (`--font-sans`, `--font-mono`), and
 * the stylesheets that load them (their `@font-face` rules), relative to the page's build. */
export interface BrandFonts {
  sans?: string;
  mono?: string;
  stylesheets?: string[];
}

export interface Application {
  id: string;
  version: string;
  title?: string;
  /** The fragments the application includes itself. */
  fragments: string[];
  /** The features it includes: each brings its fragments and features (`Feature.includes`). */
  features?: string[];
  /** Its brand, which its page applies (statewalker/statewalker-root#915). */
  branding?: Branding;
  /** Its rewording of the chrome's texts (statewalker/statewalker-root#916), by locale, then by
   * the namespace of a `system.*` fragment: `{ en: { "system.workbench": { "page.host.browser":
   * "In this tab" } } }`. They win over every bundle of their locale; a protected text
   * (`isProtectedKey`) may not be reworded, and `newCatalog` refuses an application that tries. */
  messages?: ApplicationMessages;
  /** Application-level setting defaults, "<fragment-id>/<key>" -> value. */
  settings?: Record<string, unknown>;
  /** Its initial layout: the views its page opens when it starts, in this order. A view whose
   * fragment the runtime does not run (removed, or excluded by an overlay) is skipped. */
  layout?: LayoutView[];
  /** What every host serving its page must give it (statewalker/statewalker-root#859). */
  hosting?: Hosting;
}

/** An application's hosting needs (the projects ADR's decision 14): what a host serving its page
 * adds, whichever host it is (the Node page server, a deployment's static hosting). */
export interface Hosting {
  /** The page is cross-origin isolated (COOP `same-origin`, COEP `require-corp`): it may share
   * WASM memory (`SharedArrayBuffer`), as Astro's compiler does. Every resource it loads from
   * another origin must then allow it (CORS or CORP), and every frame it embeds (a session
   * origin) must send COEP and CORP itself (`hostingHeaders(hosting, "frame")`). */
  crossOriginIsolated?: boolean;
}

/** An application's messages: locale -> `system.*` namespace -> key -> text. */
export type ApplicationMessages = Record<string, Record<string, Record<string, string>>>;

/** The texts that may be translated but never reworded (statewalker-root ADR
 * rtl-and-white-labelling, decision 6): the vault's, consent, access, grants and permissions,
 * wherever they are: a key with one of these words in a segment, in any case
 * (`page.vault.unlockTitle`, `page.menu.lockVault`, `explorer.grant`, `settings.consent.title`).
 * Neither an application's messages, a default-language sidecar nor a language pack changes them
 * (system.l10n's translator). The rule errs on the side of protecting: a text it protects by
 * mistake is still translated. */
export function isProtectedKey(key: string): boolean {
  return key.split(".").some((segment) => PROTECTED.test(segment));
}
const PROTECTED = /vault|consent|access|permission|grant/i;

/** An application's messages as bundles, ranked above every sidecar (3); throws for a namespace
 * that is not the chrome's (`system.*`) or a protected key. */
export function applicationBundles(app: Application): Bundle[] {
  return Object.entries(app.messages ?? {}).flatMap(([locale, namespaces]) =>
    Object.entries(namespaces).map(([namespace, messages]) => {
      if (!namespace.startsWith("system."))
        throw new Error(
          `Application "${app.id}": its messages reword only the chrome's texts (system.*), not "${namespace}"`,
        );
      const locked = Object.keys(messages).find(isProtectedKey);
      if (locked)
        throw new Error(
          `Application "${app.id}": "${locked}" of "${namespace}" is protected: it may be translated, never reworded`,
        );
      return {
        locale,
        namespace,
        source: app.id,
        owner: true,
        rank: 3,
        application: true,
        messages,
      };
    }),
  );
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
    applicationBundles(a); // its messages reword only what they may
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

/** What a host serves for every application of its catalog: the union of their needs. */
export function hostingOf(catalog: Catalog): Hosting {
  const hosting: Hosting = {};
  for (const app of catalog.releases.values())
    if (app.hosting?.crossOriginIsolated) hosting.crossOriginIsolated = true;
  return hosting;
}

/** The response headers that meet `hosting`'s needs: on the page (`page`, its documents and
 * everything its origin serves), or on a document another origin serves for the page to frame
 * (`frame`: a session origin, its shell and what its ServiceWorker answers). */
export function hostingHeaders(
  hosting: Hosting,
  on: "page" | "frame" = "page",
): Record<string, string> {
  if (!hosting.crossOriginIsolated) return {};
  return on === "page"
    ? {
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
      }
    : {
        "cross-origin-embedder-policy": "require-corp",
        "cross-origin-resource-policy": "cross-origin",
      };
}
