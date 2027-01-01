// The application's brand on the page (statewalker/statewalker-root#915; ADR
// rtl-and-white-labelling, decision 5), as `describe()` gives it: the tab's title and favicon,
// its look (the named style it stands on, then its own tokens, fonts and shapes: ../styles/) as CSS
// variables on `:root` (light) and `.dark`, and in the header its logo (else its accent) with its title. A file the brand names is relative to the page's build
// (the application's web/assets/ is copied there). An application built for one brand may still
// restyle the page at build time in its own web/styles.css.

import type { Branding, BrandShape } from "@statewalker/core.sdk";
import type { LinkState } from "../connection/index.js";
import { type Look, lookOf } from "../styles/index.js";
import { LinkBadge } from "./link.js";
import { useT } from "./workbench.js";

/** The brand as the header draws it: its title, accent and logo URLs, resolved. */
export interface PageBrand {
  title: string;
  accent?: string;
  logo?: { light: string; dark: string };
  /** False: the header does not show the runtime's id. */
  runtimeBadge?: boolean;
}

/** Marks what the brand adds to the document, so applying another removes it. */
const MARK = "data-sw-brand";
/** Marks what draws its look, which a person may choose for themselves. */
const LOOK = "data-sw-look";
/** The shapes the brand gives, named on the root element. */
const SHAPE = "data-sw-shape";

/** A custom property's name: letters, digits and dashes. */
const NAME = /^[a-zA-Z][\w-]*$/;
/** A value that stays inside its declaration: no `;`, braces, `<` or a line break. */
const VALUE = /^[^;{}<>\n\r]+$/;

const declarations = (vars: Record<string, string | undefined>): string =>
  Object.entries(vars)
    .map(([name, value]) => [name.replace(/^--/, ""), value?.trim()] as const)
    .filter(([name, value]) => NAME.test(name) && value && VALUE.test(value))
    .map(([name, value]) => `  --${name}: ${value};\n`)
    .join("");

/** The variable of each shape (styles.css draws with them). */
const SHAPES: Record<keyof BrandShape, string> = {
  control: "sw-control-radius",
  row: "sw-row-radius",
  composer: "sw-composer-radius",
  message: "sw-message-radius",
  tab: "sw-tab-radius",
  sheet: "sw-sheet-radius",
  iconStroke: "sw-icon-stroke",
  textWidth: "sw-text-width",
};

/** The brand's style sheet: its accent, fonts and shapes on `:root`, its light tokens on `:root:not(.dark)`
 * (so the dark theme keeps the page's own value of a token the brand gives only for light), its
 * dark tokens on `.dark`. A name or value that would break out of its declaration is left out. */
export function brandCss(brand: Partial<Branding>, look: Look = lookOf(brand)): string {
  const { fonts, shape } = look;
  const root = declarations({
    "sw-brand-accent": look.accent,
    "font-sans": fonts.sans,
    "font-mono": fonts.mono,
    "font-heading": fonts.heading,
    "font-prose": fonts.prose,
    ...Object.fromEntries(shapesOf(shape).map((name) => [SHAPES[name], shape[name]])),
  });
  const light = declarations(look.tokens.light);
  const dark = declarations(look.tokens.dark);
  return [
    root && `:root {\n${root}}\n`,
    light && `:root:not(.dark) {\n${light}}\n`,
    dark && `.dark {\n${dark}}\n`,
  ].join("");
}

/** The shapes a look gives. */
const shapesOf = (shape: BrandShape): (keyof BrandShape)[] =>
  (Object.keys(SHAPES) as (keyof BrandShape)[]).filter((name) => shape[name]);

/** The icon of an application that brings none: its first letter on its accent. */
function iconFrom(title: string, accent: string): string {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  const draw = (name: string, attributes: Record<string, string>, text = "") => {
    const el = document.createElementNS(svg.namespaceURI, name);
    for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
    el.textContent = text;
    svg.append(el);
  };
  draw("rect", { width: "32", height: "32", rx: "7", fill: accent });
  draw(
    "text",
    {
      x: "16",
      y: "23",
      fill: "white",
      "font-family": "sans-serif",
      "font-size": "20",
      "font-weight": "700",
      "text-anchor": "middle",
    },
    [...title][0]?.toUpperCase(),
  );
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
}

