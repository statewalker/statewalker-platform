// The named styles an application's look may start from (`branding.style`, core.sdk): colours for
// light and dark, fonts and shapes that go together, and how an application's own brand is laid
// over them. No React, no document: the build reads the fonts' names here (devkit.app.node).
// Every pair of text and ground is at least 4.5:1 (tests/styles/styles.test.ts).

import {
  type Branding,
  type BrandShape,
  type BrandTokens,
  STYLE_NAMES,
  type StyleName,
} from "@statewalker/core.sdk";

/** A named style. */
export interface Style {
  /** The fonts it brings, each a package `@fontsource-variable/<name>`, whose `wght.css` and files
   * the application's build copies to `fonts/<name>/`. All under the Open Font License. */
  fontFiles: readonly string[];
  fonts: { sans: string; heading?: string; prose?: string };
  /** The tokens that show its accent: left out when the application has an accent of its own. */
  accent: { light: BrandTokens; dark: BrandTokens };
  tokens: { light: BrandTokens; dark: BrandTokens };
  shape: BrandShape;
}

export const STYLES: Record<StyleName, Style> = {
  /** Warm paper and a serif for what is read, a terracotta accent. */
  paper: {
    fontFiles: ["geist", "source-serif-4"],
    fonts: {
      sans: '"Geist Variable", system-ui, sans-serif',
      heading: '"Source Serif 4 Variable", Georgia, serif',
      prose: '"Source Serif 4 Variable", Georgia, serif',
    },
    accent: {
      light: {
        primary: "#a04525",
        "primary-foreground": "#ffffff",
        ring: "#c97b5c",
      },
      dark: {
        primary: "#e08a68",
        "primary-foreground": "#1f1a17",
        ring: "#c97b5c",
      },
    },
    tokens: {
      light: {
        background: "#fdfcf9",
        foreground: "#1f1e1b",
        card: "#ffffff",
        "card-foreground": "#1f1e1b",
        popover: "#ffffff",
        "popover-foreground": "#1f1e1b",
        secondary: "#f0eee6",
        "secondary-foreground": "#2b2a26",
        muted: "#f3f1ea",
        "muted-foreground": "#656259",
        accent: "#ebe8de",
        "accent-foreground": "#1f1e1b",
        border: "#e6e2d6",
        input: "#d8d3c5",
        sidebar: "#f5f3ec",
        "sidebar-border": "#e6e2d6",
        selected: "#e8e4d9",
        "sidebar-foreground": "#1f1e1b",
        "sidebar-accent-foreground": "#1f1e1b",
        tabs: "var(--background)",
        message: "var(--selected)",
        "message-foreground": "var(--foreground)",
        "composer-shadow": "0 4px 20px rgb(60 50 30 / 0.07)",
        radius: "0.625rem",
      },
      dark: {
        background: "#262624",
        foreground: "#f2f0e8",
        card: "#30302e",
        "card-foreground": "#f2f0e8",
        popover: "#30302e",
        "popover-foreground": "#f2f0e8",
        secondary: "#363633",
        "secondary-foreground": "#f2f0e8",
        muted: "#333330",
        "muted-foreground": "#b0ada2",
        accent: "#3a3a36",
        "accent-foreground": "#f2f0e8",
        border: "#3b3a36",
        input: "#4b4a45",
        sidebar: "#1f1e1d",
        "sidebar-border": "#33322f",
        selected: "#35342f",
        "sidebar-foreground": "#f2f0e8",
        "sidebar-accent-foreground": "#f2f0e8",
        tabs: "var(--background)",
        message: "var(--selected)",
        "message-foreground": "var(--foreground)",
        "composer-shadow": "none",
        radius: "0.625rem",
      },
    },
    shape: {
      control: "8px",
      row: "8px",
      composer: "18px",
      message: "14px",
      tab: "8px",
      iconStroke: "1.5",
      textWidth: "46rem",
    },
  },
  /** White or near black, no colour but the content's, round controls. */
  mono: {
    fontFiles: ["inter"],
    fonts: {
      sans: '"Inter Variable", system-ui, sans-serif',
    },
    accent: {
      light: {
        primary: "#0d0d0d",
        "primary-foreground": "#ffffff",
        ring: "#8f8f8f",
      },
      dark: {
        primary: "#f9f9f9",
        "primary-foreground": "#0d0d0d",
        ring: "#8f8f8f",
      },
    },
    tokens: {
      light: {
        background: "#ffffff",
        foreground: "#0d0d0d",
        card: "#ffffff",
        "card-foreground": "#0d0d0d",
        popover: "#ffffff",
        "popover-foreground": "#0d0d0d",
        secondary: "#f3f3f3",
        "secondary-foreground": "#0d0d0d",
        muted: "#f3f3f3",
        "muted-foreground": "#5d5d5d",
        accent: "#ededed",
        "accent-foreground": "#0d0d0d",
        border: "#ededed",
        input: "#dfdfdf",
        sidebar: "#f9f9f9",
        "sidebar-border": "#ededed",
        selected: "#ebebeb",
        "sidebar-foreground": "#0d0d0d",
        "sidebar-accent-foreground": "#0d0d0d",
        tabs: "var(--background)",
        message: "var(--muted)",
        "message-foreground": "var(--foreground)",
        "composer-shadow": "0 4px 16px rgb(0 0 0 / 0.06)",
        radius: "0.75rem",
      },
      dark: {
        background: "#212121",
        foreground: "#f3f3f3",
        card: "#282828",
        "card-foreground": "#f3f3f3",
        popover: "#303030",
        "popover-foreground": "#f3f3f3",
        secondary: "#303030",
        "secondary-foreground": "#f3f3f3",
        muted: "#2f2f2f",
        "muted-foreground": "#afafaf",
        accent: "#393939",
        "accent-foreground": "#f3f3f3",
        border: "#363636",
        input: "#4f4f4f",
        sidebar: "#181818",
        "sidebar-border": "#282828",
        selected: "#303030",
        "sidebar-foreground": "#f3f3f3",
        "sidebar-accent-foreground": "#f3f3f3",
        tabs: "var(--background)",
        message: "var(--muted)",
        "message-foreground": "var(--foreground)",
        "composer-shadow": "none",
        radius: "0.75rem",
      },
    },
    shape: {
      control: "999px",
      row: "10px",
      composer: "28px",
      message: "22px",
      tab: "10px",
      iconStroke: "1.6",
      textWidth: "48rem",
    },
  },
  /** Cream and thin lines, small corners, an orange accent. */
  ember: {
    fontFiles: ["inter"],
    fonts: {
      sans: '"Inter Variable", system-ui, sans-serif',
    },
    accent: {
      light: {
        primary: "#b2380c",
        "primary-foreground": "#ffffff",
        ring: "#f6821f",
      },
      dark: {
        primary: "#f98a3c",
        "primary-foreground": "#1a1008",
        ring: "#f6821f",
      },
    },
    tokens: {
      light: {
        background: "#fdfcfa",
        foreground: "#1c1a18",
        card: "#ffffff",
        "card-foreground": "#1c1a18",
        popover: "#ffffff",
        "popover-foreground": "#1c1a18",
        secondary: "#efeeeb",
        "secondary-foreground": "#1c1a18",
        muted: "#f2f1ee",
        "muted-foreground": "#66625c",
        accent: "#ebe9e5",
        "accent-foreground": "#1c1a18",
        border: "#e7e5e1",
        input: "#dcd9d3",
        sidebar: "#f7f7f4",
        "sidebar-border": "#e7e5e1",
        selected: "#e3e2de",
        "sidebar-foreground": "#1c1a18",
        "sidebar-accent-foreground": "#1c1a18",
        tabs: "var(--background)",
        message: "var(--card)",
        "message-foreground": "var(--foreground)",
        "message-border": "var(--border)",
        "composer-shadow": "0 8px 24px rgb(40 30 20 / 0.09)",
        radius: "0.5rem",
      },
      dark: {
        background: "#121110",
        foreground: "#f5f3f0",
        card: "#1b1a18",
        "card-foreground": "#f5f3f0",
        popover: "#1f1d1b",
        "popover-foreground": "#f5f3f0",
        secondary: "#262422",
        "secondary-foreground": "#f5f3f0",
        muted: "#232120",
        "muted-foreground": "#aaa59d",
        accent: "#2b2927",
        "accent-foreground": "#f5f3f0",
        border: "#2c2a27",
        input: "#3d3a36",
        sidebar: "#181716",
        "sidebar-border": "#2c2a27",
        selected: "#2d2b28",
        "sidebar-foreground": "#f5f3f0",
        "sidebar-accent-foreground": "#f5f3f0",
        tabs: "var(--background)",
        message: "var(--card)",
        "message-foreground": "var(--foreground)",
        "message-border": "var(--border)",
        "composer-shadow": "none",
        radius: "0.5rem",
      },
    },
    shape: {
      control: "7px",
      row: "7px",
      composer: "12px",
      message: "10px",
      tab: "7px",
      iconStroke: "1.5",
      textWidth: "46rem",
    },
  },
  /** Documents on a sheet over a ground that turns blue, round controls. */
  aurora: {
    fontFiles: ["google-sans-flex"],
    fonts: {
      sans: '"Google Sans Flex Variable", system-ui, sans-serif',
    },
    accent: {
      light: {
        primary: "#0b57d0",
        "primary-foreground": "#ffffff",
        ring: "#4c8df6",
        selected: "#d9e7fd",
      },
      dark: {
        primary: "#a8c7fa",
        "primary-foreground": "#062e6f",
        ring: "#a8c7fa",
        selected: "#1f3b66",
      },
    },
    tokens: {
      light: {
        background: "#ffffff",
        foreground: "#1f1f1f",
        card: "#ffffff",
        "card-foreground": "#1f1f1f",
        popover: "#ffffff",
        "popover-foreground": "#1f1f1f",
        secondary: "#eaf1fb",
        "secondary-foreground": "#1f1f1f",
        muted: "#f0f4f9",
        "muted-foreground": "#565b61",
        accent: "#e4ebf5",
        "accent-foreground": "#1f1f1f",
        border: "#e1e7ef",
        input: "#cdd6e2",
        sidebar: "#f4f8fd",
        "sidebar-border": "transparent",
        "sidebar-foreground": "#1f1f1f",
        "sidebar-accent-foreground": "#1f1f1f",
        tabs: "var(--background)",
        message: "var(--muted)",
        "message-foreground": "var(--foreground)",
        ground: "linear-gradient(180deg, #fbfcff 0%, #f1f6ff 45%, #cfe1fd 100%)",
        canvas: "radial-gradient(90% 55% at 70% 108%, #c6dcfd 0%, #e3eefe 45%, transparent 75%)",
        "composer-shadow": "0 2px 18px rgb(60 120 230 / 0.13)",
        radius: "1rem",
      },
      dark: {
        background: "#131314",
        foreground: "#e6e6e6",
        card: "#1e1f20",
        "card-foreground": "#e6e6e6",
        popover: "#1e1f20",
        "popover-foreground": "#e6e6e6",
        secondary: "#282a2c",
        "secondary-foreground": "#e6e6e6",
        muted: "#1e1f20",
        "muted-foreground": "#b3b7bc",
        accent: "#303234",
        "accent-foreground": "#e6e6e6",
        border: "#2c2e30",
        input: "#444749",
        sidebar: "#1b1c1d",
        "sidebar-border": "transparent",
        "sidebar-foreground": "#e6e6e6",
        "sidebar-accent-foreground": "#e6e6e6",
        tabs: "var(--background)",
        message: "var(--muted)",
        "message-foreground": "var(--foreground)",
        ground: "linear-gradient(180deg, #0f0f10 0%, #101420 60%, #14264a 100%)",
        canvas: "radial-gradient(90% 55% at 70% 108%, #1c3d78 0%, #14203a 45%, transparent 75%)",
        "composer-shadow": "none",
        radius: "1rem",
      },
    },
    shape: {
      control: "999px",
      row: "999px",
      composer: "32px",
      message: "24px",
      tab: "10px",
      sheet: "20px",
      iconStroke: "1.4",
      textWidth: "46rem",
    },
  },
};

