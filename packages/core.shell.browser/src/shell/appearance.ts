// How the page looks to this person (statewalker/statewalker-root#1213): the theme, light, dark or as
// the system's, and, where the application lets them, a style and an accent colour of their own over
// its brand. The settings say which (the workbench's view object), on every device; this browser
// keeps the last, so that a page loaded again is drawn so at once.

import type { Branding } from "@statewalker/core.sdk";
import { type OwnLook, personalBrand } from "../styles/index.js";
import { applyLook } from "./brand.js";

export interface Appearance extends OwnLook {
  /** "light", "dark" or "system"; anything else is light. */
  theme?: unknown;
}

let application: Partial<Branding> = {};
let base: URL | undefined;
let kept = "";
/** What the page is drawn in now. */
let drawn = "";
let theme: unknown;
let following = false;

const system = () => window.matchMedia?.("(prefers-color-scheme: dark)");
const isDark = () => theme === "dark" || (theme === "system" && !!system()?.matches);
const drawTheme = () => document.documentElement.classList.toggle("dark", isDark());

const lookOfIts = ({ style, accent }: Partial<Branding>) => JSON.stringify([style, accent]);

/** The application's brand, which `applyBrand` drew, and the name of the runtime whose appearance this
 * browser keeps: draws what was chosen last. */
export function startAppearance(brand: Partial<Branding>, at: URL, runtime: string): void {
  application = brand;
  base = at;
  kept = `statewalker.look:${runtime}`;
  drawn = lookOfIts(brand);
  if (!following) system()?.addEventListener?.("change", drawTheme);
  following = true;
  try {
    const last = localStorage.getItem(kept);
    if (last) draw(JSON.parse(last) as Appearance);
  } catch {
    // storage refused, or not ours: the settings come soon
  }
}

function draw(to: Appearance): void {
  theme = to.theme;
  drawTheme();
  const brand = personalBrand(application, to);
  const look = lookOfIts(brand);
  if (look === drawn || !base) return;
  drawn = look;
  applyLook(brand, base);
}

/** Draws the page as the settings say, and keeps it for the next time. */
export function applyAppearance(to: Appearance): void {
  draw(to);
  try {
    if (kept)
      localStorage.setItem(
        kept,
        JSON.stringify({ theme: to.theme, style: to.style, accent: to.accent }),
      );
  } catch {
    // not remembered: drawn once the settings are here
  }
}

/** The application's own brand: what a person may choose, and what they go back to. */
export const applicationBrand = (): Partial<Branding> => application;
