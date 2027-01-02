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
  /** `column`: listed in the column of the assistant's page (`Application.frame`), not opened beside
   * the documents; in the workbench, `side`. */
  zone?: "main" | "side" | "aside" | "below" | "column";
  /** Where it opens, as a view type says it (`ViewType.place`), in place of `zone`: beside another
   * view, floating, with a size. The first wish that can be met, then the type's own. A tab beside
   * a view that opens with it opens behind that one. */
  place?: ViewPlace | readonly ViewPlace[];
}

/** A view of a place: the command that shows it; or several that belong together, by their commands,
 * which open as tabs under one name. `place`: where they open (`LayoutView.place`), in place of where
 * their types say. */
export type PlaceView =
  | string
  | { command: string; place?: ViewPlace | readonly ViewPlace[] }
  | {
      /** One text, or one per language, as the place's. */
      title: string | Record<string, string>;
      icon: string;
      tabs: readonly string[];
      /** Tags: after its `tabs` come the views of the View menu whose command has one of them, or
       * one under it. */
      takes?: readonly string[];
      place?: ViewPlace | readonly ViewPlace[];
    };

/** The commands of a view of a place. */
export const placeCommands = (view: PlaceView): readonly string[] =>
  typeof view === "string" ? [view] : "tabs" in view ? view.tabs : [view.command];

/** One of the places an application groups its views into: the page shows one at a time, its views
 * around the documents, which stay open from one place to the next. */
export interface ApplicationPlace {
  /** Unique in the application (`notes`). */
  id: string;
  /** Its name in the bar: one text, or one per language (`{ en, fr }`). */
  title: string | Record<string, string>;
  /** One the page draws by name. */
  icon: string;
  /** Its views, in the order of the bar. The first opens when somebody enters the place and nothing of
   * it is open. Several places may name one. */
  views: readonly PlaceView[];
  /** Tags: after its `views` come those of the View menu whose command has one of them, or one under
   * it, and that no place has already: what a fragment installed later brings finds its place by
   * itself. The groups of tabs at the end of `views` stay at the end. */
  takes?: readonly string[];
}

/** The tags that say what a view is for, in a few words everyone shares: the command that shows a
 * view has one of them, beside those of its own subject. The groups of the View menu and the places
 * of the applications take views by them. */
export const VIEW_TAGS = [
  "files",
  "notes",
  "assistant",
  "development",
  "sharing",
  "activity",
] as const;
export type ViewTag = (typeof VIEW_TAGS)[number];

/** Views that belong together in every application, as tabs of one. */
export const VIEW_GROUPS = {
  /** What is known of the open file. */
  aboutFile: {
    title: {
      en: "About This File",
      fr: "À propos du fichier",
      de: "Zu dieser Datei",
      ru: "Об этом файле",
      ar: "حول هذا الملف",
    },
    icon: "info",
    tabs: [],
    takes: ["about"],
    place: { zone: "aside", width: 340 },
  },
  scripts: {
    title: { en: "Scripts", fr: "Scripts", de: "Skripte", ru: "Скрипты", ar: "السكربتات" },
    icon: "square-terminal",
    tabs: [],
    takes: ["scripts"],
  },
  processes: {
    title: { en: "Processes", fr: "Processus", de: "Prozesse", ru: "Процессы", ar: "العمليات" },
    icon: "workflow",
    tabs: [],
    takes: ["processes"],
  },
  sharing: {
    title: { en: "Sharing", fr: "Partage", de: "Freigaben", ru: "Обмен", ar: "المشاركات" },
    icon: "share-2",
    tabs: [],
    takes: ["peershare", "sync"],
    place: { zone: "main" },
  },
} as const satisfies Record<string, PlaceView>;

/** A place for each of these tags, with the name and the icon it has in every application: one that
 * has more to say adds its views, `{ ...STANDARD_PLACES.files, views: [...] }`. */
