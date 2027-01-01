/// <reference types="node" />
// @vitest-environment node
// The named styles (statewalker/statewalker-root#1211): every text of each is readable on its
// ground, light and dark, and an application's own brand is laid over them.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type Branding, STYLE_NAMES } from "@statewalker/core.sdk";
import { describe, expect, it } from "vitest";
import {
  ACCENT_LIMITS,
  accentCorrection,
  type Look,
  lookOf,
  offeredStyles,
  personalBrand,
} from "../../src/styles/index.js";

type Rgb = [number, number, number];
type Theme = "light" | "dark";

const hex = (value: string): Rgb => {
  const digits = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (!digits) throw new Error(`not a colour this test reads: ${value}`);
  return [0, 2, 4].map((i) => Number.parseInt(digits.slice(i, i + 2), 16) / 255) as Rgb;
};
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const oklab = (rgb: Rgb): Rgb => {
  const [r, g, b] = rgb.map(linear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const fromOklab = ([L, a, b]: Rgb): Rgb => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => gamma(Math.min(1, Math.max(0, c)))) as Rgb;
};

/** What the page's own styles make of a token a look leaves out (styles.css `:root`). */
const DEFAULTS: Record<string, string> = {
  "sidebar-muted-foreground": "var(--muted-foreground)",
  "sidebar-accent": "var(--selected)",
  "sidebar-selected": "var(--selected)",
  "sidebar-card": "var(--card)",
  "sidebar-card-foreground": "var(--card-foreground)",
  "sidebar-hover": "var(--accent)",
  "sidebar-hover-foreground": "var(--accent-foreground)",
  "sidebar-raised": "var(--background)",
  "sidebar-muted": "var(--muted)",
  "sidebar-primary": "var(--primary)",
  "sidebar-primary-foreground": "var(--primary-foreground)",
};