/** Where a font a style brings is, beside the page's build. */
export const fontSheet = (font: string): string => `fonts/${font}/wght.css`;

/** What a page applies: a brand laid over its style, each part one by one. */
export interface Look {
  accent?: string;
  tokens: { light: BrandTokens; dark: BrandTokens };
  fonts: { sans?: string; mono?: string; heading?: string; prose?: string };
  shape: BrandShape;
  /** The stylesheets that load its fonts, relative to the page's build. */
  stylesheets: string[];
}

/** A token's name without the dashes it may be written with. */
const named = (tokens: BrandTokens = {}): BrandTokens =>
  Object.fromEntries(
    Object.entries(tokens).map(([name, value]) => [name.replace(/^--/, ""), value]),
  );

/** The other colours of bars given with their ground and their text, made of the two: what is
 * drawn on a bar is then readable on it, dark or light. Each may still be given. */
function barsOf(tokens: BrandTokens): BrandTokens {
  const { sidebar: ground, "sidebar-foreground": text } = tokens;
  if (!ground || !text) return {};
  const mix = (share: number, of = text) => `color-mix(in oklab, ${of} ${share}%, ${ground})`;
  return {
    "sidebar-muted-foreground": mix(75),
    "sidebar-accent": mix(16),
    "sidebar-selected": "var(--sidebar-accent)",
    "sidebar-card": mix(14),
    "sidebar-card-foreground": text,
    "sidebar-accent-foreground": text,
    "sidebar-hover": mix(10),
    "sidebar-hover-foreground": text,
    "sidebar-raised": mix(14),
    "sidebar-muted": mix(8),
    "sidebar-primary": text,
    "sidebar-primary-foreground": ground,
    "sidebar-destructive": `color-mix(in oklab, var(--destructive) 55%, ${text})`,
    "sidebar-border": mix(18),
    "sidebar-input": mix(30),
    // the names of the open files stand on the documents' ground, not on the bars'
    tabs: "var(--background)",
    // where the documents are a sheet, the bars are drawn on what is behind it
    ground: "var(--sidebar)",
  };
}