/** Draws the page in a brand's colours, fonts and shapes (`base`: the page's build), in place of those
 * it was drawn in. The name, the logo and the icon are `applyBrand`'s. */
export function applyLook(brand: Partial<Branding>, base: URL): void {
  const { head } = document;
  for (const el of head.querySelectorAll(`[${LOOK}]`)) el.remove();
  const look = lookOf(brand);
  // what is drawn another way once its shape is given: styles.css's `[data-sw-shape~="composer"]`
  const shapes = shapesOf(look.shape);
  if (shapes.length) document.documentElement.setAttribute(SHAPE, shapes.join(" "));
  else document.documentElement.removeAttribute(SHAPE);
  for (const sheet of look.stylesheets) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(sheet, base).href;
    link.setAttribute(LOOK, "");
    head.append(link);
  }
  const css = brandCss(brand, look);
  if (!css) return;
  // last in the head: after the page's own styles, so its tokens win
  const style = document.createElement("style");
  style.setAttribute(LOOK, "");
  style.textContent = css;
  head.append(style);
}

/** Applies the brand `describe()` gave to the document (`base`: the page's build, where its
 * files are) and returns what the header shows. Applying another brand replaces it. */
export function applyBrand(brand: Partial<Branding> | undefined, base: URL): PageBrand {
  const head = document.head;
  for (const el of head.querySelectorAll(`[${MARK}]`)) el.remove();
  if (!brand) {
    applyLook({}, base);
    return { title: "" };
  }
  const { accent } = lookOf(brand);
  const url = (file: string) => new URL(file, base).href;
  const { title = "", logo, favicon, runtimeBadge } = brand;
  if (title) document.title = title;
  const mark = favicon ? url(favicon) : accent ? iconFrom(title, accent) : undefined;
  if (mark) {
    for (const el of head.querySelectorAll('link[rel="icon"]')) el.remove();
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = mark;
    icon.setAttribute(MARK, "");
    head.append(icon);
  }
  applyLook(brand, base);
  const logos = typeof logo === "string" ? { light: logo, dark: logo } : logo;
  return {
    title,
    // a style's accent is another one in the dark (white, for black): its token follows
    ...(accent ? { accent: brand.accent ?? "var(--primary)" } : {}),
    ...(logos ? { logo: { light: url(logos.light), dark: url(logos.dark) } } : {}),
    ...(runtimeBadge === false ? { runtimeBadge } : {}),
  };
}

/** The brand in the header: its logo (one per theme), else its accent, then its title. */
export function BrandMark({ brand }: { brand: PageBrand }) {
  const { title, accent, logo } = brand;
  return (
    <strong className="me-2 flex items-center gap-1.5 text-sm font-semibold">
      {logo ? (
        <>
          <img src={logo.light} alt="" aria-hidden className="h-5 w-auto dark:hidden" />
          <img src={logo.dark} alt="" aria-hidden className="hidden h-5 w-auto dark:block" />
        </>
      ) : accent ? (
        <span
          aria-hidden
          data-brand-accent={accent}
          className="size-2.5 rounded-full"
          style={{ background: accent }}
        />
      ) : null}
      {title}
    </strong>
  );
}

/** Where the runtime runs and, on a server, how the connection to it stands, in words that name no platform (statewalker/statewalker-root#917), and
 * the runtime's id unless the brand hides it. */
export function HostBadges({
  host,
  runtime,
  brand,
  link = "connected",
}: {
  host: string;
  runtime: string;
  brand: PageBrand;
  link?: LinkState;
}) {
  const t = useT();
  return (
    <span className="ms-auto flex items-center gap-3 text-muted-foreground text-xs max-md:hidden">
      {host === "browser" ? (
        <span>{t("host.browser", "in this tab")}</span>
      ) : (
        <LinkBadge state={link} />
      )}
      {brand.runtimeBadge === false ? null : <span>{runtime}</span>}
    </span>
  );
}
