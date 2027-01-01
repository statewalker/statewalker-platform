// The application's brand on the page (statewalker/statewalker-root#915; ADR
// rtl-and-white-labelling, decision 5): from `describe()`, its tokens as CSS variables on `:root`
// and `.dark`, its fonts, its favicon, the tab's title, and its logo (else its accent) with its
// title in the header.

import type { Branding } from "@statewalker/core.sdk";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { applyBrand, BrandMark, brandCss, HostBadges } from "../../src/shell/brand.js";

const base = new URL("https://app.example/web/build/");
const full: Branding = {
  title: "Acme",
  accent: "#0f766e",
  logo: { light: "assets/logo.svg", dark: "assets/logo-dark.svg" },
  favicon: "assets/favicon.svg",
  tokens: {
    light: { primary: "oklch(0.5 0.1 180)", "--radius": "0.25rem" },
    dark: { primary: "oklch(0.8 0.1 180)" },
  },
  fonts: { sans: '"Acme Sans", sans-serif', mono: "monospace", stylesheets: ["assets/fonts.css"] },
};

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
  document.title = "";
});

it("writes the tokens per theme, the accent and the fonts as variables", () => {
  const css = brandCss(full);
  expect(css).toMatch(
    /:root:not\(\.dark\) \{\s*--primary: oklch\(0\.5 0\.1 180\);\s*--radius: 0\.25rem;\s*\}/,
  );
  expect(css).toContain("--sw-brand-accent: #0f766e;");
  expect(css).toContain('--font-sans: "Acme Sans", sans-serif;');
  expect(css).toContain("--font-mono: monospace;");
  expect(css).toMatch(/\.dark \{\s*--primary: oklch\(0\.8 0\.1 180\);\s*\}/);
});

it("leaves the dark theme its own value of a token the brand gives only for light", () => {
  document.head.innerHTML =
    "<style>:root { --primary: black; } .dark { --primary: white; }</style>";
  applyBrand({ title: "x", accent: "red", tokens: { light: { primary: "teal" }, dark: {} } }, base);
  const html = document.documentElement;
  const primary = () => getComputedStyle(html).getPropertyValue("--primary").trim();
  expect(primary()).toBe("teal");
  html.classList.add("dark");
  expect(primary()).toBe("white");
  html.classList.remove("dark");
});

it("skips a token whose name or value would break out of its declaration", () => {
  const css = brandCss({
    title: "x",
    accent: "red; } body { display: none",
    tokens: { light: { "a b": "red", ok: "blue", evil: "red; } * { color: red" }, dark: {} },
  });
  expect(css).toContain("--ok: blue;");
  expect(css).not.toContain("a b");
  expect(css).not.toContain("display: none");
  expect(css).not.toContain("color: red");
});

it("draws an icon from the title and the accent for a brand that brings none", () => {
  document.head.innerHTML = '<link rel="icon" href="data:,">';
  applyBrand({ title: "notes", accent: "#0f766e" }, base);
  const icons = document.head.querySelectorAll('link[rel="icon"]');
  expect(icons).toHaveLength(1);
  const svg = decodeURIComponent(icons[0]?.getAttribute("href") ?? "");
  expect(svg).toContain('fill="#0f766e"');
  expect(svg).toMatch(/>N<\/text>/);
});

it("applies the brand to the document: title, favicon, styles and font stylesheets", () => {
  document.head.innerHTML = '<link rel="icon" href="/old.ico">';
  applyBrand(full, base);
  expect(document.title).toBe("Acme");
  const icons = document.head.querySelectorAll('link[rel="icon"]');
  expect(icons).toHaveLength(1);
  expect(icons[0]?.getAttribute("href")).toBe("https://app.example/web/build/assets/favicon.svg");
  const style = document.head.querySelector("style[data-sw-look]");
  expect(style?.textContent).toContain("--primary: oklch(0.5 0.1 180);");
  // after the page's own stylesheets, so its tokens win
  expect(document.head.lastElementChild?.tagName).toBe("STYLE");
  const fonts = [...document.head.querySelectorAll('link[rel="stylesheet"][data-sw-look]')];
  expect(fonts.map((l) => l.getAttribute("href"))).toEqual([
    "https://app.example/web/build/assets/fonts.css",
  ]);
  // applied again (another runtime's brand), nothing piles up
  applyBrand({ title: "Other", accent: "#000" }, base);
  // its icon, drawn, and its style
  expect(document.head.querySelectorAll("[data-sw-brand], [data-sw-look]")).toHaveLength(2);
  expect(document.head.querySelector("style[data-sw-look]")?.textContent).not.toContain(
    "--primary",
  );
});