/** `brand` laid over the style it names: its accent, tokens, fonts and shapes win one by one. */
export function lookOf(brand: Partial<Branding>): Look {
  const style = brand.style ? STYLES[brand.style] : undefined;
  const tokens = (theme: "light" | "dark"): BrandTokens => {
    const own = named(brand.tokens?.[theme]);
    return {
      ...style?.tokens[theme],
      ...(brand.accent ? {} : style?.accent[theme]),
      ...barsOf(own),
      ...own,
    };
  };
  const accent = brand.accent ?? style?.accent.light.primary;
  const { stylesheets = [], ...fonts } = brand.fonts ?? {};
  return {
    ...(accent ? { accent } : {}),
    tokens: { light: tokens("light"), dark: tokens("dark") },
    fonts: { ...style?.fonts, ...given(fonts) },
    shape: { ...style?.shape, ...given(brand.shape ?? {}) },
    stylesheets: [...(style?.fontFiles.map(fontSheet) ?? []), ...stylesheets],
  };
}

/** The entries that have a value: one given as undefined does not hide the style's. */
const given = <T extends object>(of: T): Partial<T> =>
  Object.fromEntries(Object.entries(of).filter(([, value]) => value !== undefined)) as Partial<T>;

/** The styles a person may choose in an application of this brand. */
export const offeredStyles = (brand: Partial<Branding> | undefined): readonly StyleName[] => {
  const styles = brand?.personal?.styles;
  return styles === true ? STYLE_NAMES : (styles ?? []);
};

