// A style and an accent colour of one's own, in the settings' Appearance (the workbench's `appearance`
// view): what the application lets a person choose (`branding.personal`), nothing where it lets them
// choose neither. Each is a setting of the person's; the page draws it at once.

import type { Branding, BrandTokens, StyleName } from "@statewalker/core.sdk";
import { cn, Icon } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { ACCENT_LIMITS, accentCorrection, lookOf, offeredStyles } from "../styles/index.js";
import { applicationBrand } from "./appearance.js";
import { runOn, useLook, useT } from "./workbench.js";

const STYLE_TITLES: Record<StyleName, string> = {
  paper: "Paper",
  mono: "Mono",
  ember: "Ember",
  aurora: "Aurora",
};

/** Colours to start from, told apart by everyone; any other is one click away. */
const COLOURS: readonly [string, string, string][] = [
  ["blue", "Blue", "#1d5fd0"],
  ["teal", "Teal", "#0f766e"],
  ["green", "Green", "#2f7d32"],
  ["orange", "Orange", "#b4530f"],
  ["red", "Red", "#b3261e"],
  ["pink", "Pink", "#ad1f6b"],
  ["violet", "Violet", "#6d3fd0"],
  ["grey", "Grey", "#52565e"],
];

/** The colours of a page without a style (styles.css), which one of another style is drawn over. */
const PLAIN = {
  light: { background: "#ffffff", foreground: "#17191d", border: "#e0e2e7", sidebar: "#f5f6fb" },
  dark: { background: "#17191d", foreground: "#eceef2", border: "#34373e", sidebar: "#1c1f25" },
} satisfies Record<string, BrandTokens>;

/** A page of the style in small: its bar, its ground, a line of text and its accent. */
function Sample({ brand }: { brand: Partial<Branding> }) {
  const dark = document.documentElement.classList.contains("dark");
  const look = lookOf(brand);
  const theme = dark ? "dark" : "light";
  const { background, sidebar, foreground, border, primary, ground }: BrandTokens = {
    ...PLAIN[theme],
    ...look.tokens[theme],
  };
  const { min, max, chroma } = ACCENT_LIMITS[theme];
  const accent =
    primary ??
    `oklch(from ${look.accent ?? "#1d5fd0"} clamp(${min}, l, ${max}) min(c, ${chroma}) h)`;
  const line = (width: string, color?: string) => (
    <span className="h-1 rounded-full" style={{ width, background: color }} />
  );
  return (
    <span
      aria-hidden
      className="flex h-14 w-full overflow-hidden rounded-md border"
      style={{ background, borderColor: border }}
    >
      <span
        className="w-1/4 border-e"
        style={{ background: ground ?? sidebar, borderColor: border }}
      />
      <span className="flex flex-1 flex-col justify-center gap-1.5 px-2.5">
        {line("70%", foreground)}
        {line("45%", border)}
        {line("25%", accent)}
      </span>
    </span>
  );
}

const chosenRing = "ring-2 ring-primary ring-offset-2 ring-offset-background";

export function AppearanceSettings({ client, surfaceId }: ComponentProps) {
  const t = useT();
  const { look } = useLook(client);
  const brand = applicationBrand();
  const styles = offeredStyles(brand);
  const style = styles.find((name) => name === look.style) ?? "";
  const accent = brand.personal?.accent ? String(look.accent ?? "") : "";
  // the colour as it is picked, until it is chosen
  const [picked, setPicked] = useState(accent);
  useEffect(() => setPicked(accent), [accent]);
  // `system` follows the system while the settings are open too
  const [, redraw] = useState(0);
  useEffect(() => {
    const seen = new MutationObserver(() => redraw((n) => n + 1));
    seen.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => seen.disconnect();
  }, []);
  if (!styles.length && !brand.personal?.accent) return null;
  const choose = (key: "style" | "accent", value: string) =>
    runOn(client, surfaceId, "choose", { key, value });
  const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  const correction = accent ? accentCorrection(accent, theme) : undefined;
  const custom = !!picked && !COLOURS.some(([, , colour]) => colour === picked);
  const swatch =
    "flex size-8 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 pointer-coarse:size-11";
  const own = t("appearance.own", "{title}’s own", { title: brand.title ?? "" });
  return (
    <div className="flex flex-col gap-6">
      {styles.length ? (
        <section aria-labelledby="appearance-style" className="flex flex-col gap-2">
          <h4 id="appearance-style" className="text-sm font-medium">
            {t("appearance.style", "Style")}
          </h4>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3">
            {(["", ...styles] as ("" | StyleName)[]).map((name) => (
              <button
                key={name}
                type="button"
                data-style={name || "own"}
                aria-pressed={name === style}
                className={cn(
                  "flex flex-col gap-1.5 rounded-lg p-1.5 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  name === style && "bg-selected font-medium",
                )}
                onClick={() => choose("style", name)}
              >
                <Sample brand={name ? { ...(accent ? { accent } : {}), style: name } : brand} />
                <span className="px-0.5">
                  {name ? t(`appearance.style.${name}`, STYLE_TITLES[name]) : own}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {brand.personal?.accent ? (
        <section aria-labelledby="appearance-accent" className="flex flex-col gap-2">
          <h4 id="appearance-accent" className="text-sm font-medium">
            {t("appearance.accent", "Accent colour")}
          </h4>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-pressed={!accent}
              className={cn(
                "h-8 rounded-control border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11",
                !accent && "bg-selected font-medium",
              )}
              onClick={() => choose("accent", "")}
            >
              {style ? t("appearance.ofStyle", "The style’s") : own}
            </button>
            {COLOURS.map(([id, title, colour]) => (
              <button
                key={id}
                type="button"
                aria-label={t(`appearance.colour.${id}`, title)}
                title={t(`appearance.colour.${id}`, title)}
                aria-pressed={colour === accent}
                className={cn(swatch, colour === accent && chosenRing)}
                style={{ background: colour }}
                onClick={() => choose("accent", colour)}
              >
                {colour === accent ? <Icon name="check" plain className="text-white" /> : null}
              </button>
            ))}
            <label
              className={cn(
                swatch,
                "relative border border-dashed focus-within:ring-2 focus-within:ring-ring",
                custom && chosenRing,
              )}
              style={custom ? { background: picked } : undefined}
              title={t("appearance.other", "Another colour…")}
            >
              {custom ? null : <Icon name="plus" plain className="text-muted-foreground" />}
              <input
                type="color"
                aria-label={t("appearance.other", "Another colour…")}
                className="absolute inset-0 cursor-pointer opacity-0"
                value={/^#[0-9a-f]{6}$/i.test(picked) ? picked : "#1d5fd0"}
                ref={(input) => {
                  // the browser's own `change`, which React does not tell apart from each step of
                  // the picker: the colour is chosen, before Escape or the keys can lose it
                  const chosen = () => input && choose("accent", input.value);
                  input?.addEventListener("change", chosen);
                  return () => input?.removeEventListener("change", chosen);
                }}
                onChange={(e) => setPicked(e.target.value)}
              />
            </label>
          </div>
          {correction ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden
                className="flex h-6 shrink-0 items-center rounded-control bg-primary px-2 text-xs text-primary-foreground"
              >
                Aa
              </span>
              {correction === "darker"
                ? t("appearance.darker", "Drawn darker, so that text in this colour can be read.")
                : correction === "lighter"
                  ? t(
                      "appearance.lighter",
                      "Drawn lighter, so that text in this colour can be read.",
                    )
                  : t(
                      "appearance.softer",
                      "Drawn softer, so that text in this colour can be read.",
                    )}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
