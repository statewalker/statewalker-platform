// The application's brand on the page (statewalker/statewalker-root#915; ADR
// rtl-and-white-labelling, decision 5), as `describe()` gives it: the tab's title and favicon,
// its tokens as CSS variables on `:root` (light) and `.dark`, its fonts, and in the header its
// logo (else its accent) with its title. A file the brand names is relative to the page's build
// (the application's web/assets/ is copied there). An application built for one brand may still
// restyle the page at build time in its own web/styles.css.

import type { Branding } from "@statewalker/core.sdk";
import { Badge } from "@statewalker/core.ui.view-shadcn";
import type { LinkState } from "../connection/index.js";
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

/** The brand's style sheet: its accent and fonts on `:root`, its light tokens on `:root:not(.dark)`
 * (so the dark theme keeps the page's own value of a token the brand gives only for light), its
 * dark tokens on `.dark`. A name or value that would break out of its declaration is left out. */
export function brandCss(brand: Partial<Branding>): string {
  const root = declarations({
    "sw-brand-accent": brand.accent,
    "font-sans": brand.fonts?.sans,
    "font-mono": brand.fonts?.mono,
  });
  const light = declarations({ ...brand.tokens?.light });
  const dark = declarations({ ...brand.tokens?.dark });
  return [
    root && `:root {\n${root}}\n`,
    light && `:root:not(.dark) {\n${light}}\n`,
    dark && `.dark {\n${dark}}\n`,
  ].join("");
}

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

/** Applies the brand `describe()` gave to the document (`base`: the page's build, where its
 * files are) and returns what the header shows. Applying another brand replaces it. */
export function applyBrand(brand: Partial<Branding> | undefined, base: URL): PageBrand {
  const head = document.head;
  for (const el of head.querySelectorAll(`[${MARK}]`)) el.remove();
  if (!brand) return { title: "" };
  const url = (file: string) => new URL(file, base).href;
  const { title = "", accent, logo, favicon, fonts, runtimeBadge } = brand;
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
  for (const sheet of fonts?.stylesheets ?? []) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url(sheet);
    link.setAttribute(MARK, "");
    head.append(link);
  }
  const css = brandCss(brand);
  if (css) {
    // last in the head: after the page's own styles, so its tokens win
    const style = document.createElement("style");
    style.setAttribute(MARK, "");
    style.textContent = css;
    head.append(style);
  }
  const logos = typeof logo === "string" ? { light: logo, dark: logo } : logo;
  return {
    title,
    ...(accent ? { accent } : {}),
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
    <span className="ms-auto flex items-center gap-2 max-md:hidden">
      {host === "browser" ? (
        <Badge variant="secondary">{t("host.browser", "in this tab")}</Badge>
      ) : (
        <LinkBadge state={link} />
      )}
      {brand.runtimeBadge === false ? null : <Badge variant="secondary">{runtime}</Badge>}
    </span>
  );
}