/** What a person chose for themselves, as the settings keep it: "" (or anything the application does
 * not offer) is the application's own. */
export interface OwnLook {
  style?: unknown;
  accent?: unknown;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** The tokens of a brand that show its accent. */
const ACCENTED = /^(?:sidebar-)?(?:primary|ring)(?:-foreground)?$|^selected$|^message/;
const plain = (tokens: BrandTokens = {}): BrandTokens =>
  Object.fromEntries(Object.entries(named(tokens)).filter(([name]) => !ACCENTED.test(name)));

/** The application's brand with what the person chose, where it lets them: a style takes the place of
 * its colours, fonts and shapes, a colour that of its accent. Its name, logo and icon stay. */
export function personalBrand(
  brand: Partial<Branding>,
  { style, accent }: OwnLook,
): Partial<Branding> {
  const chosen = offeredStyles(brand).find((name) => name === style);
  const colour =
    brand.personal?.accent && typeof accent === "string" && HEX.test(accent) ? accent : undefined;
  const { accent: _accent, tokens, fonts: _fonts, shape: _shape, ...rest } = brand;
  const base: Partial<Branding> = chosen ? { ...rest, style: chosen } : brand;
  if (!colour) return base;
  return {
    ...base,
    accent: colour,
    ...(!chosen && tokens
      ? { tokens: { light: plain(tokens.light), dark: plain(tokens.dark) } }
      : {}),
  };
}

/** How light an accent is drawn, and how strong at most (styles.css, `--sw-accent`): the text on it is
 * white in the light theme, dark in the dark one, and it is itself a text on the documents. */
export const ACCENT_LIMITS = {
  light: { min: 0.3, max: 0.52, chroma: 0.19 },
  dark: { min: 0.7, max: 0.82, chroma: 0.15 },
} as const;

/** Lightness and chroma of a `#rrggbb` colour, in OKLCH. */
function lightnessOf(hex: string): { l: number; c: number } {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    c: Math.hypot(
      1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
      0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
    ),
  };
}

/** Whether an accent is drawn as another colour than the one given, so that text on it and in it can be
 * read: `darker`, `lighter`, or paler (`softer`). */
export function accentCorrection(
  hex: string,
  theme: "light" | "dark",
): "darker" | "lighter" | "softer" | undefined {
  if (!HEX.test(hex)) return undefined;
  const { min, max, chroma } = ACCENT_LIMITS[theme];
  const { l, c } = lightnessOf(hex);
  // a difference nobody sees is none
  if (l > max + 0.01) return "darker";
  if (l < min - 0.01) return "lighter";
  return c > chroma + 0.02 ? "softer" : undefined;
}