export const STANDARD_PLACES: Readonly<Record<ViewTag, ApplicationPlace>> = {
  files: {
    id: "files",
    title: { en: "Files", fr: "Fichiers", de: "Dateien", ru: "Файлы", ar: "الملفات" },
    icon: "folder",
    views: [VIEW_GROUPS.aboutFile],
    takes: ["files"],
  },
  notes: {
    id: "notes",
    title: { en: "Notes", fr: "Notes", de: "Notizen", ru: "Заметки", ar: "الملاحظات" },
    icon: "notebook-text",
    views: [],
    takes: ["notes"],
  },
  assistant: {
    id: "ask",
    title: { en: "Ask", fr: "Demander", de: "Fragen", ru: "Спросить", ar: "اسأل" },
    icon: "message-circle",
    views: [],
    takes: ["assistant"],
  },
  development: {
    id: "build",
    title: { en: "Build", fr: "Créer", de: "Bauen", ru: "Сборка", ar: "البناء" },
    icon: "hammer",
    views: [VIEW_GROUPS.scripts],
    takes: ["development"],
  },
  sharing: {
    id: "share",
    title: { en: "Share", fr: "Partager", de: "Teilen", ru: "Общее", ar: "المشاركة" },
    icon: "users",
    views: [VIEW_GROUPS.sharing],
    takes: ["sharing"],
  },
  activity: {
    id: "activity",
    title: { en: "Activity", fr: "Activité", de: "Aktivität", ru: "Работа", ar: "النشاط" },
    icon: "activity",
    views: [VIEW_GROUPS.processes],
    takes: ["activity"],
  },
};

/** The views for one use case: the places an application groups them into. The workspace's own
 * application has one, and each application installed into it that names places brings its own; a
 * page with several lets each person choose. It hides what it has no place for and removes nothing:
 * the files, the project, the settings and the rights are the same in all. */
export interface Perspective {
  /** Its application's id; `everything` for the one with every view. */
  id: string;
  /** One text, or one per language. */
  title: string | Record<string, string>;
  /** One the page draws by name. */
  icon: string;
  places: readonly ApplicationPlace[];
}

/** A perspective that a person made, as their own view tells their pages (`perspectives`). */
export interface SavedPerspective extends Perspective {
  /** Whether it is the member's own, to change, share and delete. */
  mine: boolean;
  shared: boolean;
  /** The commands that no place takes by their tags: who made it put those views where they stand. */
  without: readonly string[];
}

