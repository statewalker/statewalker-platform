// From one area of the page to the next with the keyboard (F6, Shift+F6, as in other workbenches):
// the menus, the bar of icons, each window of tabs as they stand on the page, the status bar
// (statewalker-platform#1164).

import { tabbed, takes, visible } from "./keys-kept.js";
import { focusIn } from "./panes.js";

const AREAS = ".sw-page header, .sw-page nav, .dv-groupview, .sw-page footer";

/** What had the keys in an area when they left it. */
const last = new WeakMap<Element, HTMLElement>();

const panelOf = (area: Element) =>
  [...area.querySelectorAll<HTMLElement>("[data-panel][data-panel-id]")].find(visible);

/** In the order they are read: the rows from the top, in a row from the start. */
function areas(): Element[] {
  const all = [...document.querySelectorAll(AREAS)].filter(
    (area) =>
      visible(area) &&
      !area.parentElement?.closest(AREAS) &&
      (panelOf(area) ?? tabbed(area).length > 0),
  );
  const bars = (tag: string) => all.filter((area) => area.matches(tag));
  const start = document.documentElement.dir === "rtl" ? -1 : 1;
  const middle = all
    .filter((area) => !area.matches("header, footer"))
    .map((area) => ({ area, at: area.getBoundingClientRect() }))
    .sort((a, b) => start * (a.at.left - b.at.left) || a.at.top - b.at.top);
  return [...bars("header"), ...middle.map(({ area }) => area), ...bars("footer")];
}

/** Takes the keys to the next area, or to the one before (`by` -1): to what had them there last. */
export function goToArea(by: 1 | -1): void {
  const all = areas();
  if (!all.length) return;
  const now = document.activeElement;
  const from = all.findIndex((area) => area.contains(now));
  if (from >= 0 && now instanceof HTMLElement) last.set(all[from] as Element, now);
  const to = all[from < 0 ? (by > 0 ? 0 : all.length - 1) : (from + by + all.length) % all.length];
  if (!to) return;
  const had = last.get(to);
  const panel = panelOf(to);
  if (had && to.contains(had) && takes(had)) had.focus({ preventScroll: true });
  else if (panel?.dataset.panelId) focusIn(document.body, panel.dataset.panelId);
  else tabbed(to)[0]?.focus({ preventScroll: true });
}