/** A token's colour: a hex one, another token's, or a mix of two. */
function colour(look: Look, theme: Theme, value: string): Rgb {
  const name = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
  if (name) return token(look, theme, name);
  const mix = /^color-mix\(in oklab, (.+) (\d+)%, (.+)\)$/.exec(value);
  if (!mix) return hex(value);
  const share = Number(mix[2]) / 100;
  const [a, b] = [mix[1], mix[3]].map((v) => oklab(colour(look, theme, v ?? "")));
  return fromOklab(a?.map((c, i) => c * share + (b?.[i] ?? 0) * (1 - share)) as Rgb);
}
function token(look: Look, theme: Theme, name: string): Rgb {
  const value = look.tokens[theme][name] ?? DEFAULTS[name];
  if (!value) throw new Error(`no token ${name}`);
  return colour(look, theme, value);
}

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(linear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

/** Text and the grounds it is drawn on. */
const TEXTS: Record<string, string[]> = {
  foreground: ["background", "card", "muted", "selected", "accent"],
  "muted-foreground": ["background", "card", "muted", "selected", "accent"],
  "card-foreground": ["card"],
  "popover-foreground": ["popover"],
  "secondary-foreground": ["secondary"],
  "accent-foreground": ["accent"],
  "message-foreground": ["message"],
};
const ACCENTED: Record<string, string[]> = {
  "primary-foreground": ["primary"],
  // links, the names of pressed tools
  primary: ["background", "card", "muted", "selected", "sidebar"],
};
const BARS: Record<string, string[]> = {
  "sidebar-foreground": [
    "sidebar",
    "sidebar-accent",
    "sidebar-selected",
    "sidebar-hover",
    "sidebar-raised",
    "sidebar-card",
  ],
  "sidebar-muted-foreground": ["sidebar", "sidebar-raised", "sidebar-hover", "sidebar-card"],
  "sidebar-accent-foreground": ["sidebar-accent"],
  "sidebar-card-foreground": ["sidebar-card"],
  "sidebar-primary": ["sidebar", "sidebar-selected", "sidebar-raised", "sidebar-card"],
  "sidebar-hover-foreground": ["sidebar-hover"],
  "sidebar-primary-foreground": ["sidebar-primary"],
};

/** The pairs of `texts` under 4.5:1. */
function unreadable(look: Look, theme: Theme, texts: Record<string, string[]>): string[] {
  return Object.entries(texts).flatMap(([text, grounds]) =>
    grounds.flatMap((ground) => {
      const ratio = contrast(token(look, theme, text), token(look, theme, ground));
      return ratio >= 4.5 ? [] : [`${text} on ${ground}: ${ratio.toFixed(2)}`];
    }),
  );
}

describe.each(STYLE_NAMES)("%s", (style) => {
  const look = lookOf({ title: "x", style });

  it.each(["light", "dark"] as const)("is readable, %s", (theme) => {
    expect(unreadable(look, theme, { ...TEXTS, ...ACCENTED, ...BARS })).toEqual([]);
    // texts stand on each colour of the ground and the canvas, where the style has them
    const { ground = "", canvas = "" } = look.tokens[theme];
    const stops = `${ground} ${canvas}`.match(/#[0-9a-f]{6}/gi) ?? [];
    for (const stop of stops)
      for (const text of ["foreground", "muted-foreground", "primary"])
        expect(contrast(token(look, theme, text), hex(stop)), `${text} on ${stop}`).toBeGreaterThan(
          4.5,
        );
  });

  it("gives the same tokens for light and dark, and fonts the page's build can copy", () => {
    expect(Object.keys(look.tokens.dark).sort()).toEqual(Object.keys(look.tokens.light).sort());
    const require = createRequire(new URL("../../src/styles/index.ts", import.meta.url));
    expect(look.stylesheets.length).toBeGreaterThan(0);
    for (const sheet of look.stylesheets) {
      const font = /^fonts\/([\w-]+)\/wght\.css$/.exec(sheet)?.[1];
      expect(existsSync(require.resolve(`@fontsource-variable/${font}/wght.css`))).toBe(true);
    }
  });
});

it("a brand's own values win over its style's, one by one", () => {
  const brand: Branding = {
    title: "Acme",
    style: "mono",
    tokens: { light: { "--background": "#fafafa" }, dark: {} },
    fonts: { mono: "Acme Mono", stylesheets: ["assets/fonts.css"] },
    shape: { control: "4px", row: undefined },
  };
  const look = lookOf(brand);
  expect(look.tokens.light.background).toBe("#fafafa");
  expect(look.tokens.light.foreground).toBe("#0d0d0d");
  expect(look.tokens.dark.background).toBe("#212121");
  expect(look.fonts).toEqual({
    sans: '"Inter Variable", system-ui, sans-serif',
    mono: "Acme Mono",
  });
  expect(look.shape.control).toBe("4px");
  expect(look.shape.row).toBe("10px");
  expect(look.stylesheets).toEqual(["fonts/inter/wght.css", "assets/fonts.css"]);
});

it("an accent of the brand's takes the place of the style's; without one the style's stays", () => {
  const own = lookOf({ title: "Acme", style: "aurora", accent: "#0f766e" });
  expect(own.accent).toBe("#0f766e");
  // the page makes them of the accent
  for (const theme of ["light", "dark"] as const)
    for (const name of ["primary", "primary-foreground", "ring", "selected"])
      expect(own.tokens[theme]).not.toHaveProperty(name);
  const style = lookOf({ title: "Acme", style: "aurora" });
  expect(style.accent).toBe("#0b57d0");
  expect(style.tokens.dark.primary).toBe("#a8c7fa");
});

it.each(STYLE_NAMES)(
  "bars given with their ground and their text are readable over %s",
  (style) => {
    const dark = { sidebar: "#0d3b36", "sidebar-foreground": "#e9f5f2" };
    const look = lookOf({ title: "Acme", style, tokens: { light: dark, dark } });
    for (const theme of ["light", "dark"] as const) {
      expect(unreadable(look, theme, BARS)).toEqual([]);
      expect(unreadable(look, theme, TEXTS)).toEqual([]);
      // the bars are drawn on it where the documents are a sheet
      expect(look.tokens[theme].ground).toBe("var(--sidebar)");
    }
    expect(look.tokens.light.tabs).toBe("var(--background)");
    // one the brand gives is left as it is
    const own = lookOf({
      title: "Acme",
      accent: "red",
      tokens: { light: { ...dark, "sidebar-hover": "#123456" }, dark: {} },
    });
    expect(own.tokens.light["sidebar-hover"]).toBe("#123456");
    expect(own.tokens.dark).toEqual({});
  },
);

it("without a style, a brand is what it gives and nothing else", () => {
  expect(lookOf({ title: "Acme", accent: "#0f766e" })).toEqual({
    accent: "#0f766e",
    tokens: { light: {}, dark: {} },
    fonts: {},
    shape: {},
    stylesheets: [],
  });
});

/** The accent as the page draws it: styles.css's `--sw-accent`. */
const drawn = (accent: string, theme: Theme): Rgb => {
  const { min, max, chroma } = ACCENT_LIMITS[theme];
  const [l, a, b] = oklab(hex(accent));
  const share = Math.min(1, chroma / (Math.hypot(a, b) || 1));
  return fromOklab([Math.min(max, Math.max(min, l)), a * share, b * share]);
};

it("any accent a person chooses can be read, on each style and with its own text", () => {
  const css = readFileSync(new URL("../../src/styles.css", import.meta.url), "utf8");
  const parts = ["00", "55", "aa", "ff"];
  const colours = parts.flatMap((r) => parts.flatMap((g) => parts.map((b) => `#${r}${g}${b}`)));
  // the text on an accent (styles.css): white in the light theme, nearly black in the dark one
  const on = { light: hex("#ffffff"), dark: fromOklab([0.17, 0, 0]) };
  for (const theme of ["light", "dark"] as const) {
    const { min, max, chroma } = ACCENT_LIMITS[theme];
    expect(css).toContain(`clamp(${min}, l, ${max}) min(c, ${chroma}) h)`);
    const grounds = STYLE_NAMES.map((style) => lookOf({ title: "x", style })).flatMap((look) =>
      ["background", "card"].map((ground) => token(look, theme, ground)),
    );
    for (const accent of colours)
      for (const ground of [on[theme], ...grounds])
        expect(contrast(drawn(accent, theme), ground), `${accent}, ${theme}`).toBeGreaterThan(4.5);
  }
});

it("says when an accent is drawn as another colour", () => {
  expect(accentCorrection("#0f766e", "light")).toBeUndefined();
  expect(accentCorrection("#ffe000", "light")).toBe("darker");
  expect(accentCorrection("#000000", "light")).toBe("lighter");
  expect(accentCorrection("#ff0000", "light")).toBe("darker");
  expect(accentCorrection("#0000ff", "light")).toBe("softer");
  expect(accentCorrection("#0f766e", "dark")).toBe("lighter");
  expect(accentCorrection("no colour", "light")).toBeUndefined();
});

it("a person's style takes the place of the brand's look, their accent that of its accent", () => {
  const brand: Branding = {
    title: "Acme",
    accent: "#0f766e",
    logo: "logo.svg",
    tokens: { light: { primary: "#0f766e", sidebar: "#eeeeee" }, dark: { "--ring": "#fff" } },
    shape: { control: "0" },
    personal: { styles: ["mono", "paper"], accent: true },
  };
  expect(offeredStyles(brand)).toEqual(["mono", "paper"]);
  expect(offeredStyles({ title: "x" })).toEqual([]);
  expect(personalBrand(brand, {})).toBe(brand);
  expect(personalBrand(brand, { style: "ember" })).toBe(brand);
  const { title, logo, personal } = brand;
  expect(personalBrand(brand, { style: "mono" })).toEqual({ title, logo, personal, style: "mono" });
  expect(personalBrand(brand, { accent: "#6d3fd0" })).toEqual({
    ...brand,
    accent: "#6d3fd0",
    tokens: { light: { sidebar: "#eeeeee" }, dark: {} },
  });
});