it("lays the brand over the named style it stands on, and loads the style's fonts first", () => {
  applyBrand(
    {
      title: "Acme",
      style: "paper",
      tokens: { light: { background: "white" }, dark: {} },
      fonts: { stylesheets: ["assets/fonts.css"], sans: "Acme Sans" },
      shape: { control: "2px" },
    },
    base,
  );
  const css = document.head.querySelector("style[data-sw-look]")?.textContent ?? "";
  expect(css).toContain("--background: white;");
  expect(css).toContain("--sidebar: #f5f3ec;");
  expect(css).toContain("--font-sans: Acme Sans;");
  expect(css).toContain('--font-heading: "Source Serif 4 Variable", Georgia, serif;');
  expect(css).toContain("--sw-control-radius: 2px;");
  expect(css).toContain("--sw-composer-radius: 18px;");
  const sheets = [...document.head.querySelectorAll('link[rel="stylesheet"][data-sw-look]')];
  expect(sheets.map((l) => l.getAttribute("href"))).toEqual([
    "https://app.example/web/build/fonts/geist/wght.css",
    "https://app.example/web/build/fonts/source-serif-4/wght.css",
    "https://app.example/web/build/assets/fonts.css",
  ]);
  // what is drawn another way knows which shapes there are
  const shape = () => document.documentElement.getAttribute("data-sw-shape");
  expect(shape()?.split(" ")).toEqual(expect.arrayContaining(["composer", "tab", "textWidth"]));
  expect(shape()).not.toContain("sheet");
  applyBrand({ title: "Plain", accent: "#000" }, base);
  expect(shape()).toBeNull();
});

it("leaves the document alone without a brand", () => {
  document.title = "Template";
  applyBrand(undefined, base);
  expect(document.title).toBe("Template");
  expect(document.head.querySelector("[data-sw-brand], [data-sw-look]")).toBeNull();
});

it("shows the logo, light and dark, with the title in the header", () => {
  // decorative: the title beside it names the application
  const { container } = render(<BrandMark brand={applyBrand(full, base)} />);
  const logos = [...container.querySelectorAll("img")];
  expect(logos.every((l) => l.alt === "")).toBe(true);
  expect(logos.map((l) => l.src)).toEqual([
    "https://app.example/web/build/assets/logo.svg",
    "https://app.example/web/build/assets/logo-dark.svg",
  ]);
  expect(logos[0]?.className).toContain("dark:hidden");
  expect(logos[1]?.className).toContain("dark:block");
  expect(screen.getByText("Acme")).toBeTruthy();
  expect(document.querySelector("[data-brand-accent]")).toBeNull();
});

it("shows the accent before the title without a logo", () => {
  const { container } = render(
    <BrandMark brand={applyBrand({ title: "Plain", accent: "#2f6fde" }, base)} />,
  );
  expect(screen.getByText("Plain")).toBeTruthy();
  expect(document.querySelector("[data-brand-accent]")?.getAttribute("data-brand-accent")).toBe(
    "#2f6fde",
  );
  expect(container.querySelector("img")).toBeNull();
});

// No platform names on screen (statewalker/statewalker-root#917; ADR rtl-and-white-labelling,
// decision 7): where the runtime runs is said brand-neutrally, and a branded application may hide
// the runtime's id.

it("says where the runtime runs without naming the platform, and shows its id", () => {
  render(<HostBadges host="browser" runtime="alice/acme" brand={applyBrand(full, base)} />);
  expect(screen.getByText("in this tab")).toBeTruthy();
  expect(screen.getByText("alice/acme")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/cellb|statewalker/i);
});

it("hides the runtime's id when the brand says so", () => {
  const brand = applyBrand({ ...full, runtimeBadge: false }, base);
  render(<HostBadges host="server" runtime="alice/acme" brand={brand} />);
  expect(screen.getByText("server · connected")).toBeTruthy();
  expect(screen.queryByText("alice/acme")).toBeNull();
});