/** Throws when two of an application's places have one id. */
export function checkPlaces(application: string, places: readonly ApplicationPlace[] = []): void {
  const ids = places.map((p) => p.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new Error(`Application "${application}": two places are called "${twice}"`);
}

/**
 * An application's brand (statewalker-root ADR rtl-and-white-labelling, decision 5): the
 * application's own, never a fragment's. Its page applies it from `describe()`: the title in the
 * header and the tab, the logo (else the accent) beside it, the favicon, the tokens as CSS
 * variables on `:root` (light) and `.dark`, and the fonts. A file it names (`logo`, `favicon`,
 * `fonts.stylesheets`) is a URL relative to the page's build, where the application's
 * `web/assets/` is copied (`assets/logo.svg`), or an absolute or `data:` URL.
 */
export type Branding = BrandLook &
  (
    | {
        /** Its colour (any CSS colour), on what is chosen, on the main buttons and on the focus:
         * the mark before the title when there is no logo, and `--sw-brand-accent` on the page. */
        accent: string;
        /** The named style it stands on; none: the platform's own look. */
        style?: StyleName;
      }
    // a style has an accent of its own
    | { accent?: string; style: StyleName }
  );

/** The named styles an application's look may start from: colours for light and dark, fonts and
 * shapes that go together (core.shell.browser `./styles`). The brand's own `accent`, `tokens`,
 * `fonts` and `shape` win over the style's, one by one. */
export type StyleName = (typeof STYLE_NAMES)[number];
export const STYLE_NAMES = ["paper", "mono", "ember", "aurora"] as const;

/** What a brand gives beside its accent and its style. */
export interface BrandLook {
  /** The application's name, in the header and the tab's title. */
  title: string;
  /** Its logo, before the title: one file, or one per theme. */
  logo?: string | { light: string; dark: string };
  /** The tab's icon. */
  favicon?: string;
  /** shadcn/ui tokens by name, without the dashes (`primary`, `sidebar`, `radius`), each a CSS
   * value: `light` in the light theme, `dark` in the dark one, each winning over the page's own in
   * its theme. A token given for one theme only keeps the page's own value in the other. A
   * `sidebar` given with its `sidebar-foreground` makes the bars' other colours (hover, muted
   * text, lines) from the two, so bars may be dark beside white documents. */
  tokens?: { light: BrandTokens; dark: BrandTokens };
  fonts?: BrandFonts;
  /** The shapes of what the page draws; one that is left out stays the style's, or the page's. */
  shape?: BrandShape;
  /** Whether the header shows the runtime's id (default true): a branded application may hide it
   * (statewalker/statewalker-root#917). */
  runtimeBadge?: boolean;
  /** What the page says before anything was said in a chat ("What are we working on?"): one text, or
   * one per language (`{ en, fr }`). Without it, the chat's own words. */
  greeting?: string | Record<string, string>;
  /** What a person may choose for themselves in the settings (Appearance), on every device of
   * theirs; the application keeps its name, its logo and its icon. Nothing, unless it is here. */
  personal?: {
    /** A style in place of the application's colours, fonts and shapes: each of them, or those named. */
    styles?: true | readonly StyleName[];
    /** A colour in place of its accent, drawn as dark or as light as the text on it needs. */
    accent?: boolean;
  };
}

/** The shapes of the page, each a CSS value. */
export interface BrandShape {
  /** The corners of buttons (`6px`, `999px`). */
  control?: string;
  /** The corners of a row in a list or a tree, and of an icon in the bar. */
  row?: string;
  /** The corners of the box a chat message is written in. Given, the box holds its buttons too. */
  composer?: string;
  /** The corners of the person's own messages in a chat. */
  message?: string;
  /** The corners of the names of open files. Given, they are rounded labels without edges. */
  tab?: string;
  /** The corners of the documents' area. Given, it is a sheet on the page's `ground` (a token),
   * and the bars are drawn on the ground itself. */
  sheet?: string;
  /** How wide the lines of icons are, in their grid of 24 (`1.5`). */
  iconStroke?: string;
  /** How wide a conversation grows (`46rem`). */
  textWidth?: string;
}

/** shadcn/ui token name (`primary`, `sidebar-foreground`) -> CSS value (`oklch(0.5 0.1 180)`). */
export type BrandTokens = Record<string, string>;

/** A brand's fonts: the families as CSS `font-family` lists (`--font-sans`, `--font-mono`,
 * `--font-heading` for the titles in a text, `--font-prose` for the text itself), and the stylesheets that load them (their `@font-face` rules), relative to the page's build. */
export interface BrandFonts {
  sans?: string;
  mono?: string;
  heading?: string;
  prose?: string;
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
  /** How its page is arranged. `workbench` (the default): menus, a bar of icons, and views around the
   * documents. `assistant`: a column with names at the start (what one starts with, the views, the
   * lists the layout puts there), one conversation in the middle, and what is opened from it beside
   * it. */
  frame?: "workbench" | "assistant";
  /** Its initial layout: the views its page opens when it starts, in this order. A view whose
   * fragment the runtime does not run (removed, or excluded by an overlay) is skipped. */
  layout?: LayoutView[];
  /** Its places, the first in front at the start. A view that none names opens in the one in front,
   * and every view is found under All Views. Without places, all views stand together. */
  places?: readonly ApplicationPlace[];
  /** The icon its places are told by where there are others to choose (`Perspective`). */
  icon?: string;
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
    checkPlaces(a.id, a.places);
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
